// Un gasto apuntado a mano («he gastado 15 € en comer») y, unos días después, el mismo cargo importado del banco cuentan dos
// veces. Aquí se proponen las parejas y el usuario decide: enlazar el apuntado a mano con el del banco lo saca de las cuentas
// sin borrarlo (se puede deshacer), y «No es el mismo» no vuelve a proponer esa pareja.
import { UserFacingError } from "./errors.ts";
import { type Input, readChoice, readId } from "./fields.ts";
import { loadMovementsSince } from "./finance-insights.ts";
import type { Context } from "./candidates.ts";
import { addDaysToDate } from "./madrid-time.ts";
import { insertOwned, listOwned, type OwnedTable } from "./owned.ts";

/** El banco asienta algunos cargos de tarjeta varios días después de la compra. */
export const MATCH_DAYS = 3;
/** Se revisa lo reciente: más atrás ya se habrá notado, y la lista no debe crecer sin fin. */
export const REVIEW_DAYS = 60;
const MAX_PAIRS = 30;
const DECISIONS = ["link", "unlink", "dismiss"] as const;
const COLUMNS = "id,booking_date,amount,currency,description,account_uid,transaction_key,duplicate_of";

export interface ReviewExpense {
  id: number;
  booking_date: string;
  amount: number | string;
  currency: string;
  description: string;
  account_uid: string;
  transaction_key: string;
  duplicate_of: number | null;
}
export interface DuplicatePair {
  manual: ReviewExpense;
  bank: ReviewExpense;
}
interface Dismissal {
  id: number;
  manual_id: number;
  bank_id: number;
}
const DISMISSALS: OwnedTable<Dismissal> = {
  table: "expense_duplicate_dismissals",
  columns: "id,manual_id,bank_id",
  what: "las parejas descartadas",
};

/**
 * Lo que el usuario escribe («manual|…») o cuenta al asistente («op|…»). Los gastos del coche en efectivo
 * («vehicle|…») no tienen otra mitad en el banco, así que no se proponen.
 */
export const isHandwritten = (row: ReviewExpense) =>
  row.account_uid === "manual" && /^(manual|op)\|/.test(row.transaction_key);

const cents = (amount: number | string) => Math.round(Number(amount) * 100);
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** Lo único que exige enlazarlos; lo demás (el comercio, el concepto) lo juzga el usuario viendo la pareja. */
export function looksLikeSameExpense(manual: ReviewExpense, bank: ReviewExpense): boolean {
  return isHandwritten(manual) && bank.account_uid !== "manual" && manual.currency === bank.currency &&
    cents(manual.amount) === cents(bank.amount) && daysApart(manual.booking_date, bank.booking_date) <= MATCH_DAYS;
}

/** Parejas por revisar: sin enlazar, sin descartar y con el gasto del banco libre. Las más recientes primero. */
export function findDuplicatePairs(expenses: ReviewExpense[], dismissals: Dismissal[]): DuplicatePair[] {
  const dismissed = new Set(dismissals.map(({ manual_id, bank_id }) => `${manual_id}:${bank_id}`));
  const takenBanks = new Set(expenses.flatMap((row) => row.duplicate_of === null ? [] : [row.duplicate_of]));
  const manuals = expenses.filter((row) => isHandwritten(row) && row.duplicate_of === null);
  const banks = expenses.filter((row) => row.account_uid !== "manual" && !takenBanks.has(row.id));
  return manuals.flatMap((manual) =>
    banks.filter((bank) => looksLikeSameExpense(manual, bank) && !dismissed.has(`${manual.id}:${bank.id}`))
      .map((bank) => ({ manual, bank }))
  ).sort((a, b) => b.manual.booking_date.localeCompare(a.manual.booking_date) || b.manual.id - a.manual.id)
    .slice(0, MAX_PAIRS);
}

/** Las parejas ya enlazadas, para poder deshacerlas. */
export function linkedPairs(expenses: ReviewExpense[]): DuplicatePair[] {
  const byId = new Map(expenses.map((row) => [row.id, row]));
  return expenses.flatMap((manual) => {
    const bank = manual.duplicate_of === null ? undefined : byId.get(manual.duplicate_of);
    return bank ? [{ manual, bank }] : [];
  }).sort((a, b) => b.manual.booking_date.localeCompare(a.manual.booking_date)).slice(0, MAX_PAIRS);
}

const toPair = ({ manual, bank }: DuplicatePair) => ({
  manual: summary(manual),
  bank: summary(bank),
  isSameDay: manual.booking_date === bank.booking_date,
});
const summary = ({ id, booking_date, amount, description }: ReviewExpense) => ({
  id,
  booking_date,
  amount: Number(amount),
  description,
});

