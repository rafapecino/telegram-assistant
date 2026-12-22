import { assertEquals } from "jsr:@std/assert@1.0.19";
import {
  atTime,
  birthdayLines,
  buildMorningSummary,
  composeSummary,
  eventLines,
  joinItems,
  reminderLines,
} from "./morning.ts";
import { fakeDb, withFakeFetch } from "./testing.ts";

const TODAY = "2026-10-22";
// 8:00 en Madrid.
const NOW = new Date("2026-10-22T06:00:00Z");

Deno.test("los cumpleaños avisan el mismo día y el día antes", () => {
  const birthdays = [
    { id: 1, name: "Mamá", month: 10, day: 22, year: 1966 },
    { id: 2, name: "Luis", month: 10, day: 23, year: null },
    { id: 3, name: "Ana", month: 12, day: 1, year: null },
  ];
  assertEquals(birthdayLines(birthdays, TODAY), [
    "🎂 Hoy es el cumpleaños de Mamá (60).",
    "🎁 Mañana es el cumpleaños de Luis.",
  ]);
});

Deno.test("la hora va en hora de Madrid, sin cero delante y con «a la» para la una", () => {
  assertEquals(atTime(new Date("2026-10-22T07:30:00Z")), "a las 9:30");
  assertEquals(atTime(new Date("2026-10-22T11:15:00Z")), "a las 13:15");
  assertEquals(atTime(new Date("2026-10-21T23:15:00Z")), "a la 1:15");
});

Deno.test("las listas se unen con punto y coma y la última con «y»", () => {
  assertEquals(joinItems(["a las 9:30, Daily"]), "a las 9:30, Daily");
  assertEquals(joinItems(["a las 9:30, Daily", "a las 12:30, Comida"]), "a las 9:30, Daily, y a las 12:30, Comida");
  assertEquals(joinItems(["a", "b", "c"]), "a; b, y c");
});

Deno.test("recordatorios y eventos caben en una línea cada uno y, sin nada, no se dicen", () => {
  assertEquals(reminderLines([{ text: "Llamar al médico", remind_at: "2026-10-22T08:30:00Z" }]), [
    "⏰ Te recordaré: a las 10:30, Llamar al médico.",
  ]);
  assertEquals(reminderLines([]), []);
  assertEquals(
    eventLines([
      { title: "Viaje", start: null, date: TODAY },
      { title: "Reunión con Ana", start: new Date("2026-10-22T10:30:00Z"), date: TODAY },
    ]),
    ["📅 Hoy tienes: todo el día, Viaje, y a las 12:30, Reunión con Ana."],
  );
  assertEquals(eventLines([]), []);
  assertEquals(eventLines([{ title: "Navidad (festivo)", start: null, date: "2026-12-25", isSpecialDay: true }]), [
    "🎉 Hoy: Navidad (festivo).",
  ]);
});

Deno.test("el resumen junta solo las partes que tienen algo", () => {
  assertEquals(composeSummary([["a"], [], ["b", "c"]]), "a\n\nb\nc");
});

Deno.test("el resumen va de lo de hoy al tiempo y, si el tiempo falla, lo dice y sigue", async () => {
  const { db } = fakeDb((query) => {
    if (query[0] === 'from("reminders")') return { data: [{ text: "Llamar", remind_at: "2026-10-22T16:00:00Z" }] };
    if (query[0] === 'from("google_connections")') return { data: null };
    if (query[0] === 'from("birthdays")') return { data: [{ id: 1, name: "Marta", month: 10, day: 22, year: null }] };
    if (query[0] === 'from("weather_alerts")') return { data: [] };
    if (query[0] === 'from("panel_users")') return { data: [{ user_id: "cuenta-de-prueba" }] };
    if (query[0] === 'from("assistant_preferences")') return { data: null };
    return { data: [] };
  });
  await withFakeFetch({}, () => new Response("", { status: 404 }), async () => {
    assertEquals(
      await buildMorningSummary(db, NOW),
      [
        "Resumen de hoy",
        [
          "🎂 Hoy es el cumpleaños de Marta.",
          "⏰ Te recordaré: a las 18:00, Llamar.",
          "(No he podido consultar el tiempo: Open-Meteo respondió 404)",
        ].join("\n"),
        "¡Ponte en marcha!",
      ].join("\n\n"),
    );
  });
});

Deno.test("el resumen abre con la frase de Groq, que no recibe nada de la agenda", async () => {
  const { db } = fakeDb((query) => {
    if (query[0] === 'from("memory")') return { data: { content: "Toca la guitarra." } };
    if (query[0] === 'from("reminders")') return { data: [{ text: "Llamar", remind_at: "2026-10-22T16:00:00Z" }] };
    if (query[0] === 'from("google_connections")') return { data: null };
    if (query[0] === 'from("panel_users")') return { data: [{ user_id: "cuenta-de-prueba" }] };
    if (query[0] === 'from("assistant_preferences")') return { data: null };
    return { data: [] };
  });
  const respond = (request: Request) =>
    request.url.includes("groq")
      ? Response.json({
        choices: [{ message: { content: '{"line":"Arriba, artista, que la guitarra no se toca sola."}' } }],
      })
      : new Response("", { status: 404 });
  await withFakeFetch({ GROQ_API_KEY: "g" }, respond, async (requests) => {
    const summary = await buildMorningSummary(db, NOW);
    assertEquals(summary.startsWith("Arriba, artista, que la guitarra no se toca sola.\n\n⏰ Te recordaré"), true);
    const toGroq = await requests.find((request) => request.url.includes("groq"))!.text();
    assertEquals(toGroq.includes("Llamar"), false);
  });
});
