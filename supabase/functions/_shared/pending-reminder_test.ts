import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { askForReminderDate, completePendingReminder } from "./pending-reminder.ts";
import { fakeDb, withFakeFetch } from "./testing.ts";

const NOW = new Date("2026-12-10T10:00:00Z");
const NOTES = "Ir en ayunas de 4 a 6 horas\nLlevar las gafas";
const PENDING = {
  text: "Cita médica",
  notes: NOTES,
  repeat: null,
  advance_minutes: null,
  created_at: "2026-12-10T09:55:00Z",
};
const GROQ_ENV = { GROQ_API_KEY: "groq-de-prueba" };

function groqAnswer(localDateTime: string | null) {
  return () =>
    Response.json({ choices: [{ message: { content: JSON.stringify({ local_datetime: localDateTime }) } }] });
}

Deno.test("sin fecha, guarda el recordatorio a medias y pregunta cuándo es", async () => {
  const { db, queries } = fakeDb(() => ({ error: null }));
  const question = await askForReminderDate(db, { text: "Cita médica", notes: NOTES, repeat: null });
  assertEquals(question, "¿Qué día y a qué hora es «Cita médica»?");
  assertEquals(queries[0].slice(0, 2), ['from("pending_reminders")', "delete()"]);
  assertEquals(
    queries[1][1],
    `insert({"text":"Cita médica","notes":${JSON.stringify(NOTES)},"repeat":null,"advance_minutes":null})`,
  );
});

Deno.test("la respuesta con la fecha completa el recordatorio con sus indicaciones", async () => {
  const { db, queries } = fakeDb((query) =>
    query.includes("maybeSingle()") ? { data: PENDING, error: null } : { error: null }
  );
  await withFakeFetch(GROQ_ENV, groqAnswer("2026-12-15T08:30"), async () => {
    const reply = await completePendingReminder(db, "el martes 15 a las 8:30", NOW);
    assertStringIncludes(reply ?? "", 'Te recordaré "Cita médica" el martes, 15 de diciembre, 08:30');
    assertStringIncludes(reply ?? "", NOTES);
  });
  const saved = queries.find((query) => query[0] === 'from("reminders")');
  assertStringIncludes(saved?.[1] ?? "", '"remind_at":"2026-12-15T07:30:00.000Z"');
  assertStringIncludes(saved?.[1] ?? "", `"notes":${JSON.stringify(NOTES)}`);
  assertEquals(queries.at(-1)?.slice(0, 2), ['from("pending_reminders")', "delete()"]);
});

Deno.test("si la respuesta no es una fecha, se olvida lo pendiente y el mensaje sigue su camino", async () => {
  const { db, queries } = fakeDb((query) =>
    query.includes("maybeSingle()") ? { data: PENDING, error: null } : { error: null }
  );
  await withFakeFetch(GROQ_ENV, groqAnswer(null), async () => {
    assertEquals(await completePendingReminder(db, "¿cuánto he gastado hoy?", NOW), null);
  });
  assertEquals(queries.some((query) => query[0] === 'from("reminders")'), false);
  assertEquals(queries.at(-1)?.slice(0, 2), ['from("pending_reminders")', "delete()"]);
});

Deno.test("una fecha que ya ha pasado se avisa y lo pendiente sigue esperando", async () => {
  const { db, queries } = fakeDb((query) =>
    query.includes("maybeSingle()") ? { data: PENDING, error: null } : { error: null }
  );
  await withFakeFetch(GROQ_ENV, groqAnswer("2026-12-01T08:30"), async () => {
    assertStringIncludes(await completePendingReminder(db, "el 1 a las 8:30", NOW) ?? "", "ya ha pasado");
  });
  assertEquals(queries.some((query) => query.includes("delete()")), false);
});

Deno.test("sin nada pendiente no pregunta a Groq", async () => {
  const { db } = fakeDb(() => ({ data: null, error: null }));
  await withFakeFetch(GROQ_ENV, groqAnswer(null), async (requests) => {
    assertEquals(await completePendingReminder(db, "hola", NOW), null);
    assertEquals(requests.length, 0);
  });
});
