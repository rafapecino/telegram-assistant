// Costumbres: qué día se suele hacer algo. Se deducen contando, sin modelo, solo si el tema está activado, y no se dan por
// buenas hasta que el usuario las confirma.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { type Candidate, check, type Context } from "./candidates.ts";
import { WEEKDAY_NAMES } from "./habits.ts";
import { addDaysToDate, isoWeekdayOf, madridLocalToUtc } from "./madrid-time.ts";
import { listShoppingItems } from "./shopping.ts";
import { comparable } from "./text.ts";

const HISTORY_DAYS = 70;
const MIN_TIMES = 4;
const MIN_SHARE = 0.7;
/** Tras olvidarla, cuánto se tarda en volver a proponer la misma costumbre. */
export const FORGOTTEN_DAYS = 90;
const MIN_PURCHASES = 3;
const MAX_ITEMS = 10;

export const PATTERN_KINDS = {
  shopping: { verb: "hacer la compra", table: "shopping_history", column: "bought_on", source: "tus compras tachadas" },
  weight: { verb: "apuntar tu peso", table: "weight_entries", column: "date", source: "tus registros de peso" },
} as const;
export type PatternKind = keyof typeof PATTERN_KINDS;

export interface Pattern {
  id: number;
  kind: PatternKind;
  weekday: number;
  origin: "inferred" | "declared";
  evidence: string;
  forgotten_on: string | null;
}

export async function loadPatterns({ db, ownerId }: Pick<Context, "db" | "ownerId">): Promise<Pattern[]> {
  return check(
    await db.from("learned_patterns").select("id,kind,weekday,origin,evidence,forgotten_on").eq("owner_id", ownerId)
      .order("id"),
    "tus costumbres",
  ) as Pattern[];
}

/** Una costumbre por tipo: guardarla de nuevo la corrige. */
export async function savePattern(
  db: SupabaseClient,
  ownerId: string,
  pattern: Pick<Pattern, "kind" | "weekday" | "origin" | "evidence">,
  now: Date,
): Promise<string> {
  const { error } = await db.from("learned_patterns").upsert(
    { ...pattern, owner_id: ownerId, forgotten_on: null, updated_at: now.toISOString() },
    { onConflict: "owner_id,kind" },
  );
  if (error) throw new Error(`No se pudo guardar la costumbre: ${error.message}`);
  return `Apuntado: sueles ${describePattern(pattern)}.`;
}

export const describePattern = ({ kind, weekday }: Pick<Pattern, "kind" | "weekday">) =>
  `${PATTERN_KINDS[kind].verb} el ${WEEKDAY_NAMES[weekday]}`;

/** El día de la semana en el que cae la mayoría, si se ha repetido lo bastante. */
export function usualWeekday(dates: string[]): { weekday: number; times: number; total: number } | null {
  const days = [...new Set(dates)].map((date) => isoWeekdayOf(date));
  const counts = [...Map.groupBy(days, (day) => day)].map(([weekday, same]) => ({ weekday, times: same.length }));
  const [best] = counts.sort((a, b) => b.times - a.times);
  if (!best || best.times < MIN_TIMES || best.times / days.length < MIN_SHARE) return null;
  return { ...best, total: days.length };
}

async function loadDates({ db, ownerId }: Context, kind: PatternKind, from: string): Promise<string[]> {
  const { table, column } = PATTERN_KINDS[kind];
  const query = db.from(table).select(`date:${column}`).gte(column, from).limit(1000);
  // El peso es de antes de las tablas con dueño: solo hay una cuenta con acceso al panel.
  const result = kind === "shopping" ? await query.eq("owner_id", ownerId) : await query;
  return (check(result, "tus costumbres") as unknown as { date: string }[]).map(({ date }) => date);
}

