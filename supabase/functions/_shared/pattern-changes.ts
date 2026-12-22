// Consultar, corregir y olvidar costumbres, desde el panel y desde el chat, y activar o parar el aprendizaje.
import type { Context } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { type Input, readChoice, readInteger } from "./fields.ts";
import {
  describePattern,
  FORGOTTEN_DAYS,
  loadPatterns,
  PATTERN_KINDS,
  type PatternKind,
  savePattern,
} from "./patterns.ts";
import { loadPreferences, savePreferences } from "./preferences.ts";
import { expireSeries } from "./suggestions.ts";

const readKind = (value: unknown) =>
  readChoice(value, Object.keys(PATTERN_KINDS) as PatternKind[], "de qué costumbre hablas");

export async function loadLearning(context: Context) {
  const [{ topics }, patterns] = await Promise.all([
    loadPreferences(context.db, context.ownerId),
    loadPatterns(context),
  ]);
  return {
    isLearning: topics.includes("patterns"),
    kinds: Object.entries(PATTERN_KINDS).map(([id, { verb }]) => ({ id, label: verb })),
    patterns: patterns.filter((pattern) => !pattern.forgotten_on),
  };
}

/** Olvidar borra lo deducido, retira ya lo que se había sugerido por ello y no lo vuelve a proponer en un tiempo. */
async function forget({ db, ownerId, now, today }: Context, kind: PatternKind): Promise<string> {
  const { error } = await db.from("learned_patterns").update({
    evidence: "",
    forgotten_on: today,
    updated_at: now.toISOString(),
  }).eq("owner_id", ownerId).eq("kind", kind);
  if (error) throw new Error(`No se pudo olvidar la costumbre: ${error.message}`);
  await expireSeries(db, ownerId, `pattern:${kind}`, now);
  return `Olvidado. No volveré a deducirlo en ${FORGOTTEN_DAYS} días.`;
}

/** Corregida por el usuario pasa a ser algo que ha dicho él. */
async function declare({ db, ownerId, now }: Context, input: Input): Promise<string> {
  const kind = readKind(input.kind), weekday = readInteger(input.weekday, "el día", 1, 7);
  await expireSeries(db, ownerId, `pattern:${kind}`, now);
  return await savePattern(db, ownerId, { kind, weekday, origin: "declared", evidence: "" }, now);
}

/** Parar el aprendizaje retira lo pendiente, pero conserva lo que se confirmó. */
async function setLearning({ db, ownerId, now }: Context, isEnabled: boolean): Promise<string> {
  const { topics } = await loadPreferences(db, ownerId), others = topics.filter((topic) => topic !== "patterns");
  await savePreferences(db, ownerId, { topics: isEnabled ? [...others, "patterns"] : others });
  if (isEnabled) return "Empiezo a fijarme en tus costumbres. Te preguntaré antes de dar nada por bueno.";
  for (const kind of Object.keys(PATTERN_KINDS)) await expireSeries(db, ownerId, `pattern:${kind}`, now);
  return "Ya no deduzco costumbres nuevas.";
}

export async function changePattern(context: Context, input: Input): Promise<string> {
  if (input.action === "learning") return await setLearning(context, input.isEnabled === true);
  if (input.action === "set") return await declare(context, input);
  if (input.action === "forget") return await forget(context, readKind(input.kind));
  throw new UserFacingError("No sé qué hacer con esa costumbre.");
}

export const PATTERN_INTENT_FORMAT =
  'Costumbres del usuario: verlas («¿qué costumbres mías sabes?»): {"intent": "pattern", "action": "list"}. Decir o ' +
  'corregir una («hago la compra los sábados»): {"intent": "pattern", "action": "set", "kind": "shopping" (la compra) o ' +
  '"weight" (pesarse), "weekday": 1 (lunes) a 7 (domingo)}. Olvidarla: {"intent": "pattern", "action": "forget", ' +
  '"kind": …}. Dejar de aprender o volver a hacerlo: {"intent": "pattern", "action": "learning", "isEnabled": false}';

export type PatternRequest = { kind: "pattern"; raw: Input };

export async function replyToPattern(context: Context, { raw }: PatternRequest): Promise<string> {
  if (raw.action !== "list") return await changePattern(context, raw);
  const { patterns, isLearning } = await loadLearning(context);
  const lines = patterns.map((pattern) =>
    `• Sueles ${describePattern(pattern)} (${
      pattern.origin === "declared" ? "me lo dijiste" : "lo deduje y lo confirmaste"
    }).`
  );
  const state = isLearning ? "Sigo aprendiendo: te preguntaré antes de guardar otra." : "El aprendizaje está parado.";
  return [lines.length ? "Tus costumbres:" : "No tengo guardada ninguna costumbre tuya.", ...lines, state].join("\n");
}
