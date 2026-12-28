import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { addDaysToDate, formatMadridDateTime, madridClock, madridLocalToUtc, weekdayOf } from "./madrid-time.ts";
import { isUncertain } from "./deliveries.ts";
import { UserFacingError } from "./errors.ts";
import { sendTelegramMessage, type TelegramButton } from "./telegram.ts";

export type Repeat = "daily" | "weekdays" | "weekly" | "monthly";
// 0: sin aviso previo; 30: media hora antes; 1440: un día antes.
export type AdvanceMinutes = 0 | 30 | 1440;

// Índice = día ISO (1 lunes … 7 domingo).
const WEEKDAY_NAMES = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

const REPEAT_LABELS: Record<Repeat, string> = {
  daily: "cada día",
  weekdays: "de lunes a viernes",
  weekly: "cada semana",
  monthly: "cada mes",
};

/** Formato que el modelo debe devolver cuando el mensaje pide un recordatorio (ver message-intent.ts). */
export const REMINDER_INTENT_FORMAT =
  'Pide un recordatorio, o cuenta una cita o un compromiso suyo aunque no diga «recuérdame»: ' +
  '{"intent": "reminder", "text": "<qué hay que recordar, breve>", "notes": null, ' +
  '"local_datetime": "YYYY-MM-DDTHH:mm", "repeat": null, "advance_minutes": null}. notes son las indicaciones o ' +
  'detalles que debe tener presentes (preparación, qué llevar, cómo ir), una por línea, sin quitar ninguna; ' +
  'si no hay, null. local_datetime es la hora de Madrid de la primera vez; si no se repite y no dice qué día, ' +
  'null: no lo inventes. Con día pero sin hora, 09:00. ' +
  'repeat es "daily", "weekdays" (de lunes a viernes), "weekly" o "monthly"; si no se repite, null. ' +
  'advance_minutes es 0 si pide que no haya aviso previo, 30 o 1440 solo si lo pide expresamente; si no, null.';

// Lo bastante para unas indicaciones de una cita, no para pegar un documento entero.
const MAX_NOTES_LENGTH = 1000;

interface ReminderDetails {
  text: string;
  repeat: Repeat | null;
  // Solo con "weekly": días ISO en que toca. Sin ellos, cada 7 días desde la primera vez.
  repeatWeekdays?: number[];
  advanceMinutes?: AdvanceMinutes;
  notes?: string;
}

export type ReminderRequest =
  | ({ kind: "reminder"; remindAt: Date } & ReminderDetails)
  // Sin día: se pregunta antes de guardarlo (ver pending-reminder.ts).
  | ({ kind: "reminder_needs_date" } & ReminderDetails)
  | { kind: "invalid"; message: string };

function invalidReminder(reason: string): ReminderRequest {
  return { kind: "invalid", message: `No he creado el recordatorio: ${reason}.` };
}

function isRepeat(value: unknown): value is Repeat {
  return typeof value === "string" && value in REPEAT_LABELS;
}

function isoWeekday(date: string): number {
  return weekdayOf(date) || 7;
}

/** null si no vienen días; undefined si vienen mal. */
function parseRepeatWeekdays(value: unknown): number[] | null | undefined {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length === 0 || value.length > 7) return undefined;
  if (!value.every((day) => Number.isInteger(day) && day >= 1 && day <= 7)) return undefined;
  const days = [...new Set(value as number[])].sort();
  return days.length === value.length ? days : undefined;
}

function isWeekend(date: string): boolean {
  const weekday = weekdayOf(date);
  return weekday === 0 || weekday === 6;
}

/** Misma hora local de Madrid en otra fecha (respeta el cambio de hora: las 9:00 siguen siendo las 9:00). */
function atSameLocalTime(instant: Date, date: string): Date {
  return madridLocalToUtc(`${date}T${madridClock(instant).localDateTime.slice(11)}`);
}

