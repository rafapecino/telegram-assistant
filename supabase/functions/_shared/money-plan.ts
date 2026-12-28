// Cuánto dinero queda disponible hasta una fecha. Cuentas deterministas: saldo que da el banco, cobros y pagos que se
// saben, gasto habitual estimado y reservas. Lo que no se sabe se dice en vez de rellenarlo.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { loadBankBalance, type StoredBalance } from "./bank-balance.ts";
import { type BudgetStatus, loadBudgetStatuses, TOTAL_BUDGET } from "./budgets.ts";
import type { Context } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { euros } from "./expenses.ts";
import {
  type Input,
  readAmount,
  readChoice,
  readDate,
  readId,
  readOptionalAmount,
  readOptionalDate,
  readText,
} from "./fields.ts";
import { loadMovementsSince } from "./finance-insights.ts";
import { addDaysToDate, describeDate } from "./madrid-time.ts";
import { isSameMerchant, merchantKey, type Movement } from "./merchants.ts";
import { deleteOwned, findOwned, insertOwned, listOwned, type OwnedTable, updateOwned } from "./owned.ts";
import {
  type ActiveSubscription,
  addMonths,
  formatSubscriptions,
  loadSubscriptions,
  renewalDate,
} from "./subscriptions.ts";
import { formatGoals, loadGoals } from "./goals.ts";

const MS_PER_DAY = 86_400_000;
const MAX_HORIZON_DAYS = 92;
/** Un saldo de hace más no sirve: la consulta es tres veces al día. */
const BALANCE_MAX_AGE_HOURS = 48;
const HISTORY_WEEKS = 12;
/** Limita las cuotas mensuales reconstruidas al periodo con historial bancario disponible. */
const OCCURRENCE_HISTORY_DAYS = HISTORY_WEEKS * 7;
const MIN_WEEKS = 4;
/** Un pago puede llegar unos días antes o después de lo previsto. */
const MATCH_DAYS = 7;
const EXACT_MATCH_DAYS = 3;
const REFUND_DAYS = 60;

export interface PlannedMovement {
  id: number;
  direction: "in" | "out";
  description: string;
  amount: number;
  planned_on: string;
  is_monthly: boolean;
}
export interface Reserve {
  id: number;
  name: string;
  amount: number;
}
export type PlannedOccurrenceStatus = "paid" | "dismissed";
export interface PlannedOccurrenceDecision {
  planned_movement_id: number;
  occurrence_on: string;
  status: PlannedOccurrenceStatus;
}
const OCCURRENCE_DECISIONS = {
  table: "planned_occurrence_decisions",
  columns: "planned_movement_id,occurrence_on,status",
  what: "la decisión del vencimiento",
  order: "occurrence_on",
} as const satisfies OwnedTable<PlannedOccurrenceDecision>;
export const PLANNED: OwnedTable<PlannedMovement> = {
  table: "planned_movements",
  columns: "id,direction,description,amount,planned_on,is_monthly",
  what: "el movimiento previsto",
  order: "planned_on",
};
export const RESERVES: OwnedTable<Reserve> = { table: "reserves", columns: "id,name,amount", what: "la reserva" };

export interface PlanData {
  today: string;
  until: string;
  now: Date;
  balance: StoredBalance | null;
  planned: PlannedMovement[];
  occurrenceDecisions?: PlannedOccurrenceDecision[];
  subscriptions: Pick<ActiveSubscription, "name" | "amount" | "period" | "nextOn" | "merchant_key">[];
  reserves: Reserve[];
  expenses: Movement[];
  incomes: Movement[];
  budgets: BudgetStatus[];
  purchase?: number | null;
}

export interface PlanItem {
  date: string;
  description: string;
  /** Con signo: los pagos restan. */
  amount: number;
  source: "planned" | "subscription";
}
export interface MoneyPlan {
  until: string;
  balance: { amount: number; includesHolds: boolean; fetchedAt: string } | null;
  items: PlanItem[];
  income: number;
  payments: number;
  variable: number | null;
  reserves: number;
  /** Lo que habrá en la cuenta si se cumple lo previsto. */
  forecast: number | null;
  available: number | null;
  budgetLeft: number | null;
  purchase: { amount: number; remaining: number | null } | null;
  notes: string[];
}

