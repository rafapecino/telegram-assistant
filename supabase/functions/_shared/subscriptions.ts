// Suscripciones: se proponen a partir de cargos que se repiten y solo cuentan cuando el usuario las confirma.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import type { Candidate, Context } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { euros } from "./expenses.ts";
import { type Input, readAmount, readChoice, readDate, readId, readInteger, readText } from "./fields.ts";
import { loadMovementsSince } from "./finance-insights.ts";
import { addDaysToDate, describeDate, madridLocalToUtc } from "./madrid-time.ts";
import { merchantKey, type Movement } from "./merchants.ts";
import { deleteOwned, findOwned, insertOwned, listOwned, type OwnedTable, updateOwned } from "./owned.ts";

export const PERIODS = {
  weekly: { label: "cada semana", days: 7, months: 0, minGap: 6, maxGap: 8, minCharges: 4, perMonth: 52 / 12 },
  monthly: { label: "cada mes", days: 0, months: 1, minGap: 25, maxGap: 35, minCharges: 3, perMonth: 1 },
  quarterly: { label: "cada tres meses", days: 0, months: 3, minGap: 84, maxGap: 98, minCharges: 3, perMonth: 1 / 3 },
  yearly: { label: "cada año", days: 0, months: 12, minGap: 350, maxGap: 380, minCharges: 2, perMonth: 1 / 12 },
} as const;
export type Period = keyof typeof PERIODS;
const PERIOD_IDS = Object.keys(PERIODS) as Period[];
/** Dos cuotas anuales caben en algo más de dos años. */
export const SUBSCRIPTION_HISTORY_DAYS = 800;
// Por encima de esto, los importes son de compras distintas en el mismo comercio y no de una cuota.
const MAX_AMOUNT_VARIATION = 0.25;
/** Margen para dar por hecho un cargo que llega antes o después de su día. */
const CHARGE_WINDOW_DAYS = 7;
const MS_PER_DAY = 86_400_000;

export interface Subscription {
  id: number;
  merchant_key: string;
  name: string;
  amount: number;
  period: Period;
  next_renewal_on: string;
  notice_days: number | null;
  status: "active" | "cancelled" | "rejected";
}
export const SUBSCRIPTIONS: OwnedTable<Subscription> = {
  table: "subscriptions",
  columns: "id,merchant_key,name,amount,period,next_renewal_on,notice_days,status",
  what: "la suscripción",
};

export interface SubscriptionCandidate {
  merchantKey: string;
  name: string;
  amount: number;
  period: Period;
  nextRenewalOn: string;
  charges: number;
  hasVariableAmount: boolean;
}

const cents = (amount: number) => Math.round(amount * 100) / 100;
export const monthlyCost = (subscription: { amount: number; period: Period }): number =>
  cents(Number(subscription.amount) * PERIODS[subscription.period].perMonth);
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / MS_PER_DAY;

/** El 31 de enero más un mes es el 28 (o 29) de febrero, no el 3 de marzo. */
export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay))).toISOString().slice(0, 10);
}
/** Siempre desde la fecha de origen: así una cuota del día 31 no se queda para siempre en el 28 tras febrero. */
export function renewalDate(from: string, period: Period, times: number): string {
  const { days, months } = PERIODS[period];
  return months ? addMonths(from, months * times) : addDaysToDate(from, days * times);
}

function findPeriod(dates: string[]): Period | null {
  const gaps = dates.slice(1).map((date, index) => daysBetween(dates[index], date));
  return PERIOD_IDS.find((id) => {
    const { minGap, maxGap, minCharges } = PERIODS[id];
    return dates.length >= minCharges && gaps.every((gap) => gap >= minGap && gap <= maxGap);
  }) ?? null;
}

/** Cargos que se repiten y aún no se han confirmado, cancelado ni rechazado. */
export function findCandidates(expenses: Movement[], knownKeys: Set<string>, today: string): SubscriptionCandidate[] {
  const groups = Map.groupBy(expenses.filter((row) => row.currency === "EUR"), (row) => merchantKey(row.description));
  return [...groups].flatMap(([key, rows]) => {
    if (key.length < 3 || knownKeys.has(key)) return [];
    const charges = [...rows].sort((a, b) => a.booking_date.localeCompare(b.booking_date));
    const last = charges.at(-1)!, period = findPeriod(charges.map((row) => row.booking_date));
    if (!period || renewalDate(last.booking_date, period, 1) < addDaysToDate(today, -CHARGE_WINDOW_DAYS)) return [];
    const amounts = charges.map((row) => Number(row.amount)).sort((a, b) => a - b);
    const variation = (amounts.at(-1)! - amounts[0]) / amounts.at(-1)!;
    if (variation > MAX_AMOUNT_VARIATION) return [];
    return [{
      merchantKey: key,
      name: last.description,
      amount: Number(last.amount),
      period,
      nextRenewalOn: renewalDate(last.booking_date, period, 1),
      charges: charges.length,
      hasVariableAmount: variation > 0.01,
    }];
  }).sort((a, b) => b.amount - a.amount);
}

export interface ActiveSubscription extends Subscription {
  monthlyCost: number;
  /** Próximo cobro sin contar los que ya han aparecido en el banco. */
  nextOn: string;
  lastCharge: { date: string; amount: number } | null;
}