/** Valida la respuesta del modelo: puede equivocarse y no queremos guardar basura. */
export function parseReminderRequest(raw: unknown, now: Date): ReminderRequest {
  const candidate = raw as {
    text?: unknown;
    notes?: unknown;
    local_datetime?: unknown;
    repeat?: unknown;
    repeat_weekdays?: unknown;
    advance_minutes?: unknown;
  } | null;
  if (typeof candidate?.text !== "string" || candidate.text.trim() === "") {
    return invalidReminder("no he entendido qué quieres que te recuerde");
  }
  const notes = candidate.notes ?? null;
  if (notes !== null && typeof notes !== "string") return invalidReminder("no he entendido las indicaciones");
  if (typeof notes === "string" && notes.trim().length > MAX_NOTES_LENGTH) {
    return invalidReminder(`las indicaciones pasan de ${MAX_NOTES_LENGTH} caracteres`);
  }
  const repeat = candidate.repeat ?? null;
  if (repeat !== null && !isRepeat(repeat)) return invalidReminder("no he entendido cada cuánto se repite");
  const repeatWeekdays = parseRepeatWeekdays(candidate.repeat_weekdays);
  if (repeatWeekdays === undefined || (repeatWeekdays !== null && repeat !== "weekly")) {
    return invalidReminder("no he entendido qué días de la semana se repite");
  }
  const advance = candidate.advance_minutes ?? null;
  if (advance !== null && advance !== 0 && advance !== 30 && advance !== 1440) {
    return invalidReminder("no he entendido cuándo avisarte antes");
  }
  const details: ReminderDetails = {
    text: candidate.text.trim(),
    repeat,
    ...(repeatWeekdays === null ? {} : { repeatWeekdays }),
    ...(advance === null ? {} : { advanceMinutes: advance as AdvanceMinutes }),
    ...(notes?.trim() ? { notes: notes.trim() } : {}),
  };
  const localDateTime = candidate.local_datetime ?? null;
  if (localDateTime === null || localDateTime === "") return { kind: "reminder_needs_date", ...details };
  let remindAt: Date;
  try {
    remindAt = madridLocalToUtc(String(localDateTime));
  } catch {
    return invalidReminder("no he entendido la fecha");
  }
  if (repeat === "weekdays") {
    // De lunes a viernes: si la primera vez cae en fin de semana, empieza el lunes.
    let date = madridClock(remindAt).localDate;
    while (isWeekend(date)) date = addDaysToDate(date, 1);
    remindAt = atSameLocalTime(remindAt, date);
  }
  if (repeatWeekdays !== null) {
    // Igual con los días elegidos: si la fecha dada no es uno de ellos, empieza el siguiente que lo sea.
    let date = madridClock(remindAt).localDate;
    while (!repeatWeekdays.includes(isoWeekday(date))) date = addDaysToDate(date, 1);
    remindAt = atSameLocalTime(remindAt, date);
  }
  // «De lunes a viernes a las 9:30» dicho a las 10: si se repite, empieza la próxima vez en vez de rechazarlo.
  if (repeat !== null && remindAt <= now) remindAt = nextOccurrenceAfter(remindAt, repeat, null, now, repeatWeekdays);
  if (remindAt <= now) return invalidReminder("la fecha que he entendido ya ha pasado");
  return { kind: "reminder", remindAt, ...details };
}

export function suggestAdvanceMinutes(text: string, remindAt: Date, now: Date): 30 | 1440 {
  if (/reuni[oó]n|cita|llamada|videollamada|clase/i.test(text)) return 30;
  if (/cumple|aniversario|viaje|vacaciones|concierto/i.test(text) ||
    remindAt.getTime() - now.getTime() >= 7 * 86_400_000) return 1440;
  return 30;
}

