// Motor de sugerencias. Cada vuelta recalcula los candidatos con los datos del momento, así que lo que ha dejado de ser
// verdad (una cita cancelada, un producto ya comprado) caduca antes de enviarse. Pasos: calcular, comprobar que el tema
// está activado, no repetir, ordenar por prioridad, respetar el silencio y el cupo, enviar y apuntarlo.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { type Candidate, type Context, type Generator, URGENT_PRIORITY } from "./candidates.ts";
import { claimDelivery, deliverOnce } from "./deliveries.ts";
import { buildContext } from "./home.ts";
import { madridLocalToUtc } from "./madrid-time.ts";
import { loadOwnerId } from "./owner.ts";
import { dailyLimit, isQuietTime, isTopicAllowed, loadPreferences, type Preferences, TOPICS } from "./preferences.ts";
import { closeTelegramCopies, type Suggestion, SUGGESTION_COLUMNS, suggestionButtons, toRow } from "./suggestions.ts";
import { sendTelegramMessage } from "./telegram.ts";

export const ENGINE_EVERY_MINUTES = 10;
const MS_PER_RUN = ENGINE_EVERY_MINUTES * 60_000;

/** `name` identifica de quién es cada sugerencia: si un generador falla, las suyas ni se envían ni se retiran. */
export interface NamedGenerator {
  name: string;
  /** "explicit": lo que el usuario ha pedido y ningún modo calla. */
  topic: keyof typeof TOPICS | "explicit";
  /** Prefijo de las claves que produce. */
  prefix: string;
  generate: Generator;
}

function isEnabled(preferences: Preferences, topic: string, today: string): boolean {
  return topic === "explicit" || isTopicAllowed(preferences, topic, today);
}

interface Generated {
  candidates: Map<string, Candidate>;
  failed: string[];
}

async function generate(context: Context, generators: NamedGenerator[]): Promise<Generated> {
  const results = await Promise.allSettled(generators.map((generator) => generator.generate(context)));
  const candidates = new Map<string, Candidate>(), failed: string[] = [];
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error(`Sugerencias (${generators[index].name}):`, result.reason);
      failed.push(generators[index].prefix);
    } else for (const candidate of result.value) candidates.set(candidate.key, candidate);
  });
  return { candidates, failed };
}

async function saveCandidates({ db, ownerId, now }: Context, candidates: Candidate[]): Promise<void> {
  if (!candidates.length) return;
  const { error } = await db.from("suggestions").upsert(candidates.map((candidate) => toRow(ownerId, candidate, now)), {
    onConflict: "owner_id,key",
    ignoreDuplicates: true,
  });
  if (error) throw new Error(`No se pudieron guardar las sugerencias: ${error.message}`);
}

async function loadOpen({ db, ownerId }: Context): Promise<Suggestion[]> {
  const { data, error } = await db.from("suggestions").select(SUGGESTION_COLUMNS).eq("owner_id", ownerId)
    .neq("topic", "home").in("status", ["pending", "sent", "snoozed"]).order("priority", { ascending: false })
    .order("id");
  if (error) throw new Error(`No se pudieron leer las sugerencias: ${error.message}`);
  return (data ?? []) as Suggestion[];
}

/** Lo que ya no sale de su generador, o ha pasado de fecha, se retira también de Telegram. */
async function retire({ db, ownerId, now }: Context, suggestion: Suggestion): Promise<void> {
  const { data, error } = await db.from("suggestions").update({ status: "expired", resolved_at: now.toISOString() })
    .eq("id", suggestion.id).eq("owner_id", ownerId).in("status", ["pending", "sent", "snoozed"]).select("id");
  if (error) throw new Error(`No se pudo retirar una sugerencia: ${error.message}`);
  if (data?.length && suggestion.sent_at) {
    await closeTelegramCopies(db, ownerId, suggestion.id, `${suggestion.title}\n\nYa no hace falta.`);
  }
}

async function countSentToday({ db, ownerId, today }: Context): Promise<number> {
  const { count, error } = await db.from("deliveries").select("id", { count: "exact", head: true })
    .eq("owner_id", ownerId).eq("kind", "suggestion").neq("status", "failed")
    .gte("created_at", madridLocalToUtc(`${today}T00:00`).toISOString());
  if (error) throw new Error(`No se pudo contar lo enviado hoy: ${error.message}`);
  return count ?? 0;
}

