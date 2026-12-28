// Si se cumple cada automatización. Todo se decide con cuentas sobre datos guardados o recién consultados; sin datos no se
// afirma nada: queda apuntado que faltaban.
import { type Candidate, type Context, URGENT_PRIORITY } from "./candidates.ts";
import { listBusStops, replyToBus } from "./emt.ts";
import { euros } from "./expenses.ts";
import type { Input } from "./fields.ts";
import { loadMovementsSince } from "./finance-insights.ts";
import { isScheduled, listHabits, loadChecks } from "./habits.ts";
import {
  addDaysToDate,
  describeDate,
  formatMadridDateTime,
  isoWeekdayOf,
  madridClock,
  madridLocalToUtc,
  madridMonthStart,
} from "./madrid-time.ts";
import { merchantKey, type Movement } from "./merchants.ts";
import { loadMoneyPlan, type MoneyPlan } from "./money-plan.ts";
import { listOwned } from "./owned.ts";
import { listWatches } from "./prices.ts";
import {
  BALANCE_FORECAST_DAYS,
  changeRule,
  createRule,
  describeRule,
  loadRuleOptions,
  loadRuns,
  readRule,
  type Rule,
  type RuleConfig,
  type RuleDraft,
  type RuleRun,
  RULES,
} from "./rules.ts";
import { addMonths } from "./subscriptions.ts";
import { ENGINE_EVERY_MINUTES } from "./suggestion-engine.ts";
import { fetchForecast, isRainExpected, mainPlace } from "./weather.ts";

const MS_PER_HOUR = 3_600_000;
/** Un precio de hace más no está vigente: se consultan una vez al día. */
const PRICE_MAX_AGE_HOURS = 48;
const TRANSIT_MINUTES = 60;
const NOTICE_DAYS = 3;
const SIMULATION_DAYS = 60;

interface Fired {
  outcome: "fired";
  /** Qué ocasión es: el mes, el día, el ingreso… De la misma no se avisa dos veces. */
  occurrence: string;
  title: string;
  reason: string;
  validUntil: Date;
}
export type Evaluation = Fired | { outcome: "waiting" | "no_data"; reason: string };

const waiting = (reason: string): Evaluation => ({ outcome: "waiting", reason });
const noData = (reason: string): Evaluation => ({ outcome: "no_data", reason });
const inDays = ({ now }: Context, days: number) => new Date(now.getTime() + days * 24 * MS_PER_HOUR);
const total = (rows: Movement[]) => Math.round(rows.reduce((sum, row) => sum + Number(row.amount), 0) * 100) / 100;
type ConfigOf<T extends RuleConfig["trigger"]> = Extract<RuleConfig, { trigger: T }>;

async function loadMovements({ db }: Context, table: "expenses" | "incomes", from: string) {
  const columns = `id,booking_date,amount,currency,description${table === "expenses" ? ",category" : ""}`;
  const rows = await loadMovementsSince(db, table, columns, from) as unknown as (Movement & { category?: string })[];
  return rows.filter((row) => row.currency === "EUR");
}

async function checkSpending(context: Context, { category, amount }: ConfigOf<"spending">): Promise<Evaluation> {
  const monthStart = madridMonthStart(context.now), where = category ? ` en ${category}` : "";
  const rows = (await loadMovements(context, "expenses", monthStart)).filter((row) =>
    row.booking_date <= context.today && (!category || row.category === category)
  );
  const spent = total(rows), detail = `Este mes llevas ${euros.format(spent)}${where} en ${rows.length} gastos.`;
  if (spent <= amount) return waiting(`${detail} El aviso salta al pasar de ${euros.format(amount)}.`);
  return {
    outcome: "fired",
    occurrence: monthStart.slice(0, 7),
    title: `Has gastado ${euros.format(spent)}${where} este mes y tu límite de aviso son ${euros.format(amount)}.`,
    reason: detail,
    validUntil: madridLocalToUtc(`${addMonths(monthStart, 1)}T00:00`),
  };
}