/** Para la confirmación: "" si no se repite, " y después cada semana" si se repite. */
/** La respuesta al guardar un recordatorio, con las indicaciones para que se vea que no se han perdido. */
export function describeSavedReminder(
  request: { text: string; remindAt: Date; repeat: Repeat | null; repeatWeekdays?: number[]; notes?: string },
): string {
  const when = `${formatMadridDateTime(request.remindAt)}${describeRepeat(request.repeat, request.repeatWeekdays)}`;
  const saved = `Te recordaré "${request.text}" el ${when}.`;
  return request.notes ? `${saved}\n\nCon estas indicaciones:\n${request.notes}` : saved;
}

export function describeRepeat(repeat: Repeat | null, repeatWeekdays?: number[] | null): string {
  if (repeat === "weekly" && repeatWeekdays?.length) {
    const names = repeatWeekdays.map((day) => WEEKDAY_NAMES[day]);
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`;
    return ` y después cada ${list}`;
  }
  return repeat ? ` y después ${REPEAT_LABELS[repeat]}` : "";
}

/** El mismo día del mes siguiente, o el último si ese mes es más corto (31 de enero → 28 de febrero). */
function sameDayNextMonth(date: string, day: number): string {
  const [year, month] = date.split("-").map(Number);
  const nextMonthIndex = month % 12; // 0 = enero
  const nextYear = month === 12 ? year + 1 : year;
  const lastDay = new Date(Date.UTC(nextYear, nextMonthIndex + 1, 0)).getUTCDate();
  const nextDay = Math.min(day, lastDay);
  return `${nextYear}-${String(nextMonthIndex + 1).padStart(2, "0")}-${String(nextDay).padStart(2, "0")}`;
}

/** Siguiente vez de un recordatorio que se repite, a la misma hora local de Madrid. */
export function nextOccurrence(
  previous: Date,
  repeat: Repeat,
  repeatDay: number | null,
  repeatWeekdays: number[] | null = null,
): Date {
  const date = madridClock(previous).localDate;
  let next: string;
  switch (repeat) {
    case "daily":
      next = addDaysToDate(date, 1);
      break;
    case "weekly":
      if (repeatWeekdays?.length) {
        next = addDaysToDate(date, 1);
        while (!repeatWeekdays.includes(isoWeekday(next))) next = addDaysToDate(next, 1);
      } else next = addDaysToDate(date, 7);
      break;
    case "weekdays":
      next = addDaysToDate(date, 1);
      while (isWeekend(next)) next = addDaysToDate(next, 1);
      break;
    case "monthly":
      next = sameDayNextMonth(date, repeatDay ?? Number(date.slice(8)));
      break;
  }
  return atSameLocalTime(previous, next);
}

/** Si el bot ha estado parado, salta las veces que ya han pasado: la siguiente siempre es futura. */
export function nextOccurrenceAfter(
  previous: Date,
  repeat: Repeat,
  repeatDay: number | null,
  now: Date,
  repeatWeekdays: number[] | null = null,
): Date {
  let next = nextOccurrence(previous, repeat, repeatDay, repeatWeekdays);
  while (next <= now) next = nextOccurrence(next, repeat, repeatDay, repeatWeekdays);
  return next;
}

export async function saveReminder(
  db: SupabaseClient,
  text: string,
  remindAt: Date,
  repeat: Repeat | null = null,
  advanceMinutes?: AdvanceMinutes,
  notes: string | null = null,
  repeatWeekdays: number[] | null = null,
  originKey: string | null = null,
): Promise<void> {
  const now = new Date();
  const minutes = advanceMinutes ?? suggestAdvanceMinutes(text, remindAt, now);
  const advanceAt = remindAt.getTime() - minutes * 60_000;
  const row = {
    text,
    remind_at: remindAt.toISOString(),
    advance_minutes: minutes,
    advance_at: minutes > 0 && advanceAt > now.getTime() ? new Date(advanceAt).toISOString() : null,
    repeat,
    repeat_day: repeat === "monthly" ? Number(madridClock(remindAt).localDate.slice(8)) : null,
    repeat_weekdays: repeat === "weekly" ? repeatWeekdays : null,
    notes,
  };
  // Con clave de origen, guardarlo dos veces deja uno solo.
  const { error } = originKey
    ? await db.from("reminders").upsert({ ...row, origin_key: originKey }, {
      onConflict: "origin_key",
      ignoreDuplicates: true,
    })
    : await db.from("reminders").insert(row);
  if (error) throw new Error(`No se pudo guardar el recordatorio: ${error.message}`);
}

/**
 * Recordatorios de esos días (hora de Madrid), para "¿qué tengo hoy?". Incluye los ya avisados: siguen siendo parte
 * de lo que hay que hacer ese día.
 */
export async function listRemindersBetween(
  db: SupabaseClient,
  dateFrom: string,
  dateTo: string,
): Promise<{ text: string; remind_at: string }[]> {
  const from = madridLocalToUtc(`${dateFrom}T00:00`), to = madridLocalToUtc(`${addDaysToDate(dateTo, 1)}T00:00`);
  // Los que se repiten solo guardan la próxima vez: sin desplegarlos, uno de cada viernes no saldría la semana que
  // viene. Por eso se piden también los que se repiten aunque su próxima vez sea anterior a esos días.
  const { data, error } = await db.from("reminders").select("text, remind_at, repeat, repeat_day, repeat_weekdays")
    .lt("remind_at", to.toISOString())
    .or(`repeat.not.is.null,remind_at.gte."${from.toISOString()}"`)
    .order("remind_at");
  if (error) throw new Error(`No se pudieron leer los recordatorios: ${error.message}`);
  const occurrences: { text: string; remind_at: string }[] = [];
  for (const reminder of (data ?? []) as Omit<DueReminder, "id" | "notes" | "advance_minutes">[]) {
    let at = new Date(reminder.remind_at);
    // El tope solo evita un bucle sin fin si un dato viniera mal: un mes de avisos diarios son 31.
    for (let count = 0; at < to && count < 400; count++) {
      if (at >= from) occurrences.push({ text: reminder.text, remind_at: at.toISOString() });
      if (!reminder.repeat) break;
      at = nextOccurrence(at, reminder.repeat, reminder.repeat_day, reminder.repeat_weekdays);
    }
  }
  return occurrences.sort((a, b) => a.remind_at.localeCompare(b.remind_at));
}

export function formatRemindersBetween(reminders: { text: string; remind_at: string }[]): string {
  if (reminders.length === 0) return "No tienes recordatorios esos días.";
  const lines = reminders.map((reminder) => `• ${formatMadridDateTime(new Date(reminder.remind_at))} · ${reminder.text}`);
  return ["Recordatorios:", ...lines].join("\n");
}

// --- Botones del aviso ---

type ButtonAction = "done" | "1h" | "tomorrow";

export interface ReminderButton {
  action: ButtonAction;
  reminderId: number;
}

export function reminderButtons(reminderId: number): TelegramButton[][] {
  return [[
    { text: "✅ Hecho", callback_data: `reminder:done:${reminderId}` },
    { text: "⏰ +1 h", callback_data: `reminder:1h:${reminderId}` },
    { text: "📅 Mañana 9:00", callback_data: `reminder:tomorrow:${reminderId}` },
  ]];
}

/** Lee el `callback_data` de un botón. Devuelve null si no es de un recordatorio o está mal formado. */
export function parseReminderButton(data: string): ReminderButton | null {
  const match = data.match(/^reminder:(done|1h|tomorrow):(\d+)$/);
  return match ? { action: match[1] as ButtonAction, reminderId: Number(match[2]) } : null;
}

export function snoozeUntil(action: "1h" | "tomorrow", now: Date): Date {
  if (action === "1h") return new Date(now.getTime() + 3_600_000);
  return madridLocalToUtc(`${addDaysToDate(madridClock(now).localDate, 1)}T09:00`);
}

/**
 * Nueva hora al posponer desde el panel. A diferencia de Telegram, el recordatorio aún no ha sonado: «+1 h» suma a la
 * hora que tenía (si ya pasó, a la actual) y «mañana» es mañana a las 9:00.
 */
export function postponedTime(remindAt: Date, action: "1h" | "tomorrow", now: Date): Date {
  if (action === "tomorrow") return snoozeUntil("tomorrow", now);
  return new Date(Math.max(remindAt.getTime(), now.getTime()) + 3_600_000);
}

/**
 * Mueve un recordatorio pendiente que no se repite. Con repetición no se mueve: la siguiente vez se calcula desde
 * la hora guardada y toda la serie se desplazaría. El `sent_at is null` del UPDATE evita mover uno que acaba de sonar.
 */
export async function postponeReminder(
  db: SupabaseClient,
  reminderId: number,
  action: "1h" | "tomorrow",
  now: Date,
): Promise<Date> {
  const { data: reminder, error } = await db.from("reminders")
    .select("remind_at, repeat, advance_minutes").eq("id", reminderId).is("sent_at", null).maybeSingle();
  if (error) throw new Error(`No se pudo leer el recordatorio: ${error.message}`);
  if (!reminder) throw new UserFacingError("Ese recordatorio ya ha sonado o ya no existe.");
  if (reminder.repeat) {
    throw new UserFacingError("Un recordatorio que se repite no se puede posponer: se movería toda la serie.");
  }
  const previous = new Date(reminder.remind_at);
  const until = postponedTime(previous, action, now);
  // «Mañana 9:00» sobre uno que ya está más lejos lo adelantaría.
  if (until <= previous) throw new UserFacingError("Ya está programado para después de esa hora.");
  const advanceAt = until.getTime() - reminder.advance_minutes * 60_000;
  const { data: moved, error: updateError } = await db.from("reminders")
    .update({
      remind_at: until.toISOString(),
      advance_at: reminder.advance_minutes > 0 && advanceAt > now.getTime() ? new Date(advanceAt).toISOString() : null,
      advance_notified_at: null,
    })
    .eq("id", reminderId).is("sent_at", null).select("id");
  if (updateError) throw new Error(`No se pudo posponer el recordatorio: ${updateError.message}`);
  if (!moved?.length) throw new UserFacingError("Ese recordatorio ya ha sonado o ya no existe.");
  return until;
}

/**
 * Aplica el botón pulsado y devuelve el texto con el que queda el aviso. Posponer crea un recordatorio nuevo de una
 * sola vez: si el original se repite, sigue con su calendario. `messageId` es el aviso pulsado: pulsar dos veces, aunque
 * sean botones distintos, pospone una sola vez.
 */
export async function applyReminderButton(
  db: SupabaseClient,
  button: ReminderButton,
  now: Date,
  messageId: number,
): Promise<string> {
  const { data: reminder, error } = await db.from("reminders").select("text, notes").eq("id", button.reminderId)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer el recordatorio: ${error.message}`);
  if (!reminder) return "Este recordatorio ya no existe.";
  if (button.action === "done") return `⏰ ${reminder.text}\n\n✅ Hecho`;
  const until = snoozeUntil(button.action, now);
  const originKey = `snooze:${button.reminderId}:${messageId}`;
  await saveReminder(db, reminder.text, until, null, undefined, reminder.notes ?? null, null, originKey);
  return `⏰ ${reminder.text}\n\nPospuesto al ${formatMadridDateTime(until)}.`;
}

