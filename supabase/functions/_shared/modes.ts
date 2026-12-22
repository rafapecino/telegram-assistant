// Modos y pausa de las sugerencias, por chat: «ponte en modo vacaciones hasta el 7 de enero» o «pausa las sugerencias».
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { isCalendarDate } from "./expense-queries.ts";
import { describeDate, madridClock } from "./madrid-time.ts";
import { loadOwnerId } from "./owner.ts";
import { type Mode, MODES, parsePreferences, savePreferences } from "./preferences.ts";

export const MODE_INTENT_FORMAT =
  'Cambiar el modo del asistente (normal, trabajo, fin de semana o vacaciones): {"intent": "mode", "mode": "normal", ' +
  '"work", "weekend" o "vacation", "until": último día "YYYY-MM-DD" o null}. Pausar o reanudar sus sugerencias: ' +
  '{"intent": "mode", "paused": true o false}';

export type ModeRequest =
  | { kind: "mode_set"; mode: Mode; until: string | null }
  | { kind: "suggestions_pause"; isPaused: boolean }
  | { kind: "invalid"; message: string };

export function parseModeRequest(raw: unknown, today: string): ModeRequest {
  const { mode, until, paused } = raw as { mode?: unknown; until?: unknown; paused?: unknown };
  if (typeof paused === "boolean") return { kind: "suggestions_pause", isPaused: paused };
  if (typeof mode !== "string" || !Object.hasOwn(MODES, mode)) {
    return { kind: "invalid", message: "Dime qué modo quieres: normal, trabajo, fin de semana o vacaciones." };
  }
  if (until != null && (!isCalendarDate(until) || until < today)) {
    return { kind: "invalid", message: "No he entendido hasta qué día quieres ese modo." };
  }
  return { kind: "mode_set", mode: mode as Mode, until: until as string ?? null };
}

export async function replyToMode(db: SupabaseClient, request: ModeRequest, now: Date): Promise<string> {
  if (request.kind === "invalid") return request.message;
  const ownerId = await loadOwnerId(db), today = madridClock(now).localDate;
  if (request.kind === "suggestions_pause") {
    await savePreferences(db, ownerId, { is_paused: request.isPaused });
    return request.isPaused
      ? "Sugerencias en pausa. Tus recordatorios, citas y reglas siguen llegando."
      : "Sugerencias reanudadas.";
  }
  await savePreferences(db, ownerId, parsePreferences({ mode: request.mode, mode_until: request.until }, today));
  const until = request.until ? ` hasta el ${describeDate(request.until)}` : "";
  const reminder = request.mode === "normal" ? "" : " Tus recordatorios, citas y reglas siguen llegando.";
  return `Modo ${MODES[request.mode].toLowerCase()} activado${until}.${reminder}`;
}