const cents = (amount: number) => Math.round(amount * 100) / 100;
const total = (rows: { amount: number }[]) => cents(rows.reduce((sum, row) => sum + Number(row.amount), 0));
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / MS_PER_DAY;
const isEuro = (row: Movement) => row.currency === "EUR";

/** Una pareja es inequívoca solo si cada lado tiene un único candidato en el otro. */
function uniquePairs<A, B>(left: A[], right: B[], matches: (a: A, b: B) => boolean) {
  const candidates = new Map<A, B[]>(), counts = new Map<B, number>();
  for (const a of left) {
    const rows = right.filter((b) => matches(a, b));
    for (const b of rows) counts.set(b, (counts.get(b) ?? 0) + 1);
    candidates.set(a, rows);
  }
  const pairs = new Map<A, B>();
  for (const [a, rows] of candidates) {
    if (rows.length === 1 && counts.get(rows[0]) === 1) pairs.set(a, rows[0]);
  }
  return pairs;
}

const bankEntry = (row: Movement) => !!row.account_uid && row.account_uid !== "manual";
const sameAmount = (a: number, b: number) => Math.round(Math.abs(a) * 100) === Math.round(Number(b) * 100);
const transferText = (row: Movement) => /\b(?:traspaso|entre (?:mis )?cuentas|cuenta propia)\b/i.test(row.description);

/** No basta con encontrar el mismo importe en dos cuentas. Si hay duda se conservan ambos apuntes. */
export function withoutOwnTransfers(expenses: Movement[], incomes: Movement[]) {
  const pairs = uniquePairs(
    expenses.filter((row) => bankEntry(row) && transferText(row)),
    incomes.filter((row) => bankEntry(row) && transferText(row)),
    (out, incoming) =>
      out.account_uid !== incoming.account_uid && out.currency === incoming.currency &&
      sameAmount(out.amount, incoming.amount) && Math.abs(daysBetween(out.booking_date, incoming.booking_date)) <= 2,
  );
  const received = new Set(pairs.values());
  return {
    expenses: expenses.filter((row) => !pairs.has(row)),
    incomes: incomes.filter((row) => !received.has(row)),
  };
}

// A diferencia de la detección de comercios recurrentes, distinguimos «Cuota 1» de «Cuota 2».
function bookingKey(text: string): string {
  const key = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(compra|pago|tarjeta|recibo|transferencia|adeudo|de|la|el|en|a)\b/g, " ").replace(/ +/g, " ").trim();
  return /[a-z]/.test(key) ? key : "";
}

function isAlreadyBooked(item: PlanItem, movement: Movement): boolean {
  if (
    !sameAmount(item.amount, movement.amount) ||
    Math.abs(daysBetween(item.date, movement.booking_date)) > EXACT_MATCH_DAYS
  ) return false;
  const key = bookingKey(item.description);
  return !!key && key === bookingKey(movement.description);
}

// Una pista débil solo sirve para avisar. Nunca libera el dinero de un pago dudoso.
function needsReview(item: PlanItem, movement: Movement): boolean {
  const days = Math.abs(daysBetween(item.date, movement.booking_date));
  if (days > MATCH_DAYS) return false;
  if (days <= EXACT_MATCH_DAYS && sameAmount(item.amount, movement.amount)) return true;
  const amount = Math.abs(item.amount);
  return Math.abs(amount - Number(movement.amount)) <= amount * 0.25 &&
    isSameMerchant(item.description, movement.description);
}

