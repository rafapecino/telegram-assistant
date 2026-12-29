// Atajos del chat del panel: resúmenes de la agenda que se montan con los datos guardados. No pasan por Groq, así no
// gastan cuota ni hay riesgo de que el modelo entienda otra cosa.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { type CalendarEvent, CalendarNotConnectedError } from "./calendar.ts";
import { replyToLife } from "./life.ts";
import { addDaysToDate, madridClock, madridLocalToUtc, weekdayOf } from "./madrid-time.ts";
import { listAllEvents } from "./outlook.ts";
import { replyToAgenda } from "./personal-replies.ts";

/** Cada atajo y la pregunta con la que queda en la conversación. */
export const SHORTCUT_QUESTIONS = {
  tomorrow: "¿Qué tengo mañana?",
  rest_of_week: "¿Qué me queda esta semana?",
  next_week: "Resumen de la próxima semana",
  free_slots: "Huecos libres en los próximos 7 días",
  pending: "¿Qué tengo pendiente?",
} as const;

export type Shortcut = keyof typeof SHORTCUT_QUESTIONS;

export function isShortcut(value: unknown): value is Shortcut {
  return typeof value === "string" && Object.hasOwn(SHORTCUT_QUESTIONS, value);
}

// Los huecos se buscan en horas en las que tiene sentido quedar o hacer algo, y de al menos una hora.
const FREE_FROM = "09:00";
const FREE_TO = "21:00";
const MIN_FREE_MINUTES = 60;
const FREE_SLOT_DAYS = 7;
const MS_PER_MINUTE = 60_000;
const QUARTER_HOUR_MS = 15 * MS_PER_MINUTE;

const dayFormat = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortDayFormat = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", timeZone: "UTC" });
const timeFormat = new Intl.DateTimeFormat("es-ES", { hour: "numeric", minute: "2-digit", timeZone: "Europe/Madrid" });

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const longDay = (date: string) => dayFormat.format(new Date(`${date}T12:00:00Z`));

/** Días que abarca cada resumen de agenda; la semana va de lunes a domingo. */
export function shortcutRange(shortcut: "tomorrow" | "rest_of_week" | "next_week", today: string) {
  const monday = addDaysToDate(today, -((weekdayOf(today) + 6) % 7));
  if (shortcut === "tomorrow") return { from: addDaysToDate(today, 1), to: addDaysToDate(today, 1) };
  if (shortcut === "rest_of_week") return { from: today, to: addDaysToDate(monday, 6) };
  return { from: addDaysToDate(monday, 7), to: addDaysToDate(monday, 13) };
}

function rangeTitle(shortcut: "tomorrow" | "rest_of_week" | "next_week", from: string, to: string): string {
  if (shortcut === "tomorrow") return `🗓️ Mañana, ${longDay(from)}`;
  const span = from === to ? longDay(from) : `del ${longDay(from)} al ${longDay(to)}`;
  return `🗓️ ${shortcut === "next_week" ? "Próxima semana" : "Lo que queda de semana"}: ${span}`;
}

interface PendingTask {
  text: string;
  scheduled_on: string;
  due_on?: string | null;
  duration_minutes?: number | null;
}

/** Las tareas sin hora siguen en el Inicio hasta completarlas: cuentan las de esos días y las que se arrastran. */
export function formatPendingTasks(tasks: PendingTask[], today: string): string {
  if (!tasks.length) return "";
  const lines = tasks.map((task) => {
    const details = [
      task.due_on &&
      (task.due_on < today ? `plazo vencido el ${longDay(task.due_on)}` : `plazo el ${longDay(task.due_on)}`),
      task.duration_minutes && `${task.duration_minutes} min`,
    ].filter(Boolean);
    const suffix = details.length ? ` [${details.join(", ")}]` : "";
    return task.scheduled_on < today
      ? `• ${task.text} (pendiente desde el ${longDay(task.scheduled_on)})${suffix}`
      : `• ${capitalize(shortDayFormat.format(new Date(`${task.scheduled_on}T12:00:00Z`)))} · ${task.text}${suffix}`;
  });
  return ["Tareas sin hora:", ...lines].join("\n");
}

async function loadPendingTasks(db: SupabaseClient, until: string): Promise<PendingTask[]> {
  const { data, error } = await db.from("tasks").select("text, scheduled_on, due_on, duration_minutes").is(
    "completed_at",
    null,
  )
    .lte("scheduled_on", until).order("scheduled_on").limit(20);
  if (error) throw new Error(`No se pudieron leer las tareas: ${error.message}`);
  return data ?? [];
}

