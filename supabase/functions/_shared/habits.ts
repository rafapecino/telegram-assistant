import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { deliverOnce } from "./deliveries.ts";
import { addDaysToDate, describeDate, isoWeekdayOf, madridClock, madridLocalToUtc } from "./madrid-time.ts";
import { loadOwnerId } from "./owner.ts";
import { updateMessagesWithButton } from "./question-messages.ts";
import { editTelegramMessage, sendTelegramMessage, type TelegramButton } from "./telegram.ts";
import { tidyName } from "./text.ts";

export const HABIT_QUESTION_HOUR = 21;
export const HABIT_ADVANCE_MINUTES = 30;
const MS_PER_MINUTE = 60_000;
const HISTORY_DAYS = 60;
// Margen para preguntar si la tarea de su minuto no llegó a ejecutarse o si hay que reintentar el envío.
const ASK_WINDOW_MINUTES = 30;

/** Formato que el modelo debe devolver cuando el mensaje habla de hábitos (ver message-intent.ts). */
export const HABIT_INTENT_FORMAT =
  'Hábitos diarios: {"intent": "habit", "action": "create", "name": "<hábito, breve>", "done": null}. action es ' +
  '"create" para empezar a seguir uno ("quiero leer cada día"), "log" para apuntar si hoy lo ha hecho ("hoy he hecho ' +
  'ejercicio", con done true o false), "list" para ver cómo va y "delete" para dejar de seguirlo.';

export type HabitRequest =
  | { kind: "habit_create"; name: string }
  | { kind: "habit_delete"; name: string }
  | { kind: "habit_log"; name: string; done: boolean }
  | { kind: "habit_list" }
  | { kind: "invalid"; message: string };

export function parseHabitRequest(raw: unknown): HabitRequest {
  const candidate = raw as { action?: unknown; name?: unknown; done?: unknown } | null;
  if (candidate?.action === "list") return { kind: "habit_list" };
  const name = typeof candidate?.name === "string" ? tidyName(candidate.name).slice(0, 100) : "";
  if (!name) return { kind: "invalid", message: "No he entendido de qué hábito hablas." };
  if (candidate?.action === "create") return { kind: "habit_create", name };
  if (candidate?.action === "delete") return { kind: "habit_delete", name };
  if (candidate?.action === "log") {
    if (typeof candidate.done !== "boolean") return { kind: "invalid", message: "No he entendido si lo has hecho." };
    return { kind: "habit_log", name, done: candidate.done };
  }
  return { kind: "invalid", message: "No he entendido qué hacer con el hábito." };
}

export interface Habit {
  id: number;
  name: string;
  scheduled_days?: number[];
  /** «HH:MM:SS» tal como lo da Postgres; sin hora se pregunta a las 21:00. */
  ask_time?: string | null;
  advance_reminder?: boolean;
  created_at?: string;
}

export interface HabitCheck {
  habit_id: number;
  date: string;
  done: boolean;
}

/** Días seguidos cumplidos hasta hoy. Si hoy aún no se ha contestado, cuenta hasta ayer: la racha no se rompe. */
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

export function currentStreak(checks: HabitCheck[], today: string, scheduledDays = ALL_DAYS): number {
  const doneDays = new Set(checks.filter((check) => check.done).map((check) => check.date));
  const answeredToday = checks.some((check) => check.date === today);
  let day = answeredToday ? today : addDaysToDate(today, -1);
  let streak = 0;
  for (let count = 0; count < 366; count++) {
    if (scheduledDays.includes(isoWeekdayOf(day))) {
      if (!doneDays.has(day)) break;
      streak++;
    }
    day = addDaysToDate(day, -1);
  }
  return streak;
}

