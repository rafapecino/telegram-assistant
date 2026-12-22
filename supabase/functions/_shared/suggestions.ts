// Estado de cada sugerencia y lo que se puede hacer con ella desde Telegram o desde el panel.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import type { Candidate, CandidateAction } from "./candidates.ts";
import { euros } from "./expenses.ts";
import { answerHabitQuestion, closeHabitQuestion, describeAnswer, isQuestionOpen, listHabits } from "./habits.ts";
import { describeDate, madridClock } from "./madrid-time.ts";
import { savePattern } from "./patterns.ts";
import { loadPreferences, nextAudibleTime } from "./preferences.ts";
import { addShoppingItems } from "./shopping.ts";
import { type BotReply, editTelegramMessage, type TelegramButton } from "./telegram.ts";

const SNOOZE_HOURS = 3;
export const SUGGESTION_COLUMNS =
  "id,key,series,topic,title,reason,sources,priority,section,action,is_explicit,status,valid_until,snoozed_until,sent_at,resolved_at";

export type SuggestionStatus = "pending" | "sent" | "snoozed" | "done" | "dismissed" | "expired";
export interface Suggestion {
  id: number;
  key: string;
  series: string;
  topic: string;
  title: string;
  reason: string;
  sources: string[];
  priority: number;
  section: string | null;
  action: CandidateAction | null;
  is_explicit: boolean;
  status: SuggestionStatus;
  valid_until: string | null;
  snoozed_until: string | null;
  sent_at: string | null;
  resolved_at: string | null;
}

/** no: «Hoy no» de un hábito. mute: no volver a sugerir nada de esa familia. */
export const RESOLUTIONS = ["done", "no", "later", "dismiss", "mute"] as const;
export type Resolution = typeof RESOLUTIONS[number];

export function toRow(ownerId: string, candidate: Candidate, now: Date) {
  return {
    owner_id: ownerId,
    key: candidate.key,
    series: candidate.series,
    topic: candidate.topic,
    title: candidate.title.slice(0, 300),
    reason: candidate.reason.slice(0, 500),
    sources: candidate.sources,
    priority: candidate.priority,
    section: candidate.section,
    action: candidate.action ?? null,
    is_explicit: candidate.topic === "explicit",
    valid_until: candidate.validUntil?.toISOString() ?? null,
    created_at: now.toISOString(),
  };
}

export async function findSuggestion(
  db: SupabaseClient,
  ownerId: string,
  by: { id: number } | { key: string },
): Promise<Suggestion | null> {
  const [column, value] = Object.entries(by)[0];
  const { data, error } = await db.from("suggestions").select(SUGGESTION_COLUMNS)
    .eq("owner_id", ownerId).eq(column, value).maybeSingle();
  if (error) throw new Error(`No se pudo leer la sugerencia: ${error.message}`);
  return data as Suggestion | null;
}

/** Hace lo que la sugerencia propone. Devuelve cómo contarlo. */
async function runAction(
  db: SupabaseClient,
  ownerId: string,
  action: CandidateAction | null,
  isNegative: boolean,
  now: Date,
): Promise<string | null> {
  if (action?.type === "complete_task") {
    const { error } = await db.from("tasks").update({ completed_at: now.toISOString() }).eq("id", action.id);
    if (error) throw new Error(`No se pudo completar la tarea: ${error.message}`);
    return "Tarea completada.";
  }
  if (action?.type === "create_task") {
    const { error } = await db.from("tasks").insert({ text: action.text, scheduled_on: action.scheduled_on });
    if (error) throw new Error(`No se pudo crear la tarea: ${error.message}`);
    return `Tarea creada: «${action.text}».`;
  }
  if (action?.type === "plan_expense") {
    const { text, amount, planned_on } = action;
    const { error } = await db.from("planned_movements")
      .insert({ owner_id: ownerId, direction: "out", description: text, amount, planned_on });
    if (error) throw new Error(`No se pudo guardar la previsión: ${error.message}`);
    return `Previsto: ${euros.format(amount)} para «${text}», el ${describeDate(planned_on)}.`;
  }
  if (action?.type === "add_shopping") {
    await addShoppingItems(db, action.items);
    return `Añadido a la compra: ${action.items.join(", ")}.`;
  }
  if (action?.type === "confirm_pattern") {
    const { kind, weekday, evidence } = action;
    return await savePattern(db, ownerId, { kind, weekday, origin: "inferred", evidence }, now);
  }
  if (action?.type === "answer_habit") return await answerHabit(db, action, !isNegative, now);
  return null;
}