async function send(context: Context, suggestion: Suggestion, preferences: Preferences): Promise<boolean> {
  const { db, ownerId, now } = context;
  // Tras «Más tarde» es otro envío de la misma sugerencia: lleva otra clave.
  const key = `suggestion:${suggestion.id}:${suggestion.snoozed_until ?? "first"}`;
  const kind = suggestion.is_explicit ? "explicit_suggestion" : "suggestion";
  const result = await deliverOnce(
    db,
    { ownerId, key, kind, channel: preferences.channel },
    now,
    () =>
      preferences.channel === "panel"
        ? Promise.resolve(null)
        : sendTelegramMessage(`💡 ${suggestion.title}`, suggestionButtons(suggestion)),
  );
  if (result !== "sent" && result !== "uncertain") return false;
  const { error } = await db.from("suggestions").update({ status: "sent", sent_at: now.toISOString() })
    .eq("id", suggestion.id).eq("owner_id", ownerId).in("status", ["pending", "snoozed"]);
  if (error) throw new Error(`No se pudo apuntar el envío: ${error.message}`);
  return result === "sent";
}

function isDue(suggestion: Suggestion, now: Date): boolean {
  if (suggestion.status === "snoozed") return Date.parse(suggestion.snoozed_until!) <= now.getTime();
  return suggestion.status === "pending";
}

const isExpired = (suggestion: Suggestion, now: Date) =>
  suggestion.valid_until !== null && Date.parse(suggestion.valid_until) <= now.getTime();

/** Retira lo obsoleto y devuelve lo que se puede enviar, con el texto recién calculado. */
async function revalidate(context: Context, generators: NamedGenerator[], generated: Generated): Promise<Suggestion[]> {
  const valid: Suggestion[] = [];
  for (const saved of await loadOpen(context)) {
    const owner = generators.find((generator) => saved.key.startsWith(generator.prefix));
    if (generated.failed.some((prefix) => saved.key.startsWith(prefix))) continue;
    const fresh = generated.candidates.get(saved.key);
    // Sin generador activo (tema apagado) no se retira: puede volver a activarse. Tampoco se envía.
    if (isExpired(saved, context.now) || owner && !fresh) await retire(context, saved);
    else if (fresh) valid.push({ ...saved, ...freshText(fresh) });
  }
  return valid;
}

const freshText = ({ title, reason, sources, priority }: Candidate) => ({ title, reason, sources, priority });

/** `generators` son los conocidos; aquí se decide cuáles están activados. Devuelve cuántas se han enviado. */
export async function runSuggestions(db: SupabaseClient, now: Date, generators: NamedGenerator[]): Promise<number> {
  const context = buildContext(db, await loadOwnerId(db), now);
  // Dos ejecuciones de la misma vuelta podrían pasarse del cupo diario entre las dos: solo trabaja una.
  const round = Math.floor(now.getTime() / MS_PER_RUN);
  if (!await claimDelivery(db, { ownerId: context.ownerId, key: `engine:${round}`, kind: "engine" }, now)) return 0;
  const preferences = await loadPreferences(db, context.ownerId);
  const enabled = generators.filter((generator) => isEnabled(preferences, generator.topic, context.today));
  const generated = await generate(context, enabled);
  for (const [key, { series, topic }] of generated.candidates) {
    if (topic !== "explicit" && preferences.muted_series.includes(series)) generated.candidates.delete(key);
  }
  await saveCandidates(context, [...generated.candidates.values()]);
  const ready = (await revalidate(context, enabled, generated)).filter((suggestion) => isDue(suggestion, now))
    .sort((a, b) => b.priority - a.priority);
  return await sendReady(context, preferences, ready);
}

async function sendReady(context: Context, preferences: Preferences, ready: Suggestion[]): Promise<number> {
  const isQuiet = isQuietTime(preferences, context.now);
  let room = dailyLimit(preferences, context.today) - await countSentToday(context), sentCount = 0;
  for (const suggestion of ready) {
    if (isQuiet && suggestion.priority < URGENT_PRIORITY) continue;
    if (!suggestion.is_explicit && room <= 0) continue;
    if (!await send(context, suggestion, preferences)) continue;
    sentCount++;
    if (!suggestion.is_explicit) room--;
  }
  return sentCount;
}
