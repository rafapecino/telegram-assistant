// Automatizaciones: una frase se traduce a uno de estos disparadores cerrados. Lo que no encaja no se puede guardar, así que
// una regla nunca ejecuta código, ni mueve dinero, ni escribe a nadie más. Cuándo se cumplen está en rule-evaluation.ts.
import { check, type Context } from "./candidates.ts";
import { type BusStop, listBusStops } from "./emt.ts";
import { UserFacingError } from "./errors.ts";
import { euros, EXPENSE_CATEGORIES } from "./expenses.ts";
import { type Input, readAmount, readChoice, readId, readInteger, readOptionalText, readText } from "./fields.ts";
import { type Habit, listHabits } from "./habits.ts";
import { deleteOwned, findOwned, insertOwned, listOwned, type OwnedTable, updateOwned } from "./owned.ts";
import { listWatches, type PriceWatch } from "./prices.ts";
import { matchByName } from "./text.ts";
import { RAIN_THRESHOLD } from "./weather.ts";

export const RULE_TRIGGERS = ["spending", "rain", "income", "habit_missed", "transit", "price", "balance_low"] as const;
/** A cuántos días vista se prevé el saldo. Un mes cubre el siguiente cobro de la nómina si está apuntado. */
export const BALANCE_FORECAST_DAYS = 30;
export const RULE_ACTIONS = ["notify", "task", "summary"] as const;
const MAX_RULES = 30;
const RECENT_RUNS = 100;

/** `label` es el nombre del hábito, la parada o el producto al guardar la regla. */
export type RuleConfig =
  | { trigger: "spending"; category: string | null; amount: number }
  | { trigger: "rain"; at: string }
  | { trigger: "income"; payer: string }
  | { trigger: "habit_missed"; habit_id: number; label: string; times: number }
  | { trigger: "transit"; stop_id: number; label: string; line: string | null; weekdays: number[]; at: string }
  | { trigger: "price"; watch_id: number; label: string }
  | { trigger: "balance_low"; amount: number };

export interface RuleDraft {
  config: RuleConfig;
  action: typeof RULE_ACTIONS[number];
  message: string | null;
}
export interface Rule extends RuleDraft {
  id: number;
  status: "active" | "paused";
  revision: number;
  activated_at: string;
  last_checked_at: string | null;
  last_outcome: "fired" | "waiting" | "no_data" | null;
  last_reason: string | null;
}
export const RULES: OwnedTable<Rule> = {
  table: "rules",
  columns: "id,config,action,message,status,revision,activated_at,last_checked_at,last_outcome,last_reason",
  what: "la automatización",
};
export interface RuleRun {
  id: number;
  rule_id: number;
  revision: number;
  occurrence: string;
  title: string;
  reason: string;
  fired_at: string;
  valid_until: string;
}
export const RUNS: OwnedTable<RuleRun> = {
  table: "rule_runs",
  columns: "id,rule_id,revision,occurrence,title,reason,fired_at,valid_until",
  what: "el historial de la automatización",
};

const isTime = (value: unknown): value is string =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

function readTime(value: unknown, question: string): string {
  if (!isTime(value)) throw new UserFacingError(question);
  return value;
}

/** Del formulario llega el identificador; del chat, el nombre. Sin ninguno que encaje se pregunta solo por eso. */
function pick<T extends { id: number; name: string }>(items: T[], id: unknown, name: unknown, question: string): T {
  const found = id != null && id !== ""
    ? items.find((item) => item.id === readId(id))
    : typeof name === "string" && name.trim()
    ? matchByName(items, name)
    : null;
  if (!found) throw new UserFacingError(question);
  return found;
}

async function readHabit({ db }: Context, input: Input): Promise<RuleConfig> {
  const habit = pick<Habit>(await listHabits(db), input.habit_id, input.habit, "¿Qué hábito de los que sigues?");
  const times = readInteger(input.times ?? 3, "los días", 1, 14);
  return { trigger: "habit_missed", habit_id: habit.id, label: habit.name, times };
}

function readWeekdays(value: unknown): number[] {
  const days = Array.isArray(value) ? [...new Set(value.map(Number))].sort() : [];
  if (!days.length || days.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
    throw new UserFacingError("¿Qué días de la semana?");
  }
  return days;
}