/** La fecha guardada es la del último cobro previsto; desde ahí se avanza según lo que ya se ha cobrado o ha pasado. */
export function withNextRenewal(subscription: Subscription, expenses: Movement[], today: string): ActiveSubscription {
  const charges = expenses.filter((row) => merchantKey(row.description) === subscription.merchant_key)
    .sort((a, b) => b.booking_date.localeCompare(a.booking_date));
  const last = charges[0] ?? null;
  const isCharged = (date: string) =>
    charges.some((row) => Math.abs(daysBetween(date, row.booking_date)) <= CHARGE_WINDOW_DAYS);
  let times = 0, nextOn = subscription.next_renewal_on;
  while (isCharged(nextOn) || nextOn < addDaysToDate(today, -CHARGE_WINDOW_DAYS)) {
    nextOn = renewalDate(subscription.next_renewal_on, subscription.period, ++times);
  }
  const amount = last ? Number(last.amount) : Number(subscription.amount);
  return {
    ...subscription,
    amount,
    monthlyCost: monthlyCost({ amount, period: subscription.period }),
    nextOn,
    lastCharge: last && { date: last.booking_date, amount: Number(last.amount) },
  };
}

export const loadExpenseHistory = async (db: SupabaseClient, today: string): Promise<Movement[]> =>
  await loadMovementsSince(
    db,
    "expenses",
    "id,booking_date,amount,currency,description,account_uid",
    addDaysToDate(today, -SUBSCRIPTION_HISTORY_DAYS),
  ) as unknown as Movement[];

export async function loadSubscriptions({ db, ownerId, today }: Context) {
  const [saved, expenses] = await Promise.all([listOwned(db, ownerId, SUBSCRIPTIONS), loadExpenseHistory(db, today)]);
  const active = saved.filter((row) => row.status === "active").map((row) => withNextRenewal(row, expenses, today))
    .sort((a, b) => a.nextOn.localeCompare(b.nextOn));
  return {
    active,
    cancelled: saved.filter((row) => row.status === "cancelled"),
    candidates: findCandidates(expenses, new Set(saved.map((row) => row.merchant_key)), today),
    monthlyTotal: cents(active.reduce((sum, row) => sum + row.monthlyCost, 0)),
  };
}

const noticeDays = (value: unknown) =>
  value == null || value === "" ? null : readInteger(value, "la antelación del aviso", 0, 60);

function readSubscription(input: Input) {
  return {
    name: readText(input.name, "el nombre", 200),
    amount: readAmount(input.amount),
    period: readChoice(input.period, PERIOD_IDS, "cada cuánto se paga"),
    next_renewal_on: readDate(input.next_renewal_on, "la fecha de la próxima renovación"),
    notice_days: noticeDays(input.notice_days),
  };
}

export async function writeSubscription({ db, ownerId }: Context, input: Input): Promise<void> {
  switch (input.action) {
    case "confirm":
    case "reject": {
      const values = readSubscription(input),
        key = merchantKey(String(input.merchant_key ?? values.name)) || values.name;
      if ((await listOwned(db, ownerId, SUBSCRIPTIONS, { merchant_key: key })).length) {
        throw new UserFacingError("Esa suscripción ya la tienes apuntada.");
      }
      const status = input.action === "confirm" ? "active" : "rejected";
      await insertOwned(db, ownerId, SUBSCRIPTIONS, { ...values, merchant_key: key, status });
      return;
    }
    case "edit":
      await updateOwned(db, ownerId, SUBSCRIPTIONS, readId(input.id), readSubscription(input));
      return;
    case "cancel":
    case "reactivate": {
      const { id } = await findOwned(db, ownerId, SUBSCRIPTIONS, readId(input.id));
      await updateOwned(db, ownerId, SUBSCRIPTIONS, id, { status: input.action === "cancel" ? "cancelled" : "active" });
      return;
    }
    case "delete":
      return await deleteOwned(db, ownerId, SUBSCRIPTIONS, readId(input.id));
    default:
      throw new UserFacingError("No sé qué hacer con esa suscripción.");
  }
}

/** Avisos que el usuario ha pedido al elegir la antelación. */
export async function renewalNotices(context: Context): Promise<Candidate[]> {
  const { active } = await loadSubscriptions(context);
  return active.flatMap((row) => {
    if (row.notice_days === null || row.nextOn < context.today) return [];
    if (addDaysToDate(row.nextOn, -row.notice_days) > context.today) return [];
    return [{
      key: `subscription:${row.id}:${row.nextOn}`,
      series: `subscription:${row.id}`,
      topic: "explicit" as const,
      title: `${row.name} se renueva el ${describeDate(row.nextOn)}: ${euros.format(row.amount)}`,
      reason: `Pediste que te avisara ${row.notice_days} días antes de la renovación.`,
      sources: ["tus suscripciones", "tus movimientos"],
      priority: 50,
      section: "finances",
      validUntil: madridLocalToUtc(`${row.nextOn}T23:59`),
    }];
  });
}

export function formatSubscriptions({ active, monthlyTotal }: Awaited<ReturnType<typeof loadSubscriptions>>): string {
  if (!active.length) return "No tienes suscripciones confirmadas. En Finanzas te propongo las que veo en tus gastos.";
  return [
    `Tus suscripciones suman ${euros.format(monthlyTotal)} al mes:`,
    ...active.map((row) =>
      `• ${row.name}: ${euros.format(row.amount)} ${PERIODS[row.period].label}, el ${describeDate(row.nextOn)}`
    ),
  ].join("\n");
}
