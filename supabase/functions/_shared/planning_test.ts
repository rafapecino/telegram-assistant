import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import type { CalendarEvent } from "./calendar.ts";
import { formatFreeSlots, formatPendingTasks, freeIntervals, replyToShortcut, shortcutRange } from "./planning.ts";
import { fakeDb } from "./testing.ts";

// Jueves 22 de octubre de 2026 a las 12:00 en Madrid (horario de verano, UTC+2).
const NOW = new Date("2026-10-22T10:00:00Z");

const meeting = (title: string, start: string, end: string): CalendarEvent => ({
  title,
  start: new Date(start),
  date: null,
  end: new Date(end),
});

Deno.test("mañana, lo que queda de semana y la próxima semana, de lunes a domingo", () => {
  assertEquals(shortcutRange("tomorrow", "2026-10-22"), { from: "2026-10-23", to: "2026-10-23" });
  assertEquals(shortcutRange("rest_of_week", "2026-10-22"), { from: "2026-10-22", to: "2026-10-25" });
  // La próxima semana cruza de mes.
  assertEquals(shortcutRange("next_week", "2026-10-22"), { from: "2026-10-26", to: "2026-11-01" });
  // En domingo, lo que queda es solo hoy y la próxima semana empieza mañana.
  assertEquals(shortcutRange("rest_of_week", "2026-10-25"), { from: "2026-10-25", to: "2026-10-25" });
  assertEquals(shortcutRange("next_week", "2026-10-25"), { from: "2026-10-26", to: "2026-11-01" });
});

Deno.test("los huecos libres quitan los eventos, juntan los que se solapan y descartan los de menos de una hora", () => {
  const events = [
    meeting("Reunión", "2026-10-23T08:00:00Z", "2026-10-23T09:30:00Z"), // 10:00–11:30
    meeting("Comida", "2026-10-23T09:00:00Z", "2026-10-23T10:00:00Z"), // 11:00–12:00, se solapa
    meeting("Café", "2026-10-23T11:30:00Z", "2026-10-23T12:00:00Z"), // 13:30–14:00: deja 12:00–13:30
    meeting("Cena", "2026-10-23T18:30:00Z", "2026-10-23T20:00:00Z"), // 20:30–22:00
  ];
  const free = freeIntervals(events, "2026-10-23", NOW).map((slot) => [new Date(slot.start), new Date(slot.end)]);
  assertEquals(free, [
    [new Date("2026-10-23T07:00:00Z"), new Date("2026-10-23T08:00:00Z")], // 9:00–10:00
    [new Date("2026-10-23T10:00:00Z"), new Date("2026-10-23T11:30:00Z")], // 12:00–13:30
    [new Date("2026-10-23T12:00:00Z"), new Date("2026-10-23T18:30:00Z")], // 14:00–20:30
  ]);
});

Deno.test("hoy solo cuenta desde el siguiente cuarto de hora", () => {
  const free = freeIntervals([], "2026-10-22", new Date("2026-10-22T13:07:00Z"));
  assertEquals(free, [{
    start: new Date("2026-10-22T13:15:00Z").getTime(),
    end: new Date("2026-10-22T19:00:00Z").getTime(),
  }]);
});

Deno.test("el texto de los huecos: día libre, día lleno, eventos de todo el día y hoy pasadas las 21:00", () => {
  const late = new Date("2026-10-22T19:30:00Z"); // 21:30 en Madrid
  const events: CalendarEvent[] = [
    meeting("Jornada", "2026-10-23T07:00:00Z", "2026-10-23T19:00:00Z"), // viernes ocupado de 9 a 21
    { title: "Puente", start: null, date: "2026-10-24" },
  ];
  const text = formatFreeSlots(events, "2026-10-22", late);
  assertEquals(text.split("\n").slice(0, 3), [
    "🕒 Huecos libres de al menos una hora, de 9:00 a 21:00:",
    "• Viernes 23: sin huecos de una hora",
    "• Sábado 24: libre todo el día (todo el día: Puente)",
  ]);
  // Hoy no sale: ya pasan de las 21:00. Del viernes 23 al jueves 29 son seis días más la nota final.
  assertEquals(text.split("\n").length, 1 + 6 + 1);
});

Deno.test("las tareas sin hora dicen su día y las atrasadas desde cuándo están pendientes", () => {
  assertEquals(
    formatPendingTasks([
      { text: "Llamar al banco", scheduled_on: "2026-10-20" },
      { text: "Pedir cita", scheduled_on: "2026-10-27" },
    ], "2026-10-22"),
    "Tareas sin hora:\n• Llamar al banco (pendiente desde el martes, 20 de octubre)\n• Martes 27 · Pedir cita",
  );
  assertEquals(formatPendingTasks([], "2026-10-22"), "");
});

Deno.test("el resumen de la próxima semana junta agenda y tareas sin pasar por Groq", async () => {
  const data: Record<string, unknown> = {
    'from("reminders")': [
      {
        text: "Cerrar el TR",
        remind_at: "2026-10-23T10:00:00Z",
        repeat: "weekly",
        repeat_day: null,
        repeat_weekdays: [5],
      },
    ],
    'from("habits")': [],
    'from("birthdays")': [],
    'from("google_connections")': null,
    'from("tasks")': [{ text: "Pedir cita", scheduled_on: "2026-10-27" }],
  };
  const { db, queries } = fakeDb((query) => ({ data: data[query[0]] ?? null }));
  const reply = await replyToShortcut(db, "next_week", NOW);
  assertEquals(reply.split("\n")[0], "🗓️ Próxima semana: del lunes, 26 de octubre al domingo, 1 de noviembre");
  assertStringIncludes(reply, "• viernes, 30 de octubre, 12:00 · Cerrar el TR");
  assertStringIncludes(reply, "Tareas sin hora:\n• Martes 27 · Pedir cita");
  assertEquals(queries.find((query) => query[0] === 'from("tasks")')?.slice(2), [
    'is("completed_at", null)',
    'lte("scheduled_on", "2026-11-01")',
    'order("scheduled_on")',
    "limit(20)",
  ]);
});

Deno.test("sin calendario conectado, los huecos libres explican cómo conectarlo", async () => {
  const { db } = fakeDb(() => ({ data: null }));
  assertStringIncludes(await replyToShortcut(db, "free_slots", NOW), "No tienes el calendario conectado");
});

Deno.test("sin nada pendiente lo dice en vez de dejar el título solo", async () => {
  const { db } = fakeDb(() => ({ data: [] }));
  assertEquals(await replyToShortcut(db, "pending", NOW), "📌 No tienes tareas sin hora ni deudas pendientes.");
});