function withoutBooked(
  items: PlanItem[],
  expenses: Movement[],
  incomes: Movement[],
  today: string,
  paid: Set<PlanItem> = new Set(),
) {
  const booked: PlanItem[] = [], pending: PlanItem[] = [], review: PlanItem[] = [];
  for (const direction of ["out", "in"] as const) {
    const payments = direction === "out";
    const planned = items.filter((item) => (item.amount < 0) === payments);
    const rows = (payments ? expenses : incomes).filter((row) => bankEntry(row) && row.booking_date <= today);
    const pairs = uniquePairs(planned, rows, isAlreadyBooked);
    const used = new Set(pairs.values());
    for (const item of planned) {
      if (pairs.has(item)) {
        booked.push(item);
        continue;
      }
      if (rows.some((row) => !used.has(row) && needsReview(item, row))) {
        review.push(item);
        // No sumar dos veces un ingreso que podría haberse adelantado.
        if (!payments) continue;
      }
      pending.push(item);
    }
  }
  return {
    pending: pending.filter((item) => !paid.has(item)),
    booked: booked.filter((item) => !paid.has(item)),
    review: review.filter((item) => !paid.has(item)),
  };
}

function plannedItems(
  planned: PlannedMovement[],
  from: string,
  until: string,
  decisions: Map<string, PlannedOccurrenceStatus> = new Map(),
): { items: PlanItem[]; paid: Set<PlanItem>; historical: string[] } {
  const items: PlanItem[] = [], paid = new Set<PlanItem>(), historical: string[] = [];
  const historicalCutoff = addDaysToDate(from, -(OCCURRENCE_HISTORY_DAYS - MATCH_DAYS));
  for (const row of planned) {
    for (const date of generatedOccurrences(row, row.planned_on, until)) {
      const decision = decisions.get(`${row.id}:${date}`);
      if (row.direction === "out" && row.is_monthly && date < historicalCutoff) {
        if (!decision) historical.push(row.description);
        continue;
      }
      // Un vencimiento descartado deja de competir por el apunte del banco.
      if ((row.direction === "in" && date < from) || decision === "dismissed") continue;
      const item: PlanItem = {
        date,
        description: row.description,
        amount: row.direction === "in" ? Number(row.amount) : -Number(row.amount),
        source: "planned",
      };
      items.push(item);
      if (decision === "paid") paid.add(item);
    }
  }
  return { items, paid, historical };
}

/** Fechas generadas desde el origen, para conservar los vencimientos del día 31 tras febrero. */
export function generatedOccurrences(row: PlannedMovement, from: string, until: string): string[] {
  const dates: string[] = [];
  for (let times = 0;; times++) {
    const date = addMonths(row.planned_on, times);
    if (date > until) break;
    if (date >= from) dates.push(date);
    if (!row.is_monthly) break;
  }
  return dates;
}

export function isGeneratedOccurrence(row: PlannedMovement, date: string): boolean {
  return generatedOccurrences(row, row.planned_on, date).at(-1) === date;
}

export async function listPlannedOccurrenceDecisions(
  { db, ownerId }: Context,
  params: URLSearchParams,
): Promise<PlannedOccurrenceDecision[]> {
  const plannedId = params.get("planned_id");
  const filters = plannedId === null ? {} : { planned_movement_id: readId(plannedId) };
  const rows: PlannedOccurrenceDecision[] = [];
  for (;;) {
    const { data, error, count } = await db.from(OCCURRENCE_DECISIONS.table)
      .select(OCCURRENCE_DECISIONS.columns, { count: "exact" }).eq("owner_id", ownerId).match(filters)
      .order("occurrence_on").order("planned_movement_id").range(rows.length, rows.length + 499);
    if (error) throw new Error(`No se pudieron leer las decisiones de vencimientos: ${error.message}`);
    const page = (data ?? []) as PlannedOccurrenceDecision[];
    rows.push(...page);
    if (page.length === 0 || (typeof count === "number" && rows.length >= count)) return rows;
  }
}

