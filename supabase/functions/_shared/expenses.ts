import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { getActiveBankSession, hasBankConnections } from "./bank-connection.ts";
import { type BankTransaction, fetchTransactions } from "./enable-banking.ts";
import { askGroqForJson } from "./groq.ts";
import { madridDateDaysAgo } from "./madrid-time.ts";
import { knownCategoriesFor, loadMerchantCategories } from "./merchant-categories.ts";
import { loadOwnerId } from "./owner.ts";
import { sendTelegramMessage } from "./telegram.ts";

export const EXPENSE_CATEGORIES = [
  "Supermercado",
  "Restaurantes",
  "Transporte",
  "Hogar",
  "Suscripciones",
  "Ocio",
  "Salud",
  "Compras",
  "Otros",
];

// Los bancos tardan varios días en asentar algunos cargos; la ventana se solapa y los duplicados se descartan.
const IMPORT_WINDOW_DAYS = 7;
// El banco a veces devuelve un movimiento ya importado con otro formato («CONCEPTO:» frente a «CONCEPTO») y con la
// fecha movida uno o dos días: dentro de este margen se considera el mismo.
const SAME_MOVEMENT_MAX_DAYS = 2;
const MS_PER_DAY = 86_400_000;

export interface ExpenseCandidate {
  account_uid: string;
  booking_date: string;
  amount: number;
  currency: string;
  description: string;
}

export interface NewExpense extends ExpenseCandidate {
  transaction_key: string;
}

export interface StoredExpense {
  booking_date: string;
  amount: number;
  description: string;
  category: string;
}

const CARD_NUMBER_PATTERN = /\b\d{13,19}\b/g;

/** Deja solo los 4 últimos dígitos de un número de tarjeta para no guardarlo ni enviarlo a Groq ni a Telegram. */
export function maskCardNumbers(text: string): string {
  return text.replace(CARD_NUMBER_PATTERN, (cardNumber) => `****${cardNumber.slice(-4)}`);
}

/** `counterparty` es quien cobra en un gasto o quien paga en un ingreso. */
function toCandidate(
  transaction: BankTransaction,
  accountUid: string,
  counterparty: string | null | undefined,
): ExpenseCandidate {
  const bookingDate = transaction.booking_date ?? transaction.value_date ?? transaction.transaction_date;
  if (!bookingDate) throw new Error(`Movimiento sin fecha: ${JSON.stringify(transaction)}`);
  const description = counterparty || transaction.remittance_information?.join(" ") || "Sin descripción";
  return {
    account_uid: accountUid,
    booking_date: bookingDate,
    amount: Math.abs(Number(transaction.transaction_amount.amount)),
    currency: transaction.transaction_amount.currency,
    description: maskCardNumbers(description),
  };
}

/** Convierte un movimiento del banco en gasto. Ingresos y movimientos sin asentar se ignoran. */
export function toExpenseCandidate(transaction: BankTransaction, accountUid: string): ExpenseCandidate | null {
  if (transaction.status !== "BOOK" || transaction.credit_debit_indicator !== "DBIT") return null;
  return toCandidate(transaction, accountUid, transaction.creditor?.name);
}

/** Convierte un movimiento del banco en ingreso, para el balance. Cargos y movimientos sin asentar se ignoran. */
export function toIncomeCandidate(transaction: BankTransaction, accountUid: string): ExpenseCandidate | null {
  if (transaction.status !== "BOOK" || transaction.credit_debit_indicator !== "CRDT") return null;
  return toCandidate(transaction, accountUid, transaction.debtor?.name);
}

/**
 * Santander identifica cada movimiento por su posición en el día, que puede cambiar entre consultas.
 * La clave se construye con los datos del gasto y su número de orden entre gastos idénticos del mismo día:
 * los idénticos son intercambiables, así que el orden en que los devuelva el banco no importa.
 */
export function assignTransactionKeys(candidates: ExpenseCandidate[]): NewExpense[] {
  const occurrences = new Map<string, number>();
  return candidates.map((candidate) => {
    const fingerprint = [candidate.account_uid, candidate.booking_date, candidate.amount, candidate.description]
      .join("|");
    const occurrence = (occurrences.get(fingerprint) ?? 0) + 1;
    occurrences.set(fingerprint, occurrence);
    return { ...candidate, transaction_key: `${fingerprint}|${occurrence}` };
  });
}

export function buildCategorizationPrompt(): string {
  return [
    `Clasifica cada gasto bancario en una de estas categorías: ${EXPENSE_CATEGORIES.join(", ")}.`,
    "Recibirás una lista JSON de gastos con su descripción e importe.",
    'Responde solo con JSON {"categories": [...]}: una categoría por gasto, en el mismo orden.',
  ].join("\n");
}