async function answerHabit(
  db: SupabaseClient,
  action: { id: number; date: string },
  done: boolean,
  now: Date,
): Promise<string> {
  const today = madridClock(now).localDate;
  const habit = (await listHabits(db)).find((candidate) => candidate.id === action.id);
  if (!habit) return "Ya no sigues este hábito.";
  if (!isQuestionOpen(action.date, today)) return "Esta pregunta ha caducado. Puedes apuntarlo en Hábitos.";
  const answer = await answerHabitQuestion(db, habit, action.date, done);
  const text = describeAnswer(habit, answer.done, answer.streak, action.date, today);
  await closeHabitQuestion(db, habit, action.date, text);
  return text;
}

async function changesFor(
  db: SupabaseClient,
  ownerId: string,
  resolution: Resolution,
  now: Date,
): Promise<Record<string, unknown>> {
  if (resolution !== "later") {
    const status = resolution === "dismiss" || resolution === "mute" ? "dismissed" : "done";
    return { status, resolved_at: now.toISOString(), snoozed_until: null };
  }
  const later = new Date(now.getTime() + SNOOZE_HOURS * 3_600_000);
  const until = nextAudibleTime(await loadPreferences(db, ownerId), later);
  return { status: "snoozed", snoozed_until: until.toISOString() };
}

async function muteSeries(db: SupabaseClient, ownerId: string, series: string): Promise<void> {
  const { muted_series } = await loadPreferences(db, ownerId);
  const { error } = await db.from("assistant_preferences").upsert(
    { owner_id: ownerId, muted_series: [...new Set([...muted_series, series])] },
    { onConflict: "owner_id" },
  );
  if (error) throw new Error(`No se pudo silenciar la sugerencia: ${error.message}`);
}

const CONFIRMATIONS: Record<Resolution, string> = {
  done: "Hecho.",
  no: "Apuntado.",
  later: "Vale, te lo recuerdo más tarde.",
  dismiss: "Descartado.",
  mute: "Vale, no volveré a sugerirte esto. Puedes cambiarlo en Automatizaciones.",
};

/**
 * Aplica la decisión una sola vez: el cambio de estado va por delante y solo lo consigue quien la encuentra abierta, así
 * una doble pulsación no crea dos tareas. Si la acción falla, vuelve a quedar abierta para poder repetirla.
 */
export async function resolveSuggestion(
  db: SupabaseClient,
  ownerId: string,
  suggestion: Suggestion,
  resolution: Resolution,
  now: Date,
): Promise<string> {
  const { data, error } = await db.from("suggestions").update(await changesFor(db, ownerId, resolution, now))
    .eq("owner_id", ownerId).eq("id", suggestion.id).in("status", ["pending", "sent", "snoozed"]).select("id");
  if (error) throw new Error(`No se pudo guardar la respuesta: ${error.message}`);
  if (!data?.length) return "Esto ya estaba resuelto.";
  let text = CONFIRMATIONS[resolution];
  try {
    if (resolution === "mute") await muteSeries(db, ownerId, suggestion.series);
    if (resolution === "done" || resolution === "no") {
      text = await runAction(db, ownerId, suggestion.action, resolution === "no", now) ?? text;
    }
  } catch (actionError) {
    const { status, snoozed_until } = suggestion;
    await db.from("suggestions").update({ status, snoozed_until, resolved_at: null }).eq("id", suggestion.id);
    throw actionError;
  }
  await closeTelegramCopies(db, ownerId, suggestion.id, `${suggestion.title}\n\n${text}`);
  return text;
}