async function checkRain(context: Context): Promise<Evaluation> {
  const place = await mainPlace(), tomorrow = addDaysToDate(context.today, 1);
  const day = (await fetchForecast(place, 2)).find(({ date }) => date === tomorrow);
  if (!day) return noData(`Open-Meteo no ha dado la previsión del ${describeDate(tomorrow)}.`);
  const chance = day.rainProbability, checkedAt = madridClock(context.now).localDateTime.slice(11);
  const source = `Previsión de Open-Meteo para ${place.name}, consultada a las ${checkedAt}`;
  if (!isRainExpected(day)) {
    return waiting(`${source}: ${chance === null ? "no da lluvia" : `${chance} % de probabilidad de lluvia`}.`);
  }
  return {
    outcome: "fired",
    occurrence: tomorrow,
    title: chance === null ? "Mañana puede llover." : `Mañana puede llover (${chance} %).`,
    reason: `${source}.`,
    validUntil: madridLocalToUtc(`${tomorrow}T12:00`),
  };
}

/** Quien paga se reconoce si su nombre completo está en el concepto: compartir una palabra no basta. */
function isFrom(payer: string, description: string): boolean {
  const known = new Set(merchantKey(description).split(" ")), wanted = merchantKey(payer).split(" ").filter(Boolean);
  return wanted.length > 0 && wanted.every((word) => known.has(word));
}

/** En `incomes` solo entran los contabilizados por el banco y los que apunta el usuario: los pendientes no se importan. */
async function checkIncome(context: Context, { payer }: ConfigOf<"income">, since: string): Promise<Evaluation> {
  const income = (await loadMovements(context, "incomes", since)).find((row) =>
    row.booking_date <= context.today && isFrom(payer, row.description)
  );
  if (!income) return waiting(`No hay ningún ingreso de «${payer}» desde el ${describeDate(since)}.`);
  return {
    outcome: "fired",
    occurrence: `income:${income.id}`,
    title: `Ha entrado ${euros.format(Number(income.amount))} de «${payer}».`,
    reason: `Ingreso contabilizado el ${describeDate(income.booking_date)}. No he movido dinero.`,
    validUntil: inDays(context, NOTICE_DAYS),
  };
}

async function checkMissedHabit(context: Context, config: ConfigOf<"habit_missed">): Promise<Evaluation> {
  const { db, today } = context, habit = (await listHabits(db)).find(({ id }) => id === config.habit_id);
  if (!habit) return noData(`Ya no sigues «${config.label}».`);
  const checks = (await loadChecks(db, today)).filter((row) =>
    row.habit_id === habit.id && isScheduled(habit, row.date)
  )
    .sort((a, b) => b.date.localeCompare(a.date));
  const lastDone = checks.findIndex((row) => row.done);
  const missed = lastDone === -1 ? checks : checks.slice(0, lastDone);
  const dates = missed.slice(0, config.times).map((row) => describeDate(row.date)).join(", ");
  const detail = "Solo cuento los días que tocaba y contestaste que no.";
  if (missed.length < config.times) {
    return waiting(
      `Llevas ${missed.length} faltas seguidas de «${habit.name}» y el aviso es con ${config.times}. ${detail}`,
    );
  }
  return {
    outcome: "fired",
    // Una racha sin cumplir es una sola ocasión, por larga que sea.
    occurrence: `since:${lastDone === -1 ? "start" : checks[lastDone].date}`,
    title: `Has faltado ${missed.length} veces seguidas a «${habit.name}».`,
    reason: `Las últimas: ${dates}. ${detail}`.slice(0, 500),
    validUntil: inDays(context, NOTICE_DAYS),
  };
}

async function checkTransit(context: Context, config: ConfigOf<"transit">): Promise<Evaluation> {
  const { db, now, today } = context, stop = (await listBusStops(db)).find(({ id }) => id === config.stop_id);
  if (!stop) return noData(`Ya no tienes guardada la parada «${config.label}».`);
  const request = { kind: "bus_arrivals", stop: stop.name, line: config.line, network: stop.network } as const;
  return {
    outcome: "fired",
    occurrence: today,
    title: await replyToBus(db, request, now),
    reason: `Consultado a las ${madridClock(now).localDateTime.slice(11)}, a la hora que elegiste.`,
    validUntil: new Date(now.getTime() + TRANSIT_MINUTES * 60_000),
  };
}