async function readTransit({ db }: Context, input: Input): Promise<RuleConfig> {
  const weekdays = readWeekdays(input.weekdays), stops = await listBusStops(db);
  const stop = pick<BusStop>(
    stops,
    input.stop_id,
    input.stop,
    stops.length
      ? `¿Desde qué parada? Tienes guardadas: ${stops.map(({ name }) => name).join(", ")}.`
      : "Me falta la parada. Guárdala en Transporte, o dime «la parada del trabajo es la 1234», y vuelve a pedírmelo.",
  );
  const at = readTime(input.at, "¿A qué hora lo miro? Por ejemplo, 17:45.");
  const line = readOptionalText(input.line, "la línea", 6)?.toUpperCase() ?? null;
  return { trigger: "transit", stop_id: stop.id, label: stop.name, line, weekdays, at };
}

const watchNames = (watches: PriceWatch[]) => watches.map((watch) => ({ id: watch.id, name: watch.query }));

async function readPrice({ db }: Context, input: Input): Promise<RuleConfig> {
  const watches = watchNames(await listWatches(db)), names = watches.map(({ name }) => name).join(", ");
  const watch = pick(
    watches,
    input.watch_id,
    input.product,
    names
      ? `¿Qué producto de los que vigilas? Tienes: ${names}.`
      : "Primero tengo que vigilar su precio: añádelo en Precios y vuelve a pedírmelo.",
  );
  return { trigger: "price", watch_id: watch.id, label: watch.name };
}

async function readConfig(context: Context, input: Input): Promise<RuleConfig> {
  const trigger = readChoice(input.trigger, RULE_TRIGGERS, "cuándo tiene que avisarte");
  if (trigger === "habit_missed") return await readHabit(context, input);
  if (trigger === "transit") return await readTransit(context, input);
  if (trigger === "price") return await readPrice(context, input);
  if (trigger === "rain") return { trigger, at: readTime(input.at ?? "20:00", "¿A qué hora miro la previsión?") };
  if (trigger === "income") {
    const question = "¿Quién te ingresa la nómina? Dímelo como sale en el banco: así no la confundo con otro ingreso.";
    if (typeof input.payer !== "string" || !input.payer.trim()) throw new UserFacingError(question);
    return { trigger, payer: readText(input.payer, "quién paga", 100) };
  }
  if (trigger === "balance_low") {
    if (input.amount == null || input.amount === "") {
      throw new UserFacingError("¿Por debajo de cuántos euros quieres que te avise?");
    }
    return { trigger, amount: readAmount(input.amount) };
  }
  if (input.amount == null || input.amount === "") throw new UserFacingError("¿A partir de cuántos euros al mes?");
  const category = input.category ? readChoice(input.category, EXPENSE_CATEGORIES, "una categoría") : null;
  return { trigger, category, amount: readAmount(input.amount) };
}

/** Lo que llega del formulario o del modelo, validado. Si falta algo, el error es la pregunta. */
export async function readRule(context: Context, input: Input): Promise<RuleDraft> {
  const config = await readConfig(context, input);
  const action = readChoice(input.action_type ?? "notify", RULE_ACTIONS, "qué hago cuando se cumpla");
  const message = readOptionalText(input.message, "el texto", 200);
  if (action === "task" && !message) throw new UserFacingError("¿Qué tarea te propongo cuando se cumpla?");
  return { config, action, message };
}

const DAY_NAMES = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

function describeCondition(config: RuleConfig): string {
  switch (config.trigger) {
    case "spending":
      return `Cuando lo gastado en el mes${config.category ? ` en ${config.category}` : ""} pase de ${
        euros.format(config.amount)
      }, una vez al mes como mucho`;
    case "rain":
      return `Cada día a las ${config.at}, si la previsión da al menos un ${RAIN_THRESHOLD} % de probabilidad de lluvia ` +
        "para el día siguiente";
    case "income":
      return `Cuando el banco contabilice un ingreso de «${config.payer}»`;
    case "habit_missed":
      return `Cuando las últimas ${config.times} veces que tocaba «${config.label}» hayas contestado que no`;
    case "transit":
      return `Los ${
        config.weekdays.map((day) => DAY_NAMES[day]).join(", ")
      } a las ${config.at}, con los próximos buses ` +
        `${config.line ? `de la línea ${config.line} ` : ""}en «${config.label}»`;
    case "price":
      return `Cuando baje el precio de «${config.label}» y tengas dinero disponible para comprarlo`;
    case "balance_low":
      return `Cuando el saldo previsto de tu cuenta a ${BALANCE_FORECAST_DAYS} días baje de ${
        euros.format(config.amount)
      }, una vez al mes como mucho`;
  }
}

/** Lo que se ha entendido, para leerlo antes de activarla. */
export function describeRule({ config, action, message }: RuleDraft): string {
  const text = message ? `: «${message}»` : "";
  const result = action === "notify"
    ? `te aviso${text}`
    : action === "task"
    ? `te propongo una tarea${text}`
    : `lo cuento en el resumen de la mañana${text}`;
  const limits = config.trigger === "income" ? " No muevo dinero." : "";
  return `${describeCondition(config)}, ${result}.${limits}`;
}

