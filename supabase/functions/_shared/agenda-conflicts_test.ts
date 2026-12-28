import { assertEquals } from "jsr:@std/assert@1.0.19";
import { conflictCandidates, findConflicts } from "./agenda-conflicts.ts";
import type { CalendarEvent } from "./calendar.ts";

// Martes 29 de diciembre de 2026: Madrid va una hora por delante de UTC.
const TODAY = "2026-12-29";
const NOW = new Date("2026-12-29T07:00:00Z");
const appointment = (title: string, start: string, end: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  title,
  start: new Date(`2026-12-29T${start}:00Z`),
  date: null,
  end: new Date(`2026-12-29T${end}:00Z`),
  ...extra,
});
const titles = (events: CalendarEvent[]) =>
  findConflicts(events).map(({ first, second }) => `${first.title}+${second.title}`);

Deno.test("dos citas que se cruzan son un choque, estén en el orden que estén", () => {
  const events = [appointment("Reunión", "09:30", "10:30"), appointment("Dentista", "09:00", "10:00")];
  assertEquals(titles(events), ["Dentista+Reunión"]);
});

Deno.test("terminar justo cuando empieza la otra no es un choque", () => {
  assertEquals(titles([appointment("A", "09:00", "10:00"), appointment("B", "10:00", "11:00")]), []);
});

Deno.test("una cita que contiene a otra choca con ella", () => {
  assertEquals(titles([appointment("Larga", "09:00", "12:00"), appointment("Corta", "10:00", "10:30")]), [
    "Larga+Corta",
  ]);
});

Deno.test("una cita larga choca con cada una de las que cruza, no solo con la primera", () => {
  const events = [
    appointment("Larga", "09:00", "12:00"),
    appointment("A", "09:30", "10:00"),
    appointment("B", "11:00", "11:30"),
  ];
  assertEquals(titles(events), ["Larga+A", "Larga+B"]);
});

Deno.test("la misma cita copiada en los dos calendarios no cuenta", () => {
  const events = [
    appointment("Reunión de equipo", "09:00", "10:00"),
    appointment("reunión de equipo", "09:00", "10:00"),
  ];
  assertEquals(titles(events), []);
});

Deno.test("dos citas distintas a la misma hora sí chocan", () => {
  assertEquals(titles([appointment("Médico", "09:00", "10:00"), appointment("Reunión", "09:00", "10:00")]).length, 1);
});

Deno.test("los eventos de todo el día, los festivos y los sin fin de hora no cuentan", () => {
  const events = [
    appointment("Reunión", "09:00", "10:00"),
    { title: "Cumpleaños", start: null, date: TODAY } as CalendarEvent,
    appointment("Festivo", "00:00", "03:00", { isSpecialDay: true }),
    { title: "Sin fin", start: new Date("2026-12-29T09:30:00Z"), date: null } as CalendarEvent,
  ];
  assertEquals(titles(events), []);
});

Deno.test("un bloque de 8 horas o más no choca con las citas de dentro", () => {
  const events = [appointment("Teletrabajo", "08:00", "16:00"), appointment("Reunión", "10:00", "11:00")];
  assertEquals(titles(events), []);
  assertEquals(
    titles([appointment("Casi bloque", "08:00", "15:59"), appointment("Reunión", "10:00", "11:00")]).length,
    1,
  );
});

Deno.test("el aviso dice qué citas son, sus horas en Madrid y cuándo", () => {
  const [notice] = conflictCandidates(
    [appointment("Dentista", "09:00", "10:00"), appointment("Reunión", "09:30", "10:30")],
    NOW,
    TODAY,
  );
  assertEquals(notice.title, "«Dentista» (10:00–11:00) y «Reunión» (10:30–11:30) se pisan hoy.");
  assertEquals(notice.topic, "conflicts");
  assertEquals(notice.validUntil, new Date("2026-12-29T09:30:00Z"));
});

Deno.test("para mañana dice «mañana» y para más lejos, el día", () => {
  const onDay = (day: string) => {
    const events = [
      { ...appointment("A", "09:00", "10:00"), start: new Date(`${day}T09:00:00Z`), end: new Date(`${day}T10:00:00Z`) },
      { ...appointment("B", "09:30", "10:30"), start: new Date(`${day}T09:30:00Z`), end: new Date(`${day}T10:30:00Z`) },
    ];
    return conflictCandidates(events, NOW, TODAY)[0].title;
  };
  assertEquals(onDay("2026-12-30").endsWith("se pisan mañana."), true);
  assertEquals(onDay("2026-12-31").endsWith("se pisan el jueves 31 de diciembre."), true);
});

Deno.test("no avisa de un cruce que ya ha empezado", () => {
  const events = [appointment("A", "09:00", "10:00"), appointment("B", "09:30", "10:30")];
  assertEquals(conflictCandidates(events, new Date("2026-12-29T09:45:00Z"), TODAY), []);
});

Deno.test("la clave no cambia con la hora a la que se calcula y sí si se mueve una cita", () => {
  const events = [appointment("A", "09:00", "10:00"), appointment("B", "09:30", "10:30")];
  const early = conflictCandidates(events, NOW, TODAY)[0].key;
  assertEquals(conflictCandidates(events, new Date("2026-12-29T08:00:00Z"), TODAY)[0].key, early);
  const moved = [appointment("A", "09:00", "10:00"), appointment("B", "09:45", "10:30")];
  assertEquals(conflictCandidates(moved, NOW, TODAY)[0].key === early, false);
});

Deno.test("un día cargado no pasa de tres avisos", () => {
  const events = Array.from({ length: 6 }, (_, index) => appointment(`Cita ${index}`, "09:00", "10:00"));
  assertEquals(conflictCandidates(events, NOW, TODAY).length, 3);
});