async function checkPrice(context: Context, config: ConfigOf<"price">, since: string): Promise<Evaluation> {
  const { db, now } = context, watch = (await listWatches(db)).find(({ id }) => id === config.watch_id);
  if (!watch) return noData(`Ya no vigilas el precio de «${config.label}».`);
  const freshFrom = new Date(now.getTime() - PRICE_MAX_AGE_HOURS * MS_PER_HOUR).toISOString();
  if (watch.best_price === null || !watch.checked_at || Date.parse(watch.checked_at) < Date.parse(freshFrom)) {
    return noData(`No tengo un precio reciente de «${watch.query}».`);
  }
  const { data, error } = await db.from("price_drops").select("id,old_price,new_price").eq("watch_id", watch.id)
    .gte("observed_at", since > freshFrom ? since : freshFrom).order("observed_at", { ascending: false }).limit(1);
  if (error) throw new Error(`No se pudieron leer las bajadas de precio: ${error.message}`);
  const drop = data[0], price = Number(watch.best_price);
  if (!drop || price > Number(drop.new_price)) {
    return waiting(`«${watch.query}» está a ${euros.format(price)} y no ha bajado.`);
  }
  const { plan } = await loadMoneyPlan(context, {});
  if (plan.available === null) return noData(`«${watch.query}» ha bajado, pero no sé cuánto dinero tienes disponible.`);
  const money = `Disponible hasta el ${describeDate(plan.until)}: ${euros.format(plan.available)}.`;
  if (plan.available < price) {
    return waiting(`«${watch.query}» ha bajado a ${euros.format(price)}, pero no te llega. ${money}`);
  }
  return {
    outcome: "fired",
    occurrence: `drop:${drop.id}`,
    title: `«${watch.query}» ha bajado de ${euros.format(Number(drop.old_price))} a ${euros.format(price)} y te llega.`,
    reason: `Precio consultado el ${formatMadridDateTime(new Date(watch.checked_at))}. ${money}`,
    validUntil: new Date(Date.parse(watch.checked_at) + PRICE_MAX_AGE_HOURS * MS_PER_HOUR),
  };
}

/** Con lo que dice el plan de dinero, sin tocar la base: así se prueba con cualquier saldo. */
export function evaluateLowBalance(
  plan: MoneyPlan,
  { amount }: ConfigOf<"balance_low">,
  { now, today }: Pick<Context, "now" | "today">,
): Evaluation {
  if (plan.forecast === null || plan.balance === null) {
    return noData("No tengo un saldo reciente del banco, así que no puedo prever cuánto tendrás.");
  }
  const until = describeDate(plan.until), forecast = euros.format(plan.forecast);
  if (plan.forecast >= amount) {
    return waiting(`Saldo previsto hasta el ${until}: ${forecast}. El aviso salta si baja de ${euros.format(amount)}.`);
  }
  const parts = [
    `Ahora hay ${euros.format(plan.balance.amount)} en la cuenta`,
    ...(plan.income ? [`cobros previstos: +${euros.format(plan.income)}`] : []),
    ...(plan.payments ? [`pagos previstos: −${euros.format(plan.payments)}`] : []),
    plan.variable === null
      ? "no cuento el gasto del día a día porque falta historial"
      : `gasto del día a día estimado: −${euros.format(plan.variable)}`,
  ];
  return {
    outcome: "fired",
    occurrence: today.slice(0, 7),
    title: `Tu saldo previsto hasta el ${until} es ${forecast}, por debajo de tu límite de aviso (${
      euros.format(amount)
    }).`,
    reason: `${parts.join("; ")}.`,
    validUntil: new Date(now.getTime() + NOTICE_DAYS * 24 * MS_PER_HOUR),
  };
}

async function checkLowBalance(context: Context, config: ConfigOf<"balance_low">): Promise<Evaluation> {
  const until = addDaysToDate(context.today, BALANCE_FORECAST_DAYS);
  const { plan } = await loadMoneyPlan(context, { until });
  return evaluateLowBalance(plan, config, context);
}

/** `since`: desde cuándo cuentan los ingresos y las bajadas de precio. Los de antes de activarla no avisan. */
async function evaluate(context: Context, { config, message }: RuleDraft, since: Date): Promise<Evaluation> {
  const result = await runCheck(context, config, since);
  return result.outcome === "fired" && message ? { ...result, title: `${message}. ${result.title}` } : result;
}

async function runCheck(context: Context, config: RuleConfig, since: Date): Promise<Evaluation> {
  switch (config.trigger) {
    case "spending":
      return await checkSpending(context, config);
    case "rain":
      return await checkRain(context);
    case "income":
      return await checkIncome(context, config, madridClock(since).localDate);
    case "habit_missed":
      return await checkMissedHabit(context, config);
    case "transit":
      return await checkTransit(context, config);
    case "price":
      return await checkPrice(context, config, since.toISOString());
    case "balance_low":
      return await checkLowBalance(context, config);
  }
}

