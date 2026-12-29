import { assertEquals } from "jsr:@std/assert@1";
import type { CalendarEvent } from "./calendar.ts";
import { type PlannableTask, taskSlots } from "./day-plan.ts";
import { taskCandidate } from "./home.ts";
import { formatPendingTasks } from "./planning.ts";

const TODAY = "2026-12-29";
// Las 8:00 de Madrid (invierno, UTC+1): antes de que empiece la franja libre, que va de 9:00 a 21:00.
const EARLY = new Date("2026-12-29T07:00:00Z");
const meeting = (from: string, to: string): CalendarEvent => ({
  title: "Reunión ficticia",
  start: new Date(`2026-12-29T${from}:00Z`),
  end: new Date(`2026-12-29T${to}:00Z`),
  date: null,
});
const task = (id: number, minutes: number, overrides: Partial<PlannableTask> = {}): PlannableTask => ({
  id,
  text: `Tarea ${id}`,
  scheduled_on: TODAY,
  due_on: null,
  duration_minutes: minutes,
  ...overrides,
});
const hours = (slot: { start: string; end: string }) => [slot.start.slice(11, 16), slot.end.slice(11, 16)];

Deno.test("las tareas se colocan una tras otra en el primer hueco donde caben", () => {
  const slots = taskSlots([task(1, 30), task(2, 45)], [], TODAY, EARLY);
  assertEquals(slots.map(hours), [["08:00", "08:30"], ["08:30", "09:15"]]);
});

Deno.test("una tarea no cabe en un hueco más corto que ella y pasa al siguiente", () => {
  // Ocupado de 9:00 a 13:00: el primer hueco libre de una hora o más empieza a las 13:00 (UTC 12:00).
  const slots = taskSlots([task(1, 90)], [meeting("08:00", "12:00")], TODAY, EARLY);
  assertEquals(slots.map(hours), [["12:00", "13:30"]]);
});

Deno.test("una tarea más larga que todos los huecos no sale", () => {
  assertEquals(taskSlots([task(1, 480)], [meeting("08:00", "19:30")], TODAY, EARLY), []);
});

Deno.test("van primero las de plazo más cercano y las de menos de cinco entran como máximo", () => {
  const tasks = [task(1, 30, { due_on: "2026-12-31" }), task(2, 30, { due_on: "2026-12-30" }), task(3, 30)];
  assertEquals(taskSlots(tasks, [], TODAY, EARLY).map(({ taskId }) => taskId), [2, 1, 3]);
  const many = Array.from({ length: 8 }, (_, index) => task(index + 1, 5));
  assertEquals(taskSlots(many, [], TODAY, EARLY).length, 5);
});

const open = { id: 1, text: "Pedir cita", scheduled_on: TODAY, due_on: null, duration_minutes: null };

Deno.test("sin plazo ni duración, el aviso de una tarea es el de siempre", () => {
  const candidate = taskCandidate(open, TODAY);
  assertEquals([candidate.reason, candidate.priority], ["Tarea para hoy.", 40]);
});

Deno.test("el plazo sube la prioridad según lo cerca que está y avisa si venció", () => {
  const byDeadline = (due_on: string) => taskCandidate({ ...open, due_on }, TODAY);
  assertEquals(byDeadline("2026-12-29").priority, 55);
  assertEquals(byDeadline("2026-12-30").priority, 50);
  assertEquals(byDeadline("2027-01-05").priority, 40);
  assertEquals(byDeadline("2027-01-05").reason, "Plazo hasta el martes 5 de enero. Tarea para hoy.");
  const overdue = taskCandidate({ ...open, scheduled_on: "2026-12-20", due_on: "2026-12-28" }, TODAY);
  assertEquals(overdue.priority, 71);
  assertEquals(overdue.reason.startsWith("El plazo venció el"), true);
});

Deno.test("la duración se cuenta en el aviso", () => {
  assertEquals(taskCandidate({ ...open, duration_minutes: 20 }, TODAY).reason, "Tarea para hoy. Unos 20 min.");
});

Deno.test("la lista de pendientes enseña el plazo y la duración", () => {
  const text = formatPendingTasks([
    { text: "Renovar el DNI", scheduled_on: TODAY, due_on: "2027-01-08", duration_minutes: 45 },
    { text: "Pagar la tasa", scheduled_on: "2026-12-20", due_on: "2026-12-26", duration_minutes: null },
  ], TODAY);
  assertEquals(
    text,
    "Tareas sin hora:\n• Martes 29 · Renovar el DNI [plazo el viernes, 8 de enero, 45 min]\n" +
      "• Pagar la tasa (pendiente desde el domingo, 20 de diciembre) [plazo vencido el sábado, 26 de diciembre]",
  );
});
