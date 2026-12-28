import { assertEquals } from "jsr:@std/assert@1.0.19";
import type { CalendarEvent } from "./calendar.ts";
import { habitGaps } from "./day-plan.ts";
import type { Habit } from "./habits.ts";

// Martes 22 de diciembre de 2026 (Madrid, UTC+1).
const DATE = "2026-12-22";
const habits = [{ id: 1, name: "Leer" }] as Habit[];
const meeting = (start: string, end: string): CalendarEvent => ({
  title: "Reunión",
  start: new Date(`${DATE}T${start}:00Z`),
  date: null,
  end: new Date(`${DATE}T${end}:00Z`),
});
const startOfFirstGap = (events: CalendarEvent[], now: string, isFromNow: boolean) =>
  habitGaps(habits, events, DATE, new Date(`${DATE}T${now}:00Z`), isFromNow)[0]?.start;

Deno.test("el hueco de un hábito no empieza antes de ahora si se pide desde ahora", () => {
  // Reunión de 10:00 a 11:30 en Madrid; a las 13:22 el hueco de 11:30 ya ha pasado.
  const events = [meeting("09:00", "10:30")];
  assertEquals(startOfFirstGap(events, "12:22", true), "2026-12-22T12:30:00.000Z");
});

Deno.test("sin pedirlo, los huecos se calculan sobre el día entero para que su clave no cambie con la hora", () => {
  const events = [meeting("09:00", "10:30")];
  assertEquals(startOfFirstGap(events, "12:22", false), "2026-12-22T10:30:00.000Z");
});

Deno.test("desde ahora se descarta el hueco al que ya le queda menos de una hora", () => {
  // Libre hasta las 15:10 (Madrid): a las 14:01 quedan 69 minutos, pero desde las 14:15, el siguiente cuarto, solo 55.
  const events = [meeting("14:10", "20:00")];
  assertEquals(startOfFirstGap(events, "13:01", true), undefined);
});