export async function writePlannedOccurrenceDecision(
  { db, ownerId, today }: Context,
  input: Input,
): Promise<PlannedOccurrenceDecision> {
  const plannedId = readId(input.planned_id);
  const occurrenceOn = readDate(input.occurrence_on, "la fecha del vencimiento");
  const status = readChoice(input.status, ["paid", "dismissed"] as const, "la decisión del vencimiento");
  if (occurrenceOn > today) throw new UserFacingError("No puedes resolver un vencimiento futuro.");
  const planned = await findOwned(db, ownerId, PLANNED, plannedId);
  if (!isGeneratedOccurrence(planned, occurrenceOn)) {
    throw new UserFacingError("La fecha no corresponde a un vencimiento de este movimiento.");
  }

  const filters = { planned_movement_id: plannedId, occurrence_on: occurrenceOn };
  const existing = await listOwned<PlannedOccurrenceDecision>(db, ownerId, OCCURRENCE_DECISIONS, filters);
  if (existing[0]?.status === status) return existing[0];
  if (existing[0]) {
    const { data, error } = await db.from(OCCURRENCE_DECISIONS.table).update({
      status,
      updated_at: new Date().toISOString(),
    })
      .eq("owner_id", ownerId).eq("planned_movement_id", plannedId).eq("occurrence_on", occurrenceOn)
      .select(OCCURRENCE_DECISIONS.columns).single();
    if (error) throw new Error(`No se pudo cambiar la decisión del vencimiento: ${error.message}`);
    return data as PlannedOccurrenceDecision;
  }

  const { data, error } = await db.from(OCCURRENCE_DECISIONS.table)
    .insert({ ...filters, status, owner_id: ownerId }).select(OCCURRENCE_DECISIONS.columns).single();
  if (!error) return data as PlannedOccurrenceDecision;
  if (error.code !== "23505") {
    throw new Error(`No se pudo guardar la decisión del vencimiento: ${error.message}`);
  }
  // Si dos clics se cruzaron, aceptar solo una decisión idéntica a la ya guardada.
  const raced = await listOwned<PlannedOccurrenceDecision>(db, ownerId, OCCURRENCE_DECISIONS, filters);
  if (raced[0]?.status === status) return raced[0];
  throw new Error(`No se pudo guardar la decisión del vencimiento: ${error.message}`);
}

/** Si el mismo pago está apuntado a mano y como suscripción, manda lo apuntado a mano. */
function subscriptionItems({ subscriptions, until }: PlanData, planned: PlanItem[]): PlanItem[] {
  return subscriptions.flatMap((row) => {
    const items: PlanItem[] = [];
    for (let times = 0;; times++) {
      const date = renewalDate(row.nextOn, row.period, times);
      if (date > until) return items;
      const isRepeated = planned.some((item) =>
        item.amount < 0 && isSameMerchant(item.description, row.name) &&
        Math.abs(daysBetween(item.date, date)) <= MATCH_DAYS
      );
      if (!isRepeated) items.push({ date, description: row.name, amount: -Number(row.amount), source: "subscription" });
    }
  });
}

/** Una devolución descuenta de la compra que devuelve, no cuenta como ingreso. */
function netOfRefunds(expenses: Movement[], incomes: Movement[]): Movement[] {
  const left = expenses.map((row) => ({ ...row, amount: Number(row.amount) }));
  for (const income of incomes) {
    const key = merchantKey(income.description);
    const purchase = left.find((row) =>
      key && merchantKey(row.description) === key && row.amount >= Number(income.amount) &&
      row.booking_date <= income.booking_date && daysBetween(row.booking_date, income.booking_date) <= REFUND_DAYS
    );
    if (purchase) purchase.amount = cents(purchase.amount - Number(income.amount));
  }
  return left;
}

/** Mediana de lo gastado por semana: una compra grande suelta no dispara la previsión. null si no hay un mes de datos. */
export function weeklySpending(expenses: Movement[], today: string): number | null {
  const first = expenses.reduce((min, row) => row.booking_date < min ? row.booking_date : min, today);
  const weeks = Math.min(HISTORY_WEEKS, Math.floor(daysBetween(first, today) / 7));
  if (weeks < MIN_WEEKS) return null;
  const totals = Array.from({ length: weeks }, (_, index) => {
    const end = addDaysToDate(today, -7 * index), start = addDaysToDate(end, -7);
    return total(expenses.filter((row) => row.booking_date >= start && row.booking_date < end));
  }).sort((a, b) => a - b);
  const middle = weeks >> 1;
  return cents(weeks % 2 ? totals[middle] : (totals[middle - 1] + totals[middle]) / 2);
}