/** Una categoría fuera de la lista se guarda como "Otros" para que el resumen agrupe siempre igual. */
export function parseCategories(raw: unknown, expectedCount: number): string[] {
  const categories = (raw as { categories?: unknown } | null)?.categories;
  if (!Array.isArray(categories) || categories.length !== expectedCount) {
    throw new Error(`Groq no devolvió una categoría por gasto (esperaba ${expectedCount}).`);
  }
  return categories.map((category) => EXPENSE_CATEGORIES.includes(category) ? category : "Otros");
}

async function categorizeExpenses(expenses: NewExpense[]): Promise<string[]> {
  const items = expenses.map((expense) => ({ descripcion: expense.description, importe: expense.amount }));
  const raw = await askGroqForJson(buildCategorizationPrompt(), JSON.stringify(items));
  return parseCategories(raw, expenses.length);
}

/** Lo que el usuario ya corrigió para un comercio manda; el modelo solo clasifica el resto (y no se le llama si no hay). */
async function categorizeWithMemory(db: SupabaseClient, expenses: NewExpense[]): Promise<string[]> {
  const known = knownCategoriesFor(
    expenses.map((expense) => expense.description),
    await loadMerchantCategories(db, await loadOwnerId(db)),
  );
  const unknownExpenses = expenses.filter((_, index) => known[index] === null);
  const asked = unknownExpenses.length > 0 ? await categorizeExpenses(unknownExpenses) : [];
  let nextAsked = 0;
  return known.map((category) => category ?? asked[nextAsked++]);
}

/** Mayúsculas, sin acentos, signos ni espacios repetidos: «CONCEPTO: Cena» y «CONCEPTO Cena» quedan iguales. */
export function normalizeDescription(description: string): string {
  return description.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
}

export type StoredMovement = Pick<
  NewExpense,
  "transaction_key" | "account_uid" | "booking_date" | "amount" | "description"
>;

type ComparableMovement = Pick<ExpenseCandidate, "account_uid" | "booking_date" | "amount" | "description">;

/** Mismo movimiento aunque el banco haya cambiado el formato de la descripción o movido la fecha un par de días. */
export function isSameMovement(candidate: ComparableMovement, stored: ComparableMovement): boolean {
  const dayGap = Math.abs(Date.parse(candidate.booking_date) - Date.parse(stored.booking_date)) / MS_PER_DAY;
  return candidate.account_uid === stored.account_uid && Number(candidate.amount) === Number(stored.amount) &&
    dayGap <= SAME_MOVEMENT_MAX_DAYS &&
    normalizeDescription(candidate.description) === normalizeDescription(stored.description);
}

/**
 * Los movimientos que no estaban guardados. Primero se casan por clave exacta; los que no casan se comparan, uno a
 * uno, con los guardados que tampoco han casado. Así dos Bizums iguales de verdad (los dos llegan del banco con su
 * clave) se guardan los dos, y uno que solo ha cambiado de formato o de fecha no se repite.
 */
export function selectNewMovements(candidates: NewExpense[], stored: StoredMovement[]): NewExpense[] {
  const candidateKeys = new Set(candidates.map((candidate) => candidate.transaction_key));
  const storedKeys = new Set(stored.map((movement) => movement.transaction_key));
  const unmatchedStored = stored.filter((movement) => !candidateKeys.has(movement.transaction_key));
  return candidates.filter((candidate) => {
    if (storedKeys.has(candidate.transaction_key)) return false;
    const index = unmatchedStored.findIndex((movement) => isSameMovement(candidate, movement));
    if (index === -1) return true;
    unmatchedStored.splice(index, 1);
    return false;
  });
}

async function excludeAlreadyImported(
  db: SupabaseClient,
  table: "expenses" | "incomes",
  movements: NewExpense[],
  dateFrom: string,
): Promise<NewExpense[]> {
  if (movements.length === 0) return [];
  const { data, error } = await db.from(table)
    .select("transaction_key,account_uid,booking_date,amount,description")
    .gte("booking_date", dateFrom);
  if (error) throw new Error(`No se pudieron comprobar los movimientos ya importados: ${error.message}`);
  return selectNewMovements(movements, data);
}

function countStatuses(transactions: BankTransaction[]): string {
  const counts = new Map<string, number>();
  for (const { status } of transactions) counts.set(status, (counts.get(status) ?? 0) + 1);
  return [...counts].map(([status, count]) => `${status} ${count}`).join(", ") || "ninguno";
}

