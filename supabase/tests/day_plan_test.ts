// Plan del día contra la base local, con un calendario de Outlook y un tiempo inventados.
import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { departureLines, loadDayPlan, replyToDayPlan, writeTravelPlace } from "../functions/_shared/day-plan.ts";
import { buildContext } from "../functions/_shared/home.ts";
import { savePreferences } from "../functions/_shared/preferences.ts";
import { runSuggestions } from "../functions/_shared/suggestion-engine.ts";
import { SUGGESTION_SOURCES } from "../functions/_shared/suggestion-sources.ts";
import { check, createAccount, db, dbTest, withLocalTelegram } from "./helpers.ts";

// Martes 22 de diciembre de 2026, a las 8:00 en Madrid.
const NOW = new Date("2026-12-22T07:00:00Z");
const at = (utc: string) => new Date(`2026-12-22T${utc}:00Z`);
const context = (ownerId: string, now = NOW) => buildContext(db, ownerId, now);
const sources = SUGGESTION_SOURCES.filter(({ topic }) => topic === "departures" || topic === "habit_gaps");
const run = (now: Date) => runSuggestions(db, now, sources);

interface Meeting {
  title: string;
  /** Hora de Madrid, HHmm. */
  from: string;
  to: string;
  location?: string;
}

/** Durante `test`, Outlook devuelve lo que haya en `calendar.meetings` y Open-Meteo, lluvia. */
async function withCalendar(
  calendar: { meetings: Meeting[]; hasWeather?: boolean },
  test: () => Promise<void>,
): Promise<void> {
  const outerFetch = globalThis.fetch;
  Deno.env.set("OUTLOOK_CALENDAR_ICS_URL", "https://outlook.test/calendario.ics");
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === "outlook.test") return Promise.resolve(new Response(toIcs(calendar.meetings)));
    if (url.hostname !== "api.open-meteo.com") return outerFetch(input, init);
    if (calendar.hasWeather === false) return Promise.resolve(new Response("", { status: 404 }));
    return Promise.resolve(Response.json({
      daily: {
        time: ["2026-12-22"],
        temperature_2m_min: [3],
        temperature_2m_max: [9],
        weather_code: [61],
        precipitation_probability_max: [70],
      },
    }));
  };
  try {
    await test();
  } finally {
    globalThis.fetch = outerFetch;
    Deno.env.delete("OUTLOOK_CALENDAR_ICS_URL");
  }
}