export async function createRule({ db, ownerId, now }: Context, draft: RuleDraft, operation_id?: string) {
  if ((await listOwned(db, ownerId, RULES)).length >= MAX_RULES) {
    throw new UserFacingError(`Tienes ${MAX_RULES} automatizaciones, que es el máximo. Borra alguna antes.`);
  }
  return await insertOwned(db, ownerId, RULES, { ...draft, operation_id, activated_at: now.toISOString() });
}

export async function changeRule(context: Context, input: Input): Promise<void> {
  const { db, ownerId, now } = context, rule = await findOwned(db, ownerId, RULES, readId(input.id));
  const restart = { activated_at: now.toISOString(), last_checked_at: null, last_outcome: null, last_reason: null };
  if (input.action === "delete") return await deleteOwned(db, ownerId, RULES, rule.id);
  if (input.action === "pause") await updateOwned(db, ownerId, RULES, rule.id, { status: "paused" });
  else if (input.action === "resume") {
    await updateOwned(db, ownerId, RULES, rule.id, { ...restart, status: "active" });
  } else if (input.action === "edit") {
    const draft = await readRule(context, input);
    await updateOwned(db, ownerId, RULES, rule.id, { ...draft, ...restart, revision: rule.revision + 1 });
  } else throw new UserFacingError("No sé qué hacer con esa automatización.");
}

/** Los avisos de cada regla, del más reciente al más antiguo. */
export async function loadRuns({ db, ownerId }: Context): Promise<RuleRun[]> {
  return check(
    await db.from(RUNS.table).select(RUNS.columns).eq("owner_id", ownerId).order("fired_at", { ascending: false })
      .order("id", { ascending: false }).limit(RECENT_RUNS),
    RUNS.what,
  ) as unknown as RuleRun[];
}

/** Lo que se puede elegir en el formulario. */
export async function loadRuleOptions({ db }: Context) {
  const [habits, stops, watches] = await Promise.all([listHabits(db), listBusStops(db), listWatches(db)]);
  const named = (items: { id: number; name: string }[]) => items.map(({ id, name }) => ({ id, name }));
  return {
    categories: EXPENSE_CATEGORIES,
    habits: named(habits),
    stops: named(stops),
    watches: watchNames(watches),
  };
}

export const RULE_INTENT_FORMAT =
  "Automatización que se cumple cuando pasa algo, no a una fecha («si gasto más de 100 € en restaurantes al mes, " +
  "avísame», «si mañana llueve, recuérdame el paraguas», «cuando cobre, recuérdame apartar 300 €», «si falto tres días al " +
  "gimnasio, avísame», «los jueves a las 17:45, revisa el transporte desde el trabajo», «avísame si baja la PS5 y tengo " +
  'presupuesto», «avísame si mi saldo previsto baja de 300 €»): {"intent": "rule", "action": "create", "action_type": "notify", "task" si pide que le propongas una ' +
  'tarea, o "summary" si lo quiere en el resumen de la mañana, "message": qué recordarle o null, y según el caso ' +
  '"trigger": "spending" con "category" (una categoría de gasto; null si es el total) y "amount"; "rain" con ' +
  '"at": "HH:mm" o null; "income" con "payer": quién le paga, o null si no lo dice; "habit_missed" con "habit" y "times"; ' +
  '"transit" con "stop", "line", "weekdays" (lunes 1… domingo 7) y "at"; "price" con "product"; "balance_low" con "amount"}. Lo que no diga va en ' +
  'null: no lo inventes. Ver las que tiene: {"intent": "rule", "action": "list"}';

export type RuleRequest = { kind: "rule_create"; raw: Input } | { kind: "rule_list" };

export function parseRuleRequest(raw: Input): RuleRequest {
  return raw.action === "list" ? { kind: "rule_list" } : { kind: "rule_create", raw };
}

export async function replyToRuleList({ db, ownerId }: Context): Promise<string> {
  const rules = await listOwned(db, ownerId, RULES);
  if (!rules.length) {
    return "No tienes automatizaciones. Dime, por ejemplo, «si mañana llueve, recuérdame el paraguas».";
  }
  return [
    "Tus automatizaciones:",
    ...rules.map((rule) => `${rule.status === "active" ? "•" : "⏸️"} ${describeRule(rule)}`),
    "Se cambian, pausan y borran en el panel, en Automatizaciones.",
  ].join("\n");
}
