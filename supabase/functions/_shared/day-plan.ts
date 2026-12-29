// Plan de un día: citas, a qué hora salir, tiempo y huecos para los hábitos. Es de solo lectura: no toca la agenda.
// Lo que se tarda en llegar lo apunta el usuario una vez por sitio; así no hay que mandar sus direcciones a nadie.
import { type CalendarEvent, CalendarNotConnectedError } from "./calendar.ts";
import { type Candidate, type Context, URGENT_PRIORITY } from "./candidates.ts";
import { describeError, UserFacingError } from "./errors.ts";
import { isCalendarDate } from "./expense-queries.ts";
import { type Input, readDate, readId, readInteger, readText } from "./fields.ts";
import { type Habit, isScheduled, listHabits, loadChecks } from "./habits.ts";
import { addDaysToDate, describeDate, madridClock, madridLocalToUtc } from "./madrid-time.ts";
import { listAllEvents } from "./outlook.ts";
import { deleteOwned, insertOwned, listOwned, type OwnedTable, updateOwned } from "./owned.ts";
import { freeIntervals } from "./planning.ts";
import { loadPreferences } from "./preferences.ts";
import { comparable } from "./text.ts";
import { describeWeather, fetchForecast, FORECAST_DAYS, isRainExpected, mainPlace } from "./weather.ts";

const MS_PER_MINUTE = 60_000;
/** Con cuánta antelación se avisa de la hora de salir. */
const NOTICE_MINUTES = 30;
const MAX_PLACES = 100;

export interface TravelPlace {
  id: number;
  name: string;
  minutes: number;
  updated_at: string;
}
const PLACES: OwnedTable<TravelPlace> = {
  table: "travel_places",
  columns: "id,name,minutes,updated_at",
  what: "el sitio",
};

const time = (instant: Date) => madridClock(instant).localDateTime.slice(11);
const hasEnded = (event: CalendarEvent, now: Date) => (event.end ?? event.start!).getTime() <= now.getTime();

export interface PlannedEvent {
  title: string;
  /** null: todo el día. */
  start: string | null;
  end: string | null;
  location: string | null;
  isVirtual: boolean;
  /** null si es virtual, dura todo el día o falta cuánto se tarda. */
  departure: { at: string; reason: string } | null;
  /** Cita con sitio del que no se sabe cuánto se tarda: es el único dato que se pide. */
  needsTravelTime: boolean;
}