/** El bank puede estar ya enlazado a un gasto de antes de la ventana: se carga también ese lado. */
async function loadWindow({ db, today }: Context): Promise<ReviewExpense[]> {
  const from = addDaysToDate(today, -REVIEW_DAYS);
  return await loadMovementsSince(db, "expenses", COLUMNS, from, { includeLinked: true }) as unknown as ReviewExpense[];
}

export async function loadDuplicateReview(context: Context) {
  const [expenses, dismissals] = await Promise.all([
    loadWindow(context),
    listOwned(context.db, context.ownerId, DISMISSALS),
  ]);
  return {
    pairs: findDuplicatePairs(expenses, dismissals).map(toPair),
    linked: linkedPairs(expenses).map(toPair),
    days: REVIEW_DAYS,
  };
}

async function loadPair({ db }: Context, input: Input): Promise<DuplicatePair> {
  const ids = [readId(input.manual_id), readId(input.bank_id)];
  const { data, error } = await db.from("expenses").select(COLUMNS).in("id", ids);
  if (error) throw new Error(`No se pudieron leer los gastos: ${error.message}`);
  const rows = (data ?? []) as ReviewExpense[];
  const manual = rows.find((row) => row.id === ids[0]), bank = rows.find((row) => row.id === ids[1]);
  if (!manual || !bank) throw new UserFacingError("Uno de los gastos ya no existe. Actualiza la página.");
  return { manual, bank };
}

/** Una deuda, un pedido o un gasto del coche pueden apuntar a este gasto: enlazarlo los dejaría apuntando a algo oculto. */
async function assertNothingPointsTo({ db }: Context, expenseId: number): Promise<void> {
  for (
    const [table, what] of [["debts", "una deuda"], ["orders", "un pedido"], ["vehicle_entries", "un gasto del coche"]]
  ) {
    const { count, error } = await db.from(table).select("id", { count: "exact", head: true }).eq(
      "expense_id",
      expenseId,
    );
    if (error) throw new Error(`No se pudo comprobar si el gasto está en ${what}: ${error.message}`);
    if (count) {
      throw new UserFacingError(`Ese gasto está asociado a ${what}. Revisa primero esa asociación.`);
    }
  }
}

async function link(context: Context, { manual, bank }: DuplicatePair): Promise<void> {
  // Se vuelve a comprobar en el servidor: lo que llega del navegador es solo una petición.
  if (!looksLikeSameExpense(manual, bank)) {
    throw new UserFacingError("Esos dos gastos no coinciden en importe y fechas cercanas.");
  }
  await assertNothingPointsTo(context, manual.id);
  const { data, error } = await context.db.from("expenses").update({ duplicate_of: bank.id }).eq("id", manual.id)
    .is("duplicate_of", null).select("id");
  // 23505: el gasto del banco ya es la otra mitad de otro apuntado a mano.
  if (error?.code === "23505") {
    throw new UserFacingError("Ese gasto del banco ya está enlazado con otro apuntado a mano.");
  }
  if (error) throw new Error(`No se pudo enlazar el gasto: ${error.message}`);
  if (!data?.length) throw new UserFacingError("Ese gasto ya estaba enlazado. Actualiza la página.");
}

async function unlink({ db }: Context, { manual, bank }: DuplicatePair): Promise<void> {
  const { data, error } = await db.from("expenses").update({ duplicate_of: null }).eq("id", manual.id)
    .eq("duplicate_of", bank.id).select("id");
  if (error) throw new Error(`No se pudo deshacer el enlace: ${error.message}`);
  if (!data?.length) throw new UserFacingError("Ese enlace ya estaba deshecho. Actualiza la página.");
}

async function dismiss(context: Context, { manual, bank }: DuplicatePair): Promise<void> {
  const existing = await listOwned(context.db, context.ownerId, DISMISSALS, { manual_id: manual.id, bank_id: bank.id });
  if (!existing.length) {
    await insertOwned(context.db, context.ownerId, DISMISSALS, { manual_id: manual.id, bank_id: bank.id });
  }
}

export async function writeDuplicateDecision(context: Context, input: Input): Promise<void> {
  const decision = readChoice(input.decision, DECISIONS, "qué hacer con la pareja");
  const pair = await loadPair(context, input);
  if (decision === "link") return await link(context, pair);
  if (decision === "unlink") return await unlink(context, pair);
  return await dismiss(context, pair);
}