/** Un proveedor caído no es un «no»: se dice que no se ha podido mirar y las demás reglas siguen. */
async function evaluateSafely(context: Context, draft: RuleDraft, since: Date): Promise<Evaluation> {
  try {
    return await evaluate(context, draft, since);
  } catch (error) {
    console.error(`Automatización (${draft.config.trigger}):`, error instanceof Error ? error.message : typeof error);
    return noData("No he podido consultar los datos. Lo intento en la siguiente comprobación.");
  }
}

function isTimeToCheck(config: RuleConfig, { now, today }: Context): boolean {
  if (config.trigger !== "rain" && config.trigger !== "transit") return true;
  const time = madridClock(now).localDateTime.slice(11);
  if (time < config.at) return false;
  if (config.trigger === "rain") return true;
  const start = madridLocalToUtc(`${today}T${config.at}`).getTime();
  return config.weekdays.includes(isoWeekdayOf(today)) && now.getTime() < start + TRANSIT_MINUTES * 60_000;
}

/** Cuándo se vuelve a mirar. Las que no tienen hora se miran en cada vuelta del motor. */
export function nextCheck(config: RuleConfig, { now, today }: Context): Date {
  if (config.trigger !== "rain" && config.trigger !== "transit") {
    const step = ENGINE_EVERY_MINUTES * 60_000;
    return new Date((Math.floor(now.getTime() / step) + 1) * step);
  }
  for (let days = 0;; days++) {
    const date = addDaysToDate(today, days), at = madridLocalToUtc(`${date}T${config.at}`);
    if (at > now && (config.trigger === "rain" || config.weekdays.includes(isoWeekdayOf(date)))) return at;
  }
}

/** Las que preguntan fuera no vuelven a preguntar cuando ya han avisado de ese día. */
function hasFiredToday(rule: Rule, runs: RuleRun[], today: string): boolean {
  const occurrence = rule.config.trigger === "rain" ? addDaysToDate(today, 1) : today;
  return (rule.config.trigger === "rain" || rule.config.trigger === "transit") &&
    runs.some((run) => run.rule_id === rule.id && run.revision === rule.revision && run.occurrence === occurrence);
}

async function saveEvaluation({ db, ownerId, now }: Context, rule: Rule, result: Evaluation): Promise<void> {
  if (result.outcome === "fired") {
    const { occurrence, title, reason, validUntil } = result;
    const { error } = await db.from("rule_runs").upsert({
      owner_id: ownerId,
      rule_id: rule.id,
      revision: rule.revision,
      occurrence,
      title: title.slice(0, 1000),
      reason,
      fired_at: now.toISOString(),
      valid_until: validUntil.toISOString(),
    }, { onConflict: "rule_id,revision,occurrence", ignoreDuplicates: true });
    if (error) throw new Error(`No se pudo apuntar la automatización: ${error.message}`);
  }
  const { error } = await db.from("rules").update({
    last_checked_at: now.toISOString(),
    last_outcome: result.outcome,
    last_reason: result.reason.slice(0, 500),
  }).eq("owner_id", ownerId).eq("id", rule.id).eq("revision", rule.revision);
  if (error) throw new Error(`No se pudo guardar la comprobación: ${error.message}`);
}

const SECTIONS: Record<RuleConfig["trigger"], string> = {
  spending: "finances",
  rain: "weather",
  income: "finances",
  habit_missed: "habits",
  transit: "transit",
  price: "prices",
  balance_low: "finances",
};
const SOURCES: Record<RuleConfig["trigger"], string[]> = {
  spending: ["tus gastos"],
  rain: ["Open-Meteo"],
  income: ["tus ingresos"],
  habit_missed: ["tus hábitos"],
  transit: ["tu parada guardada"],
  price: ["tus precios vigilados", "tu dinero disponible"],
  balance_low: ["tu saldo del banco", "tus pagos previstos", "tus gastos"],
};

function toCandidate(rule: Rule, run: RuleRun, today: string): Candidate {
  const { trigger } = rule.config, isTimed = trigger === "rain" || trigger === "transit";
  return {
    key: `rule:${rule.id}:${rule.revision}:${run.occurrence}`,
    series: `rule:${rule.id}`,
    topic: "explicit",
    title: run.title,
    reason: `${run.reason} Es una automatización tuya: ${describeRule(rule)}`.slice(0, 500),
    sources: SOURCES[trigger],
    // La hora la eligió el usuario: el silencio nocturno no la retrasa.
    priority: isTimed ? URGENT_PRIORITY : 70,
    section: SECTIONS[trigger],
    action: rule.action === "task" && rule.message
      ? { type: "create_task", label: "Crear tarea", text: rule.message, scheduled_on: today }
      : null,
    validUntil: new Date(run.valid_until),
  };
}