// --- Envío ---

interface DueReminder {
  id: number;
  text: string;
  notes: string | null;
  remind_at: string;
  repeat: Repeat | null;
  repeat_day: number | null;
  repeat_weekdays: number[] | null;
  advance_minutes: AdvanceMinutes;
}

async function reschedule(db: SupabaseClient, reminder: DueReminder & { repeat: Repeat }, now: Date): Promise<void> {
  const next = nextOccurrenceAfter(new Date(reminder.remind_at), reminder.repeat, reminder.repeat_day, now, reminder.repeat_weekdays);
  const { error } = await db.from("reminders")
    .update({ remind_at: next.toISOString(), sent_at: null,
      advance_at: reminder.advance_minutes > 0 && next.getTime() - reminder.advance_minutes * 60_000 >= now.getTime()
        ? new Date(next.getTime() - reminder.advance_minutes * 60_000).toISOString() : null,
      advance_notified_at: null })
    .eq("id", reminder.id);
  if (error) throw new Error(`No se pudo programar la siguiente vez de "${reminder.text}": ${error.message}`);
}

/** Las indicaciones van en el mismo aviso: es cuando hacen falta (por ejemplo, el ayuno la víspera). */
export function withNotes(message: string, notes: string | null | undefined): string {
  return notes ? `${message}\n\n${notes}` : message;
}