/** Hábitos que tocan ese día, para "¿qué tengo hoy?". Hecho o pendiente solo hasta hoy; "" si no toca ninguno. */
export function formatHabitsForDay(habits: Habit[], checks: HabitCheck[], date: string, today: string): string {
  const due = habits.filter((habit) => (habit.scheduled_days ?? ALL_DAYS).includes(isoWeekdayOf(date)));
  if (due.length === 0) return "";
  const lines = due.map((habit) => {
    if (date > today) return `• ${habit.name}`;
    const done = checks.some((check) => check.habit_id === habit.id && check.date === date && check.done);
    return `• ${habit.name}: ${done ? "✅ hecho" : "pendiente"}`;
  });
  return ["Hábitos:", ...lines].join("\n");
}

export const WEEKDAY_NAMES = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

/** Hábitos que tocan en varios días, para "¿qué tengo esta semana?": qué días toca cada uno; "" si ninguno. */
export function formatHabitsForRange(habits: Habit[], dateFrom: string, dateTo: string): string {
  const weekdaysInRange = new Set<number>();
  for (let date = dateFrom; date <= dateTo && weekdaysInRange.size < 7; date = addDaysToDate(date, 1)) {
    weekdaysInRange.add(isoWeekdayOf(date));
  }
  const lines = habits.flatMap((habit) => {
    const days = (habit.scheduled_days ?? ALL_DAYS).filter((day) => weekdaysInRange.has(day)).sort((a, b) => a - b);
    if (days.length === 0) return [];
    if (days.length === weekdaysInRange.size) return [`• ${habit.name}: todos los días`];
    const names = days.map((day) => WEEKDAY_NAMES[day]);
    return [`• ${habit.name}: ${names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names.at(-1)}` : names[0]}`];
  });
  return lines.length ? ["Rutinas:", ...lines].join("\n") : "";
}

/** Cuántos de los últimos 7 días (hoy incluido) se ha cumplido. */
export function doneLastWeek(checks: HabitCheck[], today: string, scheduledDays = ALL_DAYS): number {
  const weekStart = addDaysToDate(today, -6);
  return checks.filter((check) => check.done && check.date >= weekStart && check.date <= today && scheduledDays.includes(isoWeekdayOf(check.date))).length;
}

export function habitButtons(habitId: number, date: string): TelegramButton[][] {
  return [[
    { text: "✅ Sí", callback_data: `habit:yes:${habitId}:${date}` },
    { text: "❌ No", callback_data: `habit:no:${habitId}:${date}` },
  ]];
}

/** El botón lleva la fecha: si se contesta al día siguiente, cuenta para el día en que se preguntó. */
export function parseHabitButton(data: string): { habitId: number; date: string; done: boolean } | null {
  const match = data.match(/^habit:(yes|no):(\d+):(\d{4}-\d{2}-\d{2})$/);
  return match ? { habitId: Number(match[2]), date: match[3], done: match[1] === "yes" } : null;
}

function streakText(streak: number): string {
  return streak === 1 ? "1 día" : `${streak} días`;
}

/** Si la respuesta es de otro día lo dice, para que no parezca la de hoy. */
export function describeAnswer(habit: Habit, done: boolean, streak: number, date?: string, today = date): string {
  if (date !== today) {
    return `${done ? "✅" : "❌"} ${habit.name}, ${describeDate(date!)}: ${done ? "hecho" : "no hecho"}.`;
  }
  if (!done) return `❌ ${habit.name}: hoy no. Mañana más.`;
  return `✅ ${habit.name}: hecho. Racha: ${streakText(streak)}.`;
}

/** Se puede contestar el mismo día y el siguiente. Más tarde el botón ha caducado: se corrige en Hábitos. */
export function isQuestionOpen(date: string, today: string): boolean {
  return date <= today && date >= addDaysToDate(today, -1);
}

export function formatHabitList(habits: Habit[], checks: HabitCheck[], today: string): string {
  if (habits.length === 0) return "No sigues ningún hábito. Prueba con «quiero leer cada día».";
  const lines = habits.map((habit) => {
    const own = checks.filter((check) => check.habit_id === habit.id);
    const days = habit.scheduled_days ?? ALL_DAYS;
    return `• ${habit.name}: racha de ${streakText(currentStreak(own, today, days))} · ${
      doneLastWeek(own, today, days)
    } de ${days.length} días previstos esta semana`;
  });
  const when = `a las ${HABIT_QUESTION_HOUR}:00 o a la hora que les pongas`;
  return [`Tus hábitos (te pregunto los días elegidos ${when}):`, ...lines].join("\n");
}

export async function listHabits(db: SupabaseClient): Promise<Habit[]> {
  const { data, error } = await db.from("habits").select("id, name, scheduled_days, ask_time, advance_reminder, created_at")
    .order("created_at");
  if (error) throw new Error(`No se pudieron leer los hábitos: ${error.message}`);
  return data;
}

export async function loadChecks(db: SupabaseClient, today: string): Promise<HabitCheck[]> {
  const { data, error } = await db.from("habit_checks").select("habit_id, date, done")
    .gte("date", addDaysToDate(today, -HISTORY_DAYS));
  if (error) throw new Error(`No se pudo leer el seguimiento de los hábitos: ${error.message}`);
  return data;
}

export async function createHabit(db: SupabaseClient, name: string): Promise<void> {
  const { error } = await db.from("habits").upsert({ name }, { onConflict: "name", ignoreDuplicates: true });
  if (error) throw new Error(`No se pudo crear el hábito: ${error.message}`);
}

export async function deleteHabit(db: SupabaseClient, habitId: number): Promise<void> {
  const { error } = await db.from("habits").delete().eq("id", habitId);
  if (error) throw new Error(`No se pudo borrar el hábito: ${error.message}`);
}

/** Apunta si se ha cumplido un día y devuelve la racha resultante. */
export async function recordHabit(db: SupabaseClient, habit: Habit, date: string, done: boolean): Promise<number> {
  const { error } = await db.from("habit_checks")
    .upsert({ habit_id: habit.id, date, done, answered_at: new Date().toISOString() }, { onConflict: "habit_id,date" });
  if (error) throw new Error(`No se pudo apuntar el hábito: ${error.message}`);
  const checks = (await loadChecks(db, date)).filter((check) => check.habit_id === habit.id);
  return currentStreak(checks, date, habit.scheduled_days ?? ALL_DAYS);
}

/**
 * Respuesta desde un botón: la primera es la que vale. Pulsar dos veces, o contestar en Telegram lo que ya se contestó
 * en el panel, no cambia nada. Devuelve lo que ha quedado apuntado.
 */
export async function answerHabitQuestion(
  db: SupabaseClient,
  habit: Habit,
  date: string,
  done: boolean,
): Promise<{ done: boolean; streak: number; isNew: boolean }> {
  const { data, error } = await db.from("habit_checks")
    .upsert({ habit_id: habit.id, date, done, answered_at: new Date().toISOString() }, {
      onConflict: "habit_id,date",
      ignoreDuplicates: true,
    }).select("done");
  if (error) throw new Error(`No se pudo apuntar el hábito: ${error.message}`);
  const checks = (await loadChecks(db, date)).filter((check) => check.habit_id === habit.id);
  const isNew = (data ?? []).length > 0;
  return {
    done: isNew ? done : checks.find((check) => check.date === date)?.done ?? done,
    streak: currentStreak(checks, date, habit.scheduled_days ?? ALL_DAYS),
    isNew,
  };
}

/** Quita los botones de la pregunta de ese día, en el panel y en Telegram, cuando se ha apuntado por otro camino. */
export async function closeHabitQuestion(
  db: SupabaseClient,
  habit: Habit,
  date: string,
  text: string,
): Promise<void> {
  await updateMessagesWithButton(db, habitButtons(habit.id, date)[0][0].callback_data, { text });
}

interface OpenQuestion {
  id: number;
  text: string;
  buttons: TelegramButton[][];
  telegram_message_id: number | null;
}

async function findQuestion(db: SupabaseClient, habitId: number, date: string): Promise<OpenQuestion | null> {
  const { data, error } = await db.from("chat_messages").select("id,text,buttons,telegram_message_id")
    .filter("buttons", "cs", JSON.stringify([[{ callback_data: habitButtons(habitId, date)[0][0].callback_data }]]))
    .order("id", { ascending: false }).limit(1);
  if (error) throw new Error(`No se pudo leer la pregunta del hábito: ${error.message}`);
  return data?.[0] ?? null;
}

/** La pregunta queda en el chat del panel aunque Telegram falle, y un reintento no la escribe otra vez. */
async function saveQuestion(
  db: SupabaseClient,
  habit: Habit,
  date: string,
  text: string,
  now: Date,
): Promise<OpenQuestion> {
  const existing = await findQuestion(db, habit.id, date);
  if (existing) return existing;
  const { data, error } = await db.from("chat_messages")
    .insert({ role: "assistant", text, buttons: habitButtons(habit.id, date), created_at: now.toISOString() })
    .select("id,text,buttons,telegram_message_id").single();
  if (error) throw new Error(`No se pudo guardar la pregunta de «${habit.name}» en el chat: ${error.message}`);
  return data;
}

/** Pregunta por Telegram y en el chat del panel. La fecha va escrita: al releerla otro día se sabe de cuál era. */
async function sendQuestion(db: SupabaseClient, habit: Habit, date: string, now: Date): Promise<number> {
  const text = `¿Has hecho «${habit.name}» hoy, ${describeDate(date)}?`;
  const question = await saveQuestion(db, habit, date, text, now);
  const messageId = await sendTelegramMessage(text, habitButtons(habit.id, date));
  // Si se cambió la hora del hábito, ya se había preguntado antes: la copia vieja se queda sin botones.
  if (question.telegram_message_id !== null) {
    await editTelegramMessage(question.telegram_message_id, `${question.text}\n\nTe lo he vuelto a preguntar abajo.`)
      .catch((error) => console.error("No se pudo cerrar la pregunta anterior en Telegram:", error));
  }
  const { error } = await db.from("chat_messages").update({ telegram_message_id: messageId ?? null })
    .eq("id", question.id);
  if (error) throw new Error(`No se pudo enlazar la pregunta con Telegram: ${error.message}`);
  return messageId;
}

/** La hora a la que se pregunta: la del hábito o las 21:00. */
export function habitSlot(habit: Habit): string {
  return habit.ask_time?.slice(0, 5) ?? `${HABIT_QUESTION_HOUR}:00`;
}

/** Una ocurrencia es el hábito, el día local y la franja: su clave impide preguntar dos veces lo mismo. */
async function askHabit(db: SupabaseClient, ownerId: string, habit: Habit, date: string, now: Date): Promise<boolean> {
  const key = `habit:${habit.id}:${date}:${habitSlot(habit)}`;
  return await deliverOnce(db, { ownerId, key, kind: "habit" }, now, () => sendQuestion(db, habit, date, now)) === "sent";
}

async function sendAdvance(db: SupabaseClient, ownerId: string, habit: Habit, date: string, now: Date) {
  const key = `habit-advance:${habit.id}:${date}:${habitSlot(habit)}`;
  const text = `⏰ En ${HABIT_ADVANCE_MINUTES} minutos: «${habit.name}».`;
  return await deliverOnce(db, { ownerId, key, kind: "habit_advance" }, now, () => sendTelegramMessage(text)) ===
    "sent";
}

/** De los que ya existían, los que tocan ese día y aún no se han apuntado. */
export function pendingOn(habits: Habit[], checks: HabitCheck[], date: string): Habit[] {
  const answered = new Set(checks.filter((check) => check.date === date).map((check) => check.habit_id));
  return habits.filter((habit) => isScheduled(habit, date) && !answered.has(habit.id));
}

export function isScheduled(habit: Habit, date: string): boolean {
  if (habit.created_at && madridClock(new Date(habit.created_at)).localDate > date) return false;
  return (habit.scheduled_days ?? ALL_DAYS).includes(isoWeekdayOf(date));
}

async function pendingHabits(db: SupabaseClient, date: string): Promise<Habit[]> {
  const habits = await listHabits(db);
  return habits.length === 0 ? [] : pendingOn(habits, await loadChecks(db, date), date);
}

/**
 * Pregunta ahora por los hábitos sin hora que aún no se hayan apuntado hoy. Es la tarea «habits», para lanzarla a mano:
 * a las 21:00 lo hace `sendDueHabitMessages`. Devuelve cuántas preguntas ha hecho.
 */
export async function askHabits(db: SupabaseClient, now: Date): Promise<number> {
  const today = madridClock(now).localDate;
  const pending = (await pendingHabits(db, today)).filter((habit) => !habit.ask_time);
  if (pending.length === 0) return 0;
  const ownerId = await loadOwnerId(db);
  let sent = 0;
  for (const habit of pending) if (await askHabit(db, ownerId, habit, today, now)) sent++;
  return sent;
}

/**
 * Cada minuto: pregunta por cada hábito a su hora (a las 21:00 si no tiene) y, si lo tiene pedido, avisa 30 minutos
 * antes. Repetir la tarea dentro del margen no repite el mensaje. Devuelve cuántos ha mandado.
 */
export async function sendDueHabitMessages(db: SupabaseClient, now: Date): Promise<number> {
  const today = madridClock(now).localDate;
  const due = (await pendingHabits(db, today)).map((habit) => ({ habit, minutes: minutesSinceSlot(habit, today, now) }))
    .filter(({ habit, minutes }) =>
      minutes < ASK_WINDOW_MINUTES && (minutes >= 0 || habit.advance_reminder && minutes >= -HABIT_ADVANCE_MINUTES)
    );
  if (due.length === 0) return 0;
  const ownerId = await loadOwnerId(db);
  let sent = 0;
  for (const { habit, minutes } of due) {
    const send = minutes >= 0 ? askHabit : sendAdvance;
    if (await send(db, ownerId, habit, today, now)) sent++;
  }
  return sent;
}

function minutesSinceSlot(habit: Habit, date: string, now: Date): number {
  return Math.floor((now.getTime() - madridLocalToUtc(`${date}T${habitSlot(habit)}`).getTime()) / MS_PER_MINUTE);
}

const MAX_EXPIRED_PER_RUN = 50;

/**
 * Las preguntas de hábitos que nadie contestó pierden los botones, en el panel y en Telegram, y dicen que se quedaron
 * sin contestar. El mensaje sigue en el historial. Devuelve cuántas ha cerrado.
 */
export async function closeExpiredQuestions(db: SupabaseClient, now: Date): Promise<number> {
  const today = madridClock(now).localDate;
  const { data, error } = await db.from("chat_messages").select("id,text,buttons,telegram_message_id")
    .not("buttons", "is", null).lt("created_at", madridLocalToUtc(`${addDaysToDate(today, -1)}T00:00`).toISOString())
    .order("id").limit(MAX_EXPIRED_PER_RUN);
  if (error) throw new Error(`No se pudieron leer las preguntas antiguas: ${error.message}`);
  let closed = 0;
  for (const question of (data ?? []) as OpenQuestion[]) {
    const button = parseHabitButton(question.buttons.flat()[0]?.callback_data ?? "");
    if (!button || isQuestionOpen(button.date, today)) continue;
    const text = question.text.replace(" hoy?", `, ${describeDate(button.date)}?`);
    await updateMessagesWithButton(db, habitButtons(button.habitId, button.date)[0][0].callback_data, {
      text: `${text}\n\nSe quedó sin contestar. Puedes apuntarlo en Hábitos.`,
    });
    closed++;
  }
  return closed;
}