/** Comprueba las reglas activas y devuelve lo que toca avisar. Lo que va al resumen de la mañana no se avisa aparte. */
export async function ruleNotices(context: Context): Promise<Candidate[]> {
  const { db, ownerId, now, today } = context;
  const rules = await listOwned(db, ownerId, RULES, { status: "active" });
  if (!rules.length) return [];
  const before = await loadRuns(context);
  for (const rule of rules) {
    if (!isTimeToCheck(rule.config, context) || hasFiredToday(rule, before, today)) continue;
    await saveEvaluation(context, rule, await evaluateSafely(context, rule, new Date(rule.activated_at)));
  }
  return (await loadRuns(context)).flatMap((run) => {
    const rule = rules.find(({ id, revision }) => id === run.rule_id && revision === run.revision);
    return rule && rule.action !== "summary" && Date.parse(run.valid_until) > now.getTime()
      ? [toCandidate(rule, run, today)]
      : [];
  });
}

/** Lo que se cumplió desde el resumen de ayer y se pidió contar en el de hoy. */
export async function ruleSummaryLines(context: Context): Promise<string[]> {
  const { db, ownerId, now } = context;
  const rules = await listOwned(db, ownerId, RULES, { status: "active", action: "summary" });
  if (!rules.length) return [];
  const since = now.getTime() - 24 * MS_PER_HOUR;
  return (await loadRuns(context)).filter((run) =>
    Date.parse(run.fired_at) > since && Date.parse(run.valid_until) > now.getTime() &&
    rules.some((rule) => rule.id === run.rule_id && rule.revision === run.revision)
  ).map((run) => `⚙️ ${run.title}`);
}

export interface RulePreview {
  interpretation: string;
  nextCheckAt: string;
  simulation: string;
}

/** Qué se ha entendido y qué pasaría con los datos de ahora. No guarda ni avisa. */
export async function previewRule(context: Context, draft: RuleDraft): Promise<RulePreview> {
  // Los ingresos y las bajadas solo cuentan desde que se activa: se enseña con el último que encaja.
  const isPast = draft.config.trigger === "income" || draft.config.trigger === "price";
  const result = await evaluateSafely(context, draft, isPast ? inDays(context, -SIMULATION_DAYS) : context.now);
  const simulation = result.outcome === "fired"
    ? `${isPast ? "Con lo último que encaja habría avisado" : "Con los datos de ahora avisaría"}: ${result.title}`
    : result.outcome === "waiting"
    ? `Con los datos de ahora no avisaría. ${result.reason}`
    : `Ahora mismo no lo sé. ${result.reason}`;
  return {
    interpretation: describeRule(draft),
    nextCheckAt: nextCheck(draft.config, context).toISOString(),
    simulation,
  };
}

/** La vista previa en un mensaje de chat. */
export async function describePreview(context: Context, draft: RuleDraft): Promise<string> {
  const { interpretation, nextCheckAt, simulation } = await previewRule(context, draft);
  return [
    interpretation,
    `Próxima comprobación: ${formatMadridDateTime(new Date(nextCheckAt))}.`,
    `Simulación: ${simulation}`,
  ].join("\n");
}

export async function loadRules(context: Context) {
  const [rules, runs, options] = await Promise.all([
    listOwned(context.db, context.ownerId, RULES),
    loadRuns(context),
    loadRuleOptions(context),
  ]);
  return {
    options,
    rules: rules.map((rule) => ({
      ...rule,
      interpretation: describeRule(rule),
      nextCheckAt: rule.status === "active" ? nextCheck(rule.config, context).toISOString() : null,
      runs: runs.filter((run) => run.rule_id === rule.id).slice(0, 10)
        .map(({ id, title, reason, fired_at }) => ({ id, title, reason, fired_at })),
    })),
  };
}

export async function writeRule(context: Context, input: Input): Promise<object | void> {
  if (input.action === "preview") return { preview: await previewRule(context, await readRule(context, input)) };
  if (input.action === "create") return void await createRule(context, await readRule(context, input));
  return await changeRule(context, input);
}