function readBalance({ balance, now }: PlanData, notes: string[]): MoneyPlan["balance"] {
  if (!balance) {
    notes.push("Falta el saldo del banco. Sin él solo puedo decirte lo que queda de tu presupuesto.");
    return null;
  }
  if (now.getTime() - Date.parse(balance.fetchedAt) > BALANCE_MAX_AGE_HOURS * 3_600_000) {
    notes.push("El último saldo del banco es de hace más de dos días: no me fío para calcular el disponible.");
    return null;
  }
  const includesHolds = balance.available !== null;
  if (!includesHolds) notes.push("El banco no descuenta las retenciones de la tarjeta en este saldo.");
  return { amount: Number(balance.available ?? balance.booked), includesHolds, fetchedAt: balance.fetchedAt };
}

/** Lo que falta por llegar. Un cobro que debía haber llegado no se da por seguro; un pago, sí. */
function upcomingItems(data: PlanData, expenses: Movement[], incomes: Movement[], notes: string[]): PlanItem[] {
  const decisions = new Map(
    (data.occurrenceDecisions ?? []).map((row) => [
      `${row.planned_movement_id}:${row.occurrence_on}`,
      row.status,
    ]),
  );
  const generated = plannedItems(data.planned, addDaysToDate(data.today, -MATCH_DAYS), data.until, decisions);
  const planned = generated.items;
  const { pending, booked, review } = withoutBooked(planned, expenses, incomes, data.today, generated.paid);
  if (generated.historical.length) {
    notes.push(
      `Revisa las cuotas mensuales antiguas que no tienen decisión; no las sumo ni las doy por pagadas: ${
        [...new Set(generated.historical)].join(", ")
      }.`,
    );
  }
  if (review.length) {
    notes.push(
      `Revisa las posibles coincidencias con el banco: ${
        list(review)
      }. Sigo restando los pagos y no sumo los cobros dudosos.`,
    );
  }
  if (booked.length) notes.push(`Ya está en el saldo y no lo cuento otra vez: ${list(booked)}.`);
  const missing = pending.filter((item) => item.amount > 0 && item.date < data.today);
  if (missing.length) notes.push(`Aún no veo en el banco este cobro y no lo cuento: ${list(missing)}.`);
  const late = pending.filter((item) => item.amount < 0 && item.date < data.today);
  if (late.length) notes.push(`Este pago ya tenía que haber llegado y lo sigo restando: ${list(late)}.`);
  return [...pending.filter((item) => !missing.includes(item)), ...subscriptionItems(data, planned)]
    .sort((a, b) => a.date.localeCompare(b.date));
}
const list = (items: PlanItem[]) => items.map((item) => item.description).join(", ");

function estimateVariable(data: PlanData, expenses: Movement[], incomes: Movement[], notes: string[]): number | null {
  const fixed = [...data.subscriptions.map((row) => row.name), ...data.planned.map((row) => row.description)];
  const everyday = netOfRefunds(expenses, incomes).filter((row) =>
    !fixed.some((name) => merchantKey(name) === merchantKey(row.description))
  );
  const weekly = weeklySpending(everyday, data.today);
  if (weekly === null) {
    notes.push("Falta un mes de gastos para estimar el gasto del día a día, así que no lo resto.");
    return null;
  }
  const days = daysBetween(data.today, data.until);
  notes.push(`El gasto del día a día sale de tu semana habitual (${euros.format(weekly)}), sin suscripciones.`);
  return cents(weekly / 7 * days);
}

/** Lo que queda del presupuesto total o, si no hay, de la suma de los presupuestos por categoría. */
function budgetLeft(budgets: BudgetStatus[]): number | null {
  if (!budgets.length) return null;
  const whole = budgets.find(({ budget }) => budget.category === TOTAL_BUDGET);
  const counted = whole ? [whole] : budgets;
  return cents(counted.reduce((sum, { budget, spent }) => sum + Number(budget.monthly_limit) - spent, 0));
}