/** Retira ya lo abierto de una familia: lo que la sostenía ha dejado de valer. */
export async function expireSeries(db: SupabaseClient, ownerId: string, series: string, now: Date): Promise<void> {
  const { data, error } = await db.from("suggestions").update({ status: "expired", resolved_at: now.toISOString() })
    .eq("owner_id", ownerId).eq("series", series).in("status", ["pending", "sent", "snoozed"]).select("id,title");
  if (error) throw new Error(`No se pudieron retirar las sugerencias: ${error.message}`);
  for (const { id, title } of data) await closeTelegramCopies(db, ownerId, id, `${title}\n\nYa no hace falta.`);
}

/** Las copias que se mandaron por Telegram pierden los botones. Que falle no impide lo demás. */
export async function closeTelegramCopies(
  db: SupabaseClient,
  ownerId: string,
  suggestionId: number,
  text: string,
): Promise<void> {
  const { data, error } = await db.from("deliveries").select("provider_message_id").eq("owner_id", ownerId)
    .like("key", `suggestion:${suggestionId}:%`).not("provider_message_id", "is", null);
  if (error) throw new Error(`No se pudieron buscar los avisos enviados: ${error.message}`);
  for (const { provider_message_id } of data ?? []) {
    await editTelegramMessage(provider_message_id, text)
      .catch((editError) => console.error("No se pudo actualizar el aviso en Telegram:", (editError as Error).name));
  }
}

export function suggestionButtons(suggestion: Pick<Suggestion, "id" | "action" | "is_explicit">): TelegramButton[][] {
  const button = (text: string, name: string) => ({ text, callback_data: `sug:${name}:${suggestion.id}` });
  return [
    [button(suggestion.action?.label ?? "Hecho", "done"), button("Más tarde", "later")],
    [
      button("¿Por qué me avisas?", "why"),
      suggestion.is_explicit ? button("Descartar", "dismiss") : button("No volver a sugerir", "mute"),
    ],
  ];
}

export function parseSuggestionButton(data: string): { name: Resolution | "why"; id: number } | null {
  const match = data.match(/^sug:(done|later|dismiss|mute|why):(\d{1,15})$/);
  return match ? { name: match[1] as Resolution | "why", id: Number(match[2]) } : null;
}

export function explain(suggestion: Pick<Suggestion, "reason" | "sources">): string {
  const sources = suggestion.sources.length ? `\nFuentes: ${suggestion.sources.join(", ")}.` : "";
  return `${suggestion.reason}${sources}`;
}

/** Lo que hace un botón de una sugerencia: cómo queda el mensaje y el aviso breve. */
export async function applySuggestionButton(
  db: SupabaseClient,
  ownerId: string,
  button: { name: Resolution | "why"; id: number },
  now: Date,
): Promise<{ message: BotReply; toast: string }> {
  const suggestion = await findSuggestion(db, ownerId, { id: button.id });
  if (!suggestion) return { message: { text: "Esta sugerencia ya no existe." }, toast: "Ya no existe" };
  if (button.name === "why") {
    const isOpen = ["pending", "sent", "snoozed"].includes(suggestion.status);
    const text = `💡 ${suggestion.title}\n\n${explain(suggestion)}`;
    return {
      message: { text, buttons: isOpen ? suggestionButtons(suggestion) : undefined },
      toast: "Te lo explico en el mensaje",
    };
  }
  const text = await resolveSuggestion(db, ownerId, suggestion, button.name, now);
  return { message: { text: `${suggestion.title}\n\n${text}` }, toast: CONFIRMATIONS[button.name].slice(0, 60) };
}