/** Gastos e ingresos de los mismos movimientos. Los ingresos tienen la misma forma que los gastos, sin categoría. */
async function fetchCandidates(
  accountUids: string[],
  dateFrom: string,
): Promise<{ expenses: NewExpense[]; incomes: NewExpense[] }> {
  const expenses: ExpenseCandidate[] = [];
  const incomes: ExpenseCandidate[] = [];
  for (const accountUid of accountUids) {
    const transactions = await fetchTransactions(accountUid, dateFrom);
    // Para saber si el banco manda los cargos pendientes (PDNG), con los que se podría calcular el saldo disponible.
    console.log(`Estados de los movimientos del banco: ${countStatuses(transactions)}`);
    for (const transaction of transactions) {
      const expense = toExpenseCandidate(transaction, accountUid);
      if (expense) expenses.push(expense);
      const income = toIncomeCandidate(transaction, accountUid);
      if (income) incomes.push(income);
    }
  }
  return { expenses: assignTransactionKeys(expenses), incomes: assignTransactionKeys(incomes) };
}

async function saveIncomes(db: SupabaseClient, incomes: NewExpense[], dateFrom: string): Promise<void> {
  const newIncomes = await excludeAlreadyImported(db, "incomes", incomes, dateFrom);
  if (newIncomes.length === 0) return;
  const { error } = await db.from("incomes").upsert(newIncomes, {
    onConflict: "transaction_key",
    ignoreDuplicates: true,
  });
  if (error) throw new Error(`No se pudieron guardar los ingresos: ${error.message}`);
}

/** Importa los gastos recientes del banco (y los ingresos, para el balance) y devuelve cuántos gastos eran nuevos. */
export async function importRecentExpenses(db: SupabaseClient, now: Date): Promise<number> {
  const session = await getActiveBankSession(db, now);
  if (!session) {
    // Sin conexiones guardadas (nunca conectado o desconectado con /desconectar_banco) no hay nada de qué avisar.
    // Si las hay pero han caducado, sí: hay que volver a conectar.
    if (!(await hasBankConnections(db))) return 0;
    throw new Error("No hay ninguna conexión con el banco activa. Conéctalo con /conectar_banco.");
  }
  const dateFrom = madridDateDaysAgo(now, IMPORT_WINDOW_DAYS);
  const { expenses, incomes } = await fetchCandidates(session.accountUids, dateFrom);
  await saveIncomes(db, incomes, dateFrom);
  const newExpenses = await excludeAlreadyImported(db, "expenses", expenses, dateFrom);
  if (newExpenses.length === 0) return 0;

  const categories = await categorizeWithMemory(db, newExpenses);
  const { error } = await db.from("expenses").upsert(
    newExpenses.map((expense, index) => ({ ...expense, category: categories[index] })),
    { onConflict: "transaction_key", ignoreDuplicates: true },
  );
  if (error) throw new Error(`No se pudieron guardar los gastos: ${error.message}`);
  return newExpenses.length;
}

// La cuenta es en euros; si algún día hay varias divisas, el total habría que separarlo por divisa.
export const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

export function totalAmount(expenses: StoredExpense[]): number {
  return expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
}

export function categoryTotalLines(expenses: StoredExpense[]): string[] {
  const totalsByCategory = new Map<string, number>();
  for (const expense of expenses) {
    totalsByCategory.set(expense.category, (totalsByCategory.get(expense.category) ?? 0) + Number(expense.amount));
  }
  return [...totalsByCategory.entries()]
    .sort(([, first], [, second]) => second - first)
    .map(([category, amount]) => `• ${category}: ${euros.format(amount)}`);
}

export function expenseLine(expense: StoredExpense): string {
  return `• ${expense.description}: ${euros.format(Number(expense.amount))} (${expense.booking_date})`;
}

export function buildWeeklySummary(expenses: StoredExpense[]): string {
  if (expenses.length === 0) return "Resumen semanal: no hay gastos en los últimos 7 días.";
  const largestLines = [...expenses]
    .sort((first, second) => Number(second.amount) - Number(first.amount))
    .slice(0, 3)
    .map(expenseLine);
  return [
    `Resumen semanal: ${euros.format(totalAmount(expenses))} en ${expenses.length} gastos.`,
    "",
    "Por categoría:",
    ...categoryTotalLines(expenses),
    "",
    "Gastos más grandes:",
    ...largestLines,
  ].join("\n");
}

export async function sendWeeklySummary(db: SupabaseClient, now: Date): Promise<void> {
  const { data, error } = await db.from("expenses")
    .select("booking_date, amount, description, category")
    .is("duplicate_of", null)
    .gte("booking_date", madridDateDaysAgo(now, 6));
  if (error) throw new Error(`No se pudieron leer los gastos de la semana: ${error.message}`);
  await sendTelegramMessage(buildWeeklySummary(data));
}