async function propose(context: Context, kind: PatternKind, forgotten: string | null): Promise<Candidate[]> {
  const { today } = context;
  if (forgotten && addDaysToDate(forgotten, FORGOTTEN_DAYS) > today) return [];
  const oldest = addDaysToDate(today, -HISTORY_DAYS), from = forgotten && forgotten > oldest ? forgotten : oldest;
  const usual = usualWeekday(await loadDates(context, kind, from));
  if (!usual) return [];
  const { weekday, times, total } = usual, evidence = `${times} de las últimas ${total} veces fue ese día.`;
  const offer = kind === "shopping" ? "¿Quieres que ese día te prepare una lista?" : "¿Quieres que te lo recuerde?";
  return [{
    key: `pattern:propose:${kind}:${weekday}:${forgotten ?? "first"}`,
    series: `pattern:${kind}`,
    topic: "patterns",
    title: `Sueles ${describePattern({ kind, weekday })}. ${offer}`,
    reason: `Lo deduzco de lo que apuntas: ${evidence} No lo doy por bueno hasta que me digas que sí.`,
    sources: [PATTERN_KINDS[kind].source],
    priority: 15,
    section: "memory",
    action: { type: "confirm_pattern", label: "Sí", kind, weekday, evidence },
  }];
}

/** Lo que se ha comprado varias veces y no está ya en la lista. */
async function usualItems({ db, ownerId, today }: Context): Promise<string[]> {
  const [history, list] = await Promise.all([
    db.from("shopping_history").select("item,item_key").eq("owner_id", ownerId)
      .gte("bought_on", addDaysToDate(today, -HISTORY_DAYS)).order("bought_on").limit(1000)
      .then((result) => check(result, "las compras hechas") as { item: string; item_key: string }[]),
    listShoppingItems(db),
  ]);
  const listed = new Set(list.map((item) => comparable(item.text)));
  return [...Map.groupBy(history, (row) => row.item_key)]
    .filter(([key, rows]) => rows.length >= MIN_PURCHASES && !listed.has(key))
    .sort(([, a], [, b]) => b.length - a.length).slice(0, MAX_ITEMS).map(([, rows]) => rows.at(-1)!.item);
}

async function remind(context: Context, pattern: Pattern): Promise<Candidate[]> {
  const { today } = context, { kind } = pattern;
  if (isoWeekdayOf(today) !== pattern.weekday) return [];
  const items = kind === "shopping" ? await usualItems(context) : [];
  // Pesado ya hoy, o sin nada que proponer para la compra, no hay de qué avisar.
  if (kind === "shopping" ? !items.length : (await loadDates(context, kind, today)).length) return [];
  const origin = pattern.origin === "declared" ? "Me lo dijiste tú" : "Lo confirmaste tú";
  return [{
    key: `pattern:${kind}:${today}`,
    series: `pattern:${kind}`,
    topic: "patterns",
    title: kind === "shopping"
      ? `Hoy sueles hacer la compra. ¿Añado ${items.join(", ")}?`
      : "Hoy sueles apuntar tu peso",
    reason: `${origin}: sueles ${describePattern(pattern)}. Puedes cambiarlo u olvidarlo en Memoria.`,
    sources: [PATTERN_KINDS[kind].source, "tus costumbres"],
    priority: 15,
    section: kind === "shopping" ? "shopping_items" : "weight",
    action: kind === "shopping" ? { type: "add_shopping", label: "Añadir", items } : null,
    validUntil: madridLocalToUtc(`${addDaysToDate(today, 1)}T00:00`),
  }];
}

export async function patternNotices(context: Context): Promise<Candidate[]> {
  const saved = await loadPatterns(context);
  const notices = await Promise.all((Object.keys(PATTERN_KINDS) as PatternKind[]).map((kind) => {
    const pattern = saved.find((row) => row.kind === kind);
    return pattern && !pattern.forgotten_on
      ? remind(context, pattern)
      : propose(context, kind, pattern?.forgotten_on ?? null);
  }));
  return notices.flat();
}