/** El sitio apuntado que aparece en el lugar o en el título de la cita; si encajan varios, el nombre más largo. */
export function findTravel(event: CalendarEvent, places: TravelPlace[]): TravelPlace | null {
  const text = ` ${comparable(`${event.location ?? ""} ${event.title}`).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  const key = (place: TravelPlace) => comparable(place.name).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return places.filter((place) => key(place) && text.includes(` ${key(place)} `))
    .sort((a, b) => key(b).length - key(a).length)[0] ?? null;
}

/** Salida = inicio − lo que se tarda − margen. */
export function planEvent(event: CalendarEvent, places: TravelPlace[], margin: number): PlannedEvent {
  const isVirtual = event.isVirtual === true, travel = event.start && !isVirtual ? findTravel(event, places) : null;
  const at = travel && new Date(event.start!.getTime() - (travel.minutes + margin) * MS_PER_MINUTE);
  return {
    title: event.title,
    start: event.start?.toISOString() ?? null,
    end: event.end?.toISOString() ?? null,
    location: event.location ?? null,
    isVirtual,
    departure: at && {
      at: at.toISOString(),
      reason: `Empieza a las ${time(event.start!)}; ${travel!.minutes} min hasta «${travel!.name}» (lo apuntaste el ${
        describeDate(madridClock(new Date(travel!.updated_at)).localDate)
      }) y ${margin} de margen.`,
    },
    needsTravelTime: Boolean(event.start && !isVirtual && event.location && !travel),
  };
}

export interface HabitGap {
  habitId: number;
  habit: string;
  start: string;
  end: string;
}

/**
 * Un hueco por hábito sin contestar. Por defecto se calculan sobre el día entero para que no cambien según avanza la
 * hora: la clave de los avisos lleva el inicio del hueco y, si se movía, cada pasada mandaría uno nuevo. Quien solo
 * enseña los huecos (el plan del panel) pide `isFromNow`, para no ofrecer uno que ya ha pasado.
 */
export function habitGaps(
  habits: Habit[],
  events: CalendarEvent[],
  date: string,
  now: Date,
  isFromNow = false,
): HabitGap[] {
  const slots = freeIntervals(events, date, isFromNow ? now : madridLocalToUtc(`${date}T00:00`))
    .filter((slot) => slot.end - Math.max(slot.start, now.getTime()) >= 60 * MS_PER_MINUTE);
  if (!slots.length) return [];
  return habits.map((habit, index) => {
    const slot = slots[Math.min(index, slots.length - 1)];
    return {
      habitId: habit.id,
      habit: habit.name,
      start: new Date(slot.start).toISOString(),
      end: new Date(slot.end).toISOString(),
    };
  });
}

export interface PlannableTask {
  id: number;
  text: string;
  scheduled_on: string;
  due_on: string | null;
  duration_minutes: number;
}
export interface TaskSlot {
  taskId: number;
  task: string;
  minutes: number;
  start: string;
  end: string;
}
const MAX_TASK_SLOTS = 5;

/**
 * En qué hueco libre cabe cada tarea con duración: primero las de plazo más cercano, cada una en el primer hueco donde
 * entra, y la siguiente a continuación. Es solo una propuesta: no se escribe nada en la agenda. Los huecos son los de
 * siempre (de una hora o más), así que una tarea más larga que cualquiera de ellos no sale.
 */
export function taskSlots(tasks: PlannableTask[], events: CalendarEvent[], date: string, now: Date): TaskSlot[] {
  const slots = freeIntervals(events, date, now).map((slot) => ({ ...slot }));
  const ordered = [...tasks].sort((a, b) =>
    (a.due_on ?? "9999-12-31").localeCompare(b.due_on ?? "9999-12-31") ||
    a.scheduled_on.localeCompare(b.scheduled_on) || a.id - b.id
  );
  const placed: TaskSlot[] = [];
  for (const task of ordered) {
    const length = task.duration_minutes * MS_PER_MINUTE;
    const slot = slots.find((candidate) => candidate.end - candidate.start >= length);
    if (!slot) continue;
    placed.push({
      taskId: task.id,
      task: task.text,
      minutes: task.duration_minutes,
      start: new Date(slot.start).toISOString(),
      end: new Date(slot.start + length).toISOString(),
    });
    slot.start += length;
    if (placed.length === MAX_TASK_SLOTS) break;
  }
  return placed;
}

async function pendingTasksWithDuration({ db }: Context, date: string): Promise<PlannableTask[]> {
  const { data, error } = await db.from("tasks").select("id,text,scheduled_on,due_on,duration_minutes")
    .is("completed_at", null).not("duration_minutes", "is", null).lte("scheduled_on", date).limit(50);
  if (error) throw new Error(`No se pudieron leer las tareas: ${error.message}`);
  return (data ?? []) as PlannableTask[];
}

async function pendingHabits({ db, today }: Context, date: string): Promise<Habit[]> {
  const [habits, checks] = await Promise.all([listHabits(db), loadChecks(db, today)]);
  return habits.filter((habit) =>
    isScheduled(habit, date) && !checks.some((check) => check.habit_id === habit.id && check.date === date)
  );
}

/** Una fuente que falla no tumba el plan: se dice cuál y se enseña el resto. */
interface Source {
  name: string;
  /** Cuándo se obtuvo, o por qué falta. */
  status: string;
  isAvailable: boolean;
}

async function readSource<T>(
  name: string,
  now: Date,
  load: () => Promise<T>,
): Promise<{ value: T | null; source: Source }> {
  try {
    return { value: await load(), source: { name, status: `consultado a las ${time(now)}`, isAvailable: true } };
  } catch (error) {
    if (!(error instanceof CalendarNotConnectedError)) console.error(`Plan del día (${name}):`, error);
    return { value: null, source: { name, status: describeError(error), isAvailable: false } };
  }
}

async function loadWeather(date: string, today: string) {
  const place = await mainPlace();
  const day = (await fetchForecast(place, FORECAST_DAYS)).find((forecast) => forecast.date === date);
  if (!day) {
    throw new UserFacingError(`Solo hay previsión hasta el ${describeDate(addDaysToDate(today, FORECAST_DAYS - 1))}.`);
  }
  return { text: describeWeather({ city: place.name, ...day }), isRainExpected: isRainExpected(day) };
}

export async function loadDayPlan(context: Context, requested?: unknown) {
  const { db, ownerId, now, today } = context;
  const date = requested ? readDate(requested, "la fecha") : today;
  const [places, preferences, habits, tasks, agenda, weather] = await Promise.all([
    listOwned(db, ownerId, PLACES),
    loadPreferences(db, ownerId),
    pendingHabits(context, date),
    pendingTasksWithDuration(context, date),
    readSource("tu calendario", now, () => listAllEvents(db, date, date)),
    readSource("Open-Meteo", now, () => loadWeather(date, today)),
  ]);
  const margin = preferences.departure_margin_minutes;
  const events = (agenda.value ?? []).filter((event) => !event.start || !hasEnded(event, now));
  return {
    date,
    events: events.map((event) => planEvent(event, places, margin)),
    // Sin calendario no se sabe qué está ocupado: no se inventan huecos.
    gaps: agenda.value && date >= today ? habitGaps(habits, agenda.value, date, now, true) : [],
    taskSlots: agenda.value && date >= today
      ? taskSlots(tasks, agenda.value, date, date === today ? now : madridLocalToUtc(`${date}T00:00`))
      : [],
    weather: weather.value,
    sources: [agenda.source, weather.source],
    places,
    margin,
  };
}

export async function writeTravelPlace({ db, ownerId, now }: Context, input: Input): Promise<void> {
  if (input.action === "delete") return await deleteOwned(db, ownerId, PLACES, readId(input.id));
  await saveTravelPlace({ db, ownerId, now }, readText(input.name, "el sitio", 120), input.minutes);
}

/** Apuntar otra vez el mismo sitio corrige los minutos. */
async function saveTravelPlace(
  { db, ownerId, now }: Pick<Context, "db" | "ownerId" | "now">,
  name: string,
  raw: unknown,
) {
  const minutes = readInteger(raw, "lo que tardas", 1, 600), places = await listOwned(db, ownerId, PLACES);
  const known = places.find((place) => comparable(place.name) === comparable(name));
  const values = { minutes, updated_at: now.toISOString() };
  if (known) return await updateOwned(db, ownerId, PLACES, known.id, values);
  if (places.length >= MAX_PLACES) throw new UserFacingError(`Tienes ${MAX_PLACES} sitios, que es el máximo.`);
  return await insertOwned(db, ownerId, PLACES, { name, ...values });
}

const departureTitle = ({ title, departure, start }: PlannedEvent) =>
  `Sal a las ${time(new Date(departure!.at))} para «${title}» (${time(new Date(start!))})`;

/** Desde media hora antes de salir hasta que empieza la cita. Si la cita se mueve, cambia la clave y este se retira. */
export async function departureNotices(context: Context): Promise<Candidate[]> {
  const { db, ownerId, now, today } = context;
  const places = await listOwned(db, ownerId, PLACES);
  if (!places.length) return [];
  const { departure_margin_minutes: margin } = await loadPreferences(db, ownerId);
  const events = (await listAllEvents(db, today, addDaysToDate(today, 1))).map((event) =>
    planEvent(event, places, margin)
  );
  return events.flatMap((event) => {
    if (!event.departure || now.getTime() < Date.parse(event.departure.at) - NOTICE_MINUTES * MS_PER_MINUTE) return [];
    if (now.getTime() >= Date.parse(event.start!)) return [];
    return [{
      key: `departure:${event.start}:${event.title.slice(0, 120)}`,
      series: "departures",
      topic: "departures" as const,
      title: `${departureTitle(event)}.`,
      reason: event.departure.reason,
      sources: ["tu calendario", "lo que apuntaste que tardas"],
      priority: URGENT_PRIORITY,
      section: "calendar",
      validUntil: new Date(event.start!),
    }];
  });
}

/** Un hueco al día como mucho, para el primer hábito sin contestar. */
export async function gapNotices(context: Context): Promise<Candidate[]> {
  const { db, now, today } = context, habits = await pendingHabits(context, today);
  if (!habits.length) return [];
  const [gap] = habitGaps(habits, await listAllEvents(db, today, today), today, now);
  if (!gap) return [];
  const start = new Date(gap.start), end = new Date(gap.end);
  return [{
    key: `habit_gap:${today}:${gap.habitId}:${time(start)}`,
    series: "habit_gaps",
    topic: "habit_gaps",
    title: `Tienes libre de ${time(start)} a ${time(end)}: ¿lo usas para «${gap.habit}»?`,
    reason: `Hoy toca «${gap.habit}» y no está contestado. No he cambiado nada en tu agenda.`,
    sources: ["tu calendario", "tus hábitos"],
    priority: 25,
    section: "calendar",
    validUntil: end,
  }];
}

/** Las salidas de hoy, para el resumen de la mañana. */
export async function departureLines(context: Context): Promise<string[]> {
  const { db, ownerId, today, now } = context, places = await listOwned(db, ownerId, PLACES);
  if (!places.length) return [];
  const { departure_margin_minutes: margin } = await loadPreferences(db, ownerId);
  try {
    return (await listAllEvents(db, today, today)).map((event) => planEvent(event, places, margin))
      .filter((event) => event.departure && Date.parse(event.departure.at) > now.getTime())
      .map((event) => `🚶 ${departureTitle(event)}.`);
  } catch (error) {
    if (error instanceof CalendarNotConnectedError) return [];
    throw error;
  }
}

export const DAY_PLAN_INTENT_FORMAT =
  'Plan del día, si pregunta cómo se organiza el día o a qué hora tiene que salir para una cita: {"intent": "day_plan", ' +
  '"action": "show", "date": "YYYY-MM-DD"}. Lo que tarda en llegar a un sitio («tardo 25 minutos al dentista»): ' +
  '{"intent": "day_plan", "action": "travel", "place": "<sitio, como sale en su agenda>", "minutes": 25}';

export type DayPlanRequest = { kind: "day_plan"; date: string | null } | {
  kind: "travel_time";
  place: unknown;
  minutes: unknown;
};

export function parseDayPlanRequest(raw: Input): DayPlanRequest {
  if (raw.action === "travel") return { kind: "travel_time", place: raw.place, minutes: raw.minutes };
  return { kind: "day_plan", date: isCalendarDate(raw.date) ? raw.date as string : null };
}

function eventLines(event: PlannedEvent): string[] {
  const hour = event.start ? time(new Date(event.start)) : "Todo el día";
  if (event.departure) {
    return [
      `• ${hour} ${event.title}`,
      `  🚶 Sal a las ${time(new Date(event.departure.at))}. ${event.departure.reason}`,
    ];
  }
  if (event.isVirtual) return [`• ${hour} ${event.title} (virtual)`];
  if (!event.needsTravelTime) return [`• ${hour} ${event.title}`];
  return [`• ${hour} ${event.title}`, `  No sé cuánto tardas a ${event.location}. Dime «tardo 20 minutos a …».`];
}

export async function replyToDayPlan(context: Context, request: DayPlanRequest): Promise<string> {
  if (request.kind === "travel_time") {
    const place = await saveTravelPlace(context, readText(request.place, "el sitio", 120), request.minutes);
    return `Apuntado: tardas ${place.minutes} minutos a «${place.name}». Lo resto para decirte a qué hora salir.`;
  }
  const plan = await loadDayPlan(context, request.date);
  const missing = plan.sources.filter(({ isAvailable }) => !isAvailable);
  const isAgendaKnown = plan.sources[0].isAvailable;
  return [
    `🗓️ Plan del ${describeDate(plan.date)}`,
    ...(plan.events.length ? plan.events.flatMap(eventLines) : isAgendaKnown ? ["No tienes más citas."] : []),
    ...(plan.weather ? [plan.weather.text] : []),
    ...plan.gaps.map((gap) =>
      `💡 ${gap.habit}: tienes libre de ${time(new Date(gap.start))} a ${time(new Date(gap.end))}.`
    ),
    ...plan.taskSlots.map((slot) =>
      `🕒 «${slot.task}» (${slot.minutes} min) cabe de ${time(new Date(slot.start))} a ${time(new Date(slot.end))}.`
    ),
    ...missing.map(({ name, status }) => `(Sin datos de ${name}: ${status})`),
  ].join("\n");
}