export function calculatePlan(data: PlanData): MoneyPlan {
  const notes: string[] = [];
  if ([...data.expenses, ...data.incomes].some((row) => !isEuro(row))) {
    notes.push("Los movimientos en otras divisas no entran en la cuenta.");
  }
  const { expenses, incomes } = withoutOwnTransfers(data.expenses.filter(isEuro), data.incomes.filter(isEuro));
  const balance = readBalance(data, notes), items = upcomingItems(data, expenses, incomes, notes);
  const income = total(items.filter((item) => item.amount > 0)), payments = -total(items.filter((i) => i.amount < 0));
  const variable = estimateVariable(data, expenses, incomes, notes), reserves = total(data.reserves);
  const forecast = balance && cents(balance.amount + income - payments - (variable ?? 0));
  const available = forecast === null ? null : cents(forecast - reserves), left = budgetLeft(data.budgets);
  const base = available ?? left;
  return {
    until: data.until,
    balance,
    items,
    income,
    payments: payments || 0,
    variable,
    reserves,
    forecast,
    available,
    budgetLeft: left,
    purchase: data.purchase
      ? { amount: data.purchase, remaining: base === null ? null : cents(base - data.purchase) }
      : null,
    notes,
  };
}

const endOfMonth = (today: string) => addDaysToDate(addMonths(`${today.slice(0, 7)}-01`, 1), -1);

function readHorizon(value: unknown, today: string): string {
  const until = readOptionalDate(value, "la fecha hasta la que calcular") ?? endOfMonth(today);
  if (until < today || daysBetween(today, until) > MAX_HORIZON_DAYS) {
    throw new UserFacingError("Elige una fecha entre hoy y dentro de tres meses.");
  }
  return until;
}

const MOVEMENT_COLUMNS = "id,booking_date,amount,currency,description,account_uid";
const loadMovements = async (db: SupabaseClient, table: "expenses" | "incomes", today: string): Promise<Movement[]> =>
  await loadMovementsSince(
    db,
    table,
    MOVEMENT_COLUMNS,
    addDaysToDate(today, -7 * HISTORY_WEEKS),
  ) as unknown as Movement[];

export async function loadMoneyPlan(context: Context, options: { until?: unknown; purchase?: unknown }) {
  const { db, ownerId, now, today } = context;
  const until = readHorizon(options.until, today), purchase = readOptionalAmount(options.purchase, "la compra");
  const [balance, planned, subscriptions, reserves, occurrenceDecisions, expenses, incomes, budgets] = await Promise
    .all([
      loadBankBalance(db),
      listOwned(db, ownerId, PLANNED),
      loadSubscriptions(context),
      listOwned(db, ownerId, RESERVES),
      listPlannedOccurrenceDecisions(context, new URLSearchParams()),
      loadMovements(db, "expenses", today),
      loadMovements(db, "incomes", today),
      loadBudgetStatuses(db, now),
    ]);
  const data = {
    today,
    until,
    now,
    balance,
    planned,
    occurrenceDecisions,
    subscriptions: subscriptions.active,
    reserves,
  };
  return {
    plan: calculatePlan({ ...data, expenses, incomes, budgets, purchase }),
    planned,
    reserves,
    occurrenceDecisions,
  };
}

function readPlanned(input: Input) {
  return {
    direction: readChoice(input.direction, ["in", "out"] as const, "si es un cobro o un pago"),
    description: readText(input.description, "el concepto", 200),
    amount: readAmount(input.amount),
    planned_on: readDate(input.planned_on, "la fecha"),
    is_monthly: input.is_monthly === true,
  };
}

export async function writePlanned({ db, ownerId }: Context, input: Input): Promise<void> {
  if (input.action === "delete") return await deleteOwned(db, ownerId, PLANNED, readId(input.id));
  if (input.id != null) await updateOwned(db, ownerId, PLANNED, readId(input.id), readPlanned(input));
  else await insertOwned(db, ownerId, PLANNED, readPlanned(input));
}

export async function writeReserve({ db, ownerId }: Context, input: Input): Promise<void> {
  if (input.action === "delete") return await deleteOwned(db, ownerId, RESERVES, readId(input.id));
  const values = { name: readText(input.name, "el nombre", 100), amount: readAmount(input.amount) };
  if (input.id != null) await updateOwned(db, ownerId, RESERVES, readId(input.id), values);
  else await insertOwned(db, ownerId, RESERVES, values);
}

