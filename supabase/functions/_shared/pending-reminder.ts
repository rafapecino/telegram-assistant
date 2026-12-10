// Un recordatorio dicho sin día («Cita médica, ir en ayunas…») se guarda a medias y se pregunta cuándo es. El siguiente
// mensaje, si es una fecha, lo completa. Sirve igual en Telegram, que no guarda la conversación, y en el panel.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { askGroqForJson } from "./groq.ts";
import { madridClock } from "./madrid-time.ts";
import {
  type AdvanceMinutes,
  describeSavedReminder,
  parseReminderRequest,
  type Repeat,
  saveReminder,
} from "./reminders.ts";

// Pasado este tiempo, un mensaje con una fecha ya no es la respuesta a la pregunta.
const PENDING_MINUTES = 120;

interface PendingDetails {
  text: string;
  repeat: Repeat | null;
  advanceMinutes?: AdvanceMinutes;
  notes?: string;
}

interface PendingRow {
  text: string;
  notes: string | null;
  repeat: Repeat | null;
  advance_minutes: AdvanceMinutes | null;
  created_at: string;
}

async function forgetPendingReminder(db: SupabaseClient): Promise<void> {
  const { error } = await db.from("pending_reminders").delete().gte("id", 0);
  if (error) throw new Error(`No se pudo borrar el recordatorio pendiente: ${error.message}`);
}

/** Guarda el recordatorio sin fecha (solo uno: el último que se ha dicho) y devuelve la pregunta. */
export async function askForReminderDate(db: SupabaseClient, details: PendingDetails): Promise<string> {
  await forgetPendingReminder(db);
  const { error } = await db.from("pending_reminders").insert({
    text: details.text,
    notes: details.notes ?? null,
    repeat: details.repeat,
    advance_minutes: details.advanceMinutes ?? null,
  });
  if (error) throw new Error(`No se pudo guardar el recordatorio pendiente: ${error.message}`);
  return `¿Qué día y a qué hora es «${details.text}»?`;
}

async function loadPendingReminder(db: SupabaseClient, now: Date): Promise<PendingRow | null> {
  const since = new Date(now.getTime() - PENDING_MINUTES * 60_000).toISOString();
  const { data, error } = await db.from("pending_reminders").select("text,notes,repeat,advance_minutes,created_at")
    .gte("created_at", since).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`No se pudo leer el recordatorio pendiente: ${error.message}`);
  return data as PendingRow | null;
}

async function askForDate(pending: PendingRow, message: string, now: Date): Promise<unknown> {
  const clock = madridClock(now);
  const raw = await askGroqForJson(
    [
      `Ahora en Madrid es ${clock.weekday} ${clock.localDateTime}.`,
      `Le has preguntado al usuario qué día y a qué hora es «${pending.text}».`,
      'Si su mensaje dice cuándo, devuelve {"local_datetime": "YYYY-MM-DDTHH:mm"} en hora de Madrid; con día pero ' +
      "sin hora, a las 09:00. Si su mensaje no es esa respuesta (habla de otra cosa), devuelve " +
      '{"local_datetime": null}. Devuelve solo JSON.',
    ].join("\n"),
    message,
  );
  return (raw as { local_datetime?: unknown } | null)?.local_datetime ?? null;
}

/**
 * Si hay un recordatorio esperando su fecha y el mensaje la dice, lo guarda y devuelve la respuesta. Devuelve null
 * si no había nada pendiente o el mensaje habla de otra cosa (entonces se olvida lo pendiente y el mensaje sigue su
 * camino normal).
 */
export async function completePendingReminder(db: SupabaseClient, message: string, now: Date): Promise<string | null> {
  const pending = await loadPendingReminder(db, now);
  if (!pending) return null;
  const localDateTime = await askForDate(pending, message, now);
  const request = localDateTime === null ? null : parseReminderRequest({
    text: pending.text,
    notes: pending.notes,
    local_datetime: localDateTime,
    repeat: pending.repeat,
    advance_minutes: pending.advance_minutes,
  }, now);
  if (request === null || request.kind === "reminder_needs_date") {
    await forgetPendingReminder(db);
    return null;
  }
  // Una fecha que no vale (por ejemplo, ya pasada) se avisa y se deja la pregunta abierta para que la corrija.
  if (request.kind === "invalid") return request.message;
  await saveReminder(db, request.text, request.remindAt, request.repeat, request.advanceMinutes, request.notes ?? null);
  await forgetPendingReminder(db);
  return describeSavedReminder(request);
}