async function replyToAgendaShortcut(
  db: SupabaseClient,
  shortcut: "tomorrow" | "rest_of_week" | "next_week",
  today: string,
): Promise<string> {
  const { from, to } = shortcutRange(shortcut, today);
  const [agenda, tasks] = await Promise.all([replyToAgenda(db, from, to, today), loadPendingTasks(db, to)]);
  return [rangeTitle(shortcut, from, to), agenda, formatPendingTasks(tasks, today)].filter(Boolean).join("\n\n");
}

interface Interval {
  start: number;
  end: number;
}

/** Ratos libres de un día entre FREE_FROM y FREE_TO, quitando los eventos con hora (los de todo el día no ocupan). */
export function freeIntervals(events: CalendarEvent[], date: string, now: Date): Interval[] {
  const dayStart = madridLocalToUtc(`${date}T${FREE_FROM}`).getTime();
  const dayEnd = madridLocalToUtc(`${date}T${FREE_TO}`).getTime();
  // Hoy solo cuenta lo que queda, desde el siguiente cuarto de hora.
  let cursor = Math.max(dayStart, Math.ceil(now.getTime() / QUARTER_HOUR_MS) * QUARTER_HOUR_MS);
  const busy = events
    .filter((event) => event.start)
    // Sin hora de fin se cuenta una hora, lo habitual en una reunión.
    .map((event) => ({
      start: event.start!.getTime(),
      end: event.end?.getTime() ?? event.start!.getTime() + 60 * MS_PER_MINUTE,
    }))
    .filter((interval) => interval.end > cursor && interval.start < dayEnd)
    .sort((a, b) => a.start - b.start);
  const free: Interval[] = [];
  for (const interval of [...busy, { start: dayEnd, end: dayEnd }]) {
    if (interval.start - cursor >= MIN_FREE_MINUTES * MS_PER_MINUTE) free.push({ start: cursor, end: interval.start });
    cursor = Math.max(cursor, interval.end);
  }
  return free;
}

function describeFreeDay(events: CalendarEvent[], date: string, now: Date): string {
  const dayStart = madridLocalToUtc(`${date}T${FREE_FROM}`).getTime();
  const dayEnd = madridLocalToUtc(`${date}T${FREE_TO}`).getTime();
  const free = freeIntervals(events, date, now);
  const allDay = events.filter((event) => event.date === date).map((event) => event.title);
  const name = capitalize(shortDayFormat.format(new Date(`${date}T12:00:00Z`)));
  const slots = free.length === 1 && free[0].start === dayStart && free[0].end === dayEnd
    ? "libre todo el día"
    : free.length
    ? free.map((slot) => `${timeFormat.format(slot.start)}–${timeFormat.format(slot.end)}`).join(", ")
    : "sin huecos de una hora";
  return `• ${name}: ${slots}${allDay.length ? ` (todo el día: ${allDay.join(", ")})` : ""}`;
}

/** Los próximos 7 días, hoy incluido si aún queda hueco. */
export function formatFreeSlots(events: CalendarEvent[], today: string, now: Date): string {
  const days: string[] = [];
  for (let offset = 0; offset < FREE_SLOT_DAYS; offset++) {
    const date = addDaysToDate(today, offset);
    // Hoy pasadas las 21:00 ya no hay nada que buscar.
    if (offset > 0 || now < madridLocalToUtc(`${date}T${FREE_TO}`)) days.push(date);
  }
  return [
    `🕒 Huecos libres de al menos una hora, de ${FREE_FROM.replace(/^0/, "")} a ${FREE_TO}:`,
    ...days.map((date) => describeFreeDay(events, date, now)),
    "Solo cuento los eventos del calendario; los recordatorios no ocupan tiempo.",
  ].join("\n");
}

async function replyToFreeSlots(db: SupabaseClient, today: string, now: Date): Promise<string> {
  try {
    const events = await listAllEvents(db, today, addDaysToDate(today, FREE_SLOT_DAYS - 1));
    return formatFreeSlots(events, today, now);
  } catch (error) {
    // Sin calendario no se puede saber qué está ocupado: se explica cómo conectarlo.
    if (error instanceof CalendarNotConnectedError) return error.message;
    throw error;
  }
}

export function replyToShortcut(db: SupabaseClient, shortcut: Shortcut, now: Date): Promise<string> {
  const today = madridClock(now).localDate;
  if (shortcut === "free_slots") return replyToFreeSlots(db, today, now);
  if (shortcut === "pending") return replyToLife(db, { resource: "list" }, now);
  return replyToAgendaShortcut(db, shortcut, today);
}