export function formatPlan(plan: MoneyPlan): string {
  const base = plan.available ?? plan.budgetLeft, lines: string[] = [];
  if (plan.available !== null) {
    lines.push(`Hasta el ${describeDate(plan.until)} tienes ${euros.format(plan.available)} disponibles.`, "");
    lines.push(`Saldo: ${euros.format(plan.balance!.amount)}`);
    if (plan.income) lines.push(`Cobros previstos: +${euros.format(plan.income)}`);
    if (plan.payments) lines.push(`Pagos previstos: −${euros.format(plan.payments)}`);
    if (plan.variable) lines.push(`Día a día estimado: −${euros.format(plan.variable)}`);
    if (plan.reserves) lines.push(`Reservado: −${euros.format(plan.reserves)}`);
  } else if (base !== null) lines.push(`Te quedan ${euros.format(base)} de tu presupuesto de este mes.`);
  if (plan.purchase) lines.push("", describePurchase(plan.purchase));
  return [...lines, "", ...plan.notes].join("\n").trim();
}

function describePurchase({ amount, remaining }: NonNullable<MoneyPlan["purchase"]>): string {
  if (remaining === null) return `No tengo datos para saber si te llega para ${euros.format(amount)}.`;
  const result = remaining < 0
    ? `Con una compra de ${euros.format(amount)} te faltarían ${euros.format(-remaining)}.`
    : `Con una compra de ${euros.format(amount)} te quedarían ${euros.format(remaining)}.`;
  return `${result} Es una simulación: no he apuntado nada.`;
}

export const MONEY_INTENT_FORMAT =
  "Dinero disponible y previsiones («¿cuánto puedo gastar hasta fin de mes?», «¿puedo permitirme 800 €?»): " +
  '{"intent": "money", "action": "plan", "until": "YYYY-MM-DD" o null, "purchase": euros o null}. Cobro o pago futuro ' +
  '(«el 28 cobro 1200»): {"intent": "money", "action": "expect", "direction": "in" (cobro) o "out" (pago), ' +
  '"description", "amount", "planned_on": "YYYY-MM-DD", "is_monthly": true si se repite cada mes}. Apartar dinero ' +
  '(«reserva 100 € para el viaje»): {"intent": "money", "action": "reserve", "name", "amount"}. Consultar sus ' +
  'suscripciones: {"intent": "money", "action": "subscriptions"}. Consultar objetivos de ahorro, peso o hábitos: ' +
  '{"intent": "money", "action": "goals"}';

export type MoneyRequest = { kind: "money"; input: Input };
const MONEY_ACTIONS = ["plan", "expect", "reserve", "subscriptions", "goals"];

export function parseMoneyRequest(raw: Input): MoneyRequest | { kind: "invalid"; message: string } {
  if (MONEY_ACTIONS.includes(raw.action as string)) return { kind: "money", input: raw };
  return { kind: "invalid", message: "No he entendido qué quieres saber de tu dinero." };
}

export async function replyToMoney(context: Context, { input }: MoneyRequest): Promise<string> {
  if (input.action === "plan") return formatPlan((await loadMoneyPlan(context, input)).plan);
  if (input.action === "subscriptions") return formatSubscriptions(await loadSubscriptions(context));
  if (input.action === "goals") return formatGoals(await loadGoals(context));
  if (input.action === "reserve") {
    await writeReserve(context, { name: input.name, amount: input.amount });
    return `Reservados ${
      euros.format(readAmount(input.amount))
    } para «${input.name}». No he movido dinero: solo dejo de contarlo como disponible.`;
  }
  const values = readPlanned(input);
  await writePlanned(context, values);
  const kind = values.direction === "in" ? "Cobro" : "Pago", every = values.is_monthly ? " y cada mes" : "";
  return `${kind} previsto: ${values.description}, ${euros.format(values.amount)} el ${
    describeDate(values.planned_on)
  }${every}.`;
}