const toIcs = (meetings: Meeting[]) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    ...meetings.flatMap(({ title, from, to, location }, index) => [
      "BEGIN:VEVENT",
      `UID:cita-${index}`,
      `DTSTART:20261222T${from}00`,
      `DTEND:20261222T${to}00`,
      `SUMMARY:${title}`,
      ...(location ? [`LOCATION:${location}`] : []),
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ].join("\r\n");

dbTest("la salida es la cita menos lo que tardas y el margen; las virtuales no llevan trayecto", async (ownerId) => {
  await writeTravelPlace(context(ownerId), { action: "save", name: "Clínica Inventada", minutes: 25 });
  await savePreferences(db, ownerId, { departure_margin_minutes: 15 });
  const meetings = [
    { title: "Dentista", from: "1000", to: "1100", location: "Clinica inventada\\, planta 2" },
    { title: "Seguimiento", from: "1200", to: "1230", location: "Reunión de Microsoft Teams" },
    { title: "Visita", from: "1600", to: "1700", location: "Calle Falsa 1" },
  ];
  await withCalendar({ meetings }, async () => {
    const plan = await loadDayPlan(context(ownerId));
    assertEquals(plan.events.map(({ departure }) => departure?.at ?? null), ["2026-12-22T08:20:00.000Z", null, null]);
    assertEquals(plan.events.map(({ isVirtual }) => isVirtual), [false, true, false]);
    assertEquals(plan.events.map(({ needsTravelTime }) => needsTravelTime), [false, false, true]);
    assertStringIncludes(
      plan.events[0].departure!.reason,
      "25 min hasta «Clínica Inventada» (lo apuntaste el martes 22",
    );
    assertEquals(plan.weather?.isRainExpected, true);
    const text = await replyToDayPlan(context(ownerId), { kind: "day_plan", date: null });
    assertStringIncludes(text, "🚶 Sal a las 9:20".replace("9:20", "09:20"));
    assertStringIncludes(text, "No sé cuánto tardas a Calle Falsa 1");
    assertEquals(await departureLines(context(ownerId)), ["🚶 Sal a las 09:20 para «Dentista» (10:00)."]);
  });
});

dbTest("sin tiempo o sin calendario se dice qué falta y no se inventan huecos", async (ownerId) => {
  check(await db.from("habits").insert({ name: "Leer" }));
  await withCalendar({ meetings: [], hasWeather: false }, async () => {
    const plan = await loadDayPlan(context(ownerId));
    assertEquals([plan.weather, plan.gaps.length], [null, 1]);
    assertStringIncludes(plan.sources[1].status, "404");
  });
  const plan = await loadDayPlan(context(ownerId), "2027-02-01").catch((error) => error);
  assertEquals([plan.gaps, plan.sources[0].isAvailable], [[], false]);
});

dbTest("cita movida: se retira el aviso anterior y llega el de la nueva hora", async (ownerId) => {
  await writeTravelPlace(context(ownerId), { action: "save", name: "Clínica", minutes: 20 });
  await savePreferences(db, ownerId, { topics: ["departures"] });
  const calendar = { meetings: [{ title: "Dentista", from: "1000", to: "1100", location: "Clínica" }] };
  await withLocalTelegram((sent) =>
    withCalendar(calendar, async () => {
      await run(at("07:40"));
      assertEquals(sent.length, 0, "sale a las 9:30: a las 8:40 es pronto");
      await run(at("08:10"));
      await run(at("08:20"));
      assertEquals(sent.length, 1);
      assertStringIncludes(sent[0].text, "Sal a las 09:30 para «Dentista» (10:00)");
      calendar.meetings[0] = { ...calendar.meetings[0], from: "1030", to: "1130" };
      await run(at("08:40"));
      assertEquals(sent.map(({ method }) => method), ["sendMessage", "editMessageText", "sendMessage"]);
      assertStringIncludes(sent[1].text, "Ya no hace falta");
      assertStringIncludes(sent[2].text, "Sal a las 10:00");
      // Cancelada: también se retira.
      calendar.meetings = [];
      await run(at("08:50"));
      assertEquals(sent.length, 4);
    })
  );
});

dbTest("hueco para un hábito: uno al día, solo si está activado y mientras siga libre", async (ownerId) => {
  const habits = check(await db.from("habits").insert([{ name: "Leer" }, { name: "Correr" }]).select("id"))!;
  const calendar = { meetings: [{ title: "Trabajo", from: "0900", to: "1700" }] };
  await withLocalTelegram((sent) =>
    withCalendar(calendar, async () => {
      await run(at("08:00"));
      assertEquals(sent.length, 0);
      await savePreferences(db, ownerId, { topics: ["habit_gaps"] });
      await run(at("08:10"));
      await run(at("08:20"));
      assertEquals(sent.length, 1);
      assertStringIncludes(sent[0].text, "Tienes libre de 17:00 a 21:00: ¿lo usas para «Leer»?");
      check(await db.from("habit_checks").insert({ habit_id: habits[0].id, date: "2026-12-22", done: true }));
      calendar.meetings.push({ title: "Cena", from: "1700", to: "2100" });
      await run(at("08:30"));
      assertStringIncludes(sent.at(-1)!.text, "Ya no hace falta");
    })
  );
});

dbTest("los sitios son de cada cuenta y repetir uno corrige los minutos", async (ownerId) => {
  await writeTravelPlace(context(ownerId), { action: "save", name: "Oficina", minutes: 30 });
  await replyToDayPlan(context(ownerId), { kind: "travel_time", place: "oficina", minutes: 40 });
  const other = context(await createAccount());
  const [place, ...rest] = (await loadDayPlan(context(ownerId))).places;
  assertEquals([place.minutes, rest.length], [40, 0]);
  assertEquals((await loadDayPlan(other)).places, []);
  await assertRejects(() => writeTravelPlace(other, { action: "delete", id: place.id }), Error, "Ya no existe");
  await assertRejects(() => writeTravelPlace(other, { action: "save", name: "X", minutes: 0 }));
});