export async function sendDueReminders(db: SupabaseClient, now: Date): Promise<number> {
  const { data: advance, error: advanceError } = await db.from("reminders")
    .update({ advance_notified_at: now.toISOString() })
    .is("sent_at", null).is("advance_notified_at", null)
    .not("advance_at", "is", null).lte("advance_at", now.toISOString())
    .gt("remind_at", now.toISOString())
    .select("id, text, notes, remind_at");
  if (advanceError) throw new Error(`No se pudieron leer los avisos previos: ${advanceError.message}`);
  const failures: unknown[] = [];
  for (const reminder of advance ?? []) {
    const when = formatMadridDateTime(new Date(reminder.remind_at));
    const message = withNotes(`🔔 Aviso previo: ${reminder.text}\n📅 ${when}`, reminder.notes);
    await sendOrRelease(db, reminder.id, "advance_notified_at", () => sendTelegramMessage(message), failures);
  }
  // Se marcan como enviados antes de enviarlos para que dos ejecuciones solapadas no los dupliquen.
  const { data: dueReminders, error } = await db.from("reminders")
    .update({ sent_at: now.toISOString() })
    .is("sent_at", null)
    .lte("remind_at", now.toISOString())
    .select("id, text, notes, remind_at, repeat, repeat_day, repeat_weekdays, advance_minutes");
  if (error) throw new Error(`No se pudieron leer los recordatorios pendientes: ${error.message}`);

  for (const reminder of dueReminders as DueReminder[]) {
    const message = withNotes(`⏰ ${reminder.text}`, reminder.notes);
    const send = () => sendTelegramMessage(message, reminderButtons(reminder.id));
    if (!await sendOrRelease(db, reminder.id, "sent_at", send, failures)) continue;
    if (reminder.repeat) await reschedule(db, { ...reminder, repeat: reminder.repeat }, now);
  }
  // Se han intentado todos: que falle uno no deja sin enviar los demás, ya marcados.
  if (failures.length > 0) throw failures[0];
  return dueReminders.length;
}

/**
 * Si el envío falla se desmarca, para que el siguiente minuto lo reintente. Si no hubo respuesta puede haber llegado:
 * se deja marcado, porque repetirlo sería peor que un aviso dudoso que sigue en el panel. false: no se ha enviado.
 */
async function sendOrRelease(
  db: SupabaseClient,
  reminderId: number,
  mark: "sent_at" | "advance_notified_at",
  send: () => Promise<unknown>,
  failures: unknown[],
): Promise<boolean> {
  try {
    await send();
  } catch (sendError) {
    if (isUncertain(sendError)) {
      console.error("Recordatorio sin confirmación de Telegram: no se repite.");
      return true;
    }
    failures.push(sendError);
    const { error } = await db.from("reminders").update({ [mark]: null }).eq("id", reminderId);
    if (error) throw new Error(`No se pudo dejar el recordatorio para reintentarlo: ${error.message}`);
    return false;
  }
  return true;
}
