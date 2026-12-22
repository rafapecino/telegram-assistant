import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import {
  categoryTotalLines,
  euros,
  EXPENSE_CATEGORIES,
  expenseLine,
  type StoredExpense,
  totalAmount,
} from "./expenses.ts";
import { askGroqForJson } from "./groq.ts";
import { energyDrinkCans, isTobaccoShop } from "../../../frontend/src/spending.ts";

/** Formato que el modelo debe devolver cuando el mensaje pregunta por los gastos (ver message-intent.ts). */
export const EXPENSES_QUERY_INTENT_FORMAT =
  'Pregunta por sus gastos: {"intent": "expenses_query", "date_from": "YYYY-MM-DD", "date_to": "YYYY-MM-DD", ' +
  `"category": una de ${JSON.stringify(EXPENSE_CATEGORIES)} o null, "place": "<sitio>" o null}. ` +
  "Sin periodo indicado, los últimos 7 días hasta hoy, salvo si pregunta por un sitio concreto (place): entonces " +
  'desde el día 1 de este mes hasta hoy. "Esta semana" empieza el lunes; "este mes", el día 1. ' +
  "category es null si no pregunta por una categoría concreta. place es el nombre del comercio o sitio si pregunta " +
  'por uno concreto ("¿cuánto he gastado en Mercadona?" → "Mercadona"; tabaco o estancos → "tabaco"), con ' +
  "category null; si no, null.";

const MAX_PLACE_LENGTH = 50;

/** Lo que el panel analiza aparte de las categorías del banco; se detecta igual que en el panel (spending.ts). */
export type SpendingTopic = "tabaco" | "energéticas";

function isTobacco(text: string): boolean {
  return /tabac|estanc|cigarr/i.test(text);
}

function isEnergyDrink(text: string): boolean {
  return /energ[ée]tic|\blatas?\b|monster|red ?bull/i.test(text);
}

/**
 * El modelo a veces convierte «tabaco» en otra categoría (Compras). Si el mensaje nombra el tabaco o las energéticas,
 * manda el mensaje: se busca ese tema y no la categoría que haya elegido.
 */
export function withTopicFromText(query: ExpenseQuery, text: string): ExpenseQuery {
  const topic: SpendingTopic | null = isTobacco(text) ? "tabaco" : isEnergyDrink(text) ? "energéticas" : null;
  return topic ? { dateFrom: query.dateFrom, dateTo: query.dateTo, category: null, topic } : query;
}

function isAboutTopic(expense: StoredExpense, topic: SpendingTopic): boolean {
  return topic === "tabaco" ? isTobaccoShop(expense.description) : energyDrinkCans(expense) > 0;
}

// Telegram corta los mensajes de más de 4096 caracteres.
const MAX_LISTED_EXPENSES = 20;

export interface ExpenseQuery {
  dateFrom: string;
  dateTo: string;
  category: string | null;
  /** Comercio o sitio: solo los movimientos cuya descripción lo contiene. */
  place?: string;
  topic?: SpendingTopic;
}

export type ExpenseQueryRequest =
  | { kind: "expenses_query"; query: ExpenseQuery }
  | { kind: "invalid"; message: string };

export function isCalendarDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
}

/** Valida la respuesta del modelo antes de consultar la base de datos. */
export function parseExpenseQuery(raw: unknown): ExpenseQueryRequest {
  const candidate = raw as { date_from?: unknown; date_to?: unknown; category?: unknown; place?: unknown } | null;
  const dateFrom = candidate?.date_from;
  const dateTo = candidate?.date_to;
  if (!isCalendarDate(dateFrom) || !isCalendarDate(dateTo) || dateFrom > dateTo) {
    return { kind: "invalid", message: "No he entendido de qué fechas quieres ver los gastos." };
  }
  const category = candidate?.category ?? null;
  if (category !== null && !EXPENSE_CATEGORIES.includes(String(category))) {
    return {
      kind: "invalid",
      message: `No conozco la categoría "${category}". Las que uso son: ${EXPENSE_CATEGORIES.join(", ")}.`,
    };
  }
  // Los comodines de LIKE (% y _) se quitan para que el sitio se busque tal cual.
  const place = typeof candidate?.place === "string"
    ? candidate.place.replace(/[%_,()]/g, " ").trim().slice(0, MAX_PLACE_LENGTH)
    : "";
  if (place && isTobacco(place)) {
    return { kind: "expenses_query", query: { dateFrom, dateTo, category: null, topic: "tabaco" } };
  }
  if (place) return { kind: "expenses_query", query: { dateFrom, dateTo, category: null, place } };
  return { kind: "expenses_query", query: { dateFrom, dateTo, category: category as string | null } };
}

export async function findExpenses(db: SupabaseClient, query: ExpenseQuery): Promise<StoredExpense[]> {
  let request = db.from("expenses")
    .select("booking_date, amount, description, category")
    .gte("booking_date", query.dateFrom)
    .lte("booking_date", query.dateTo)
    .order("booking_date", { ascending: false });
  if (query.category) request = request.eq("category", query.category);
  if (query.place) request = request.ilike("description", `%${query.place}%`);
  const { data, error } = await request;
  if (error) throw new Error(`No se pudieron leer los gastos: ${error.message}`);
  const topic = query.topic;
  return topic ? data.filter((expense) => isAboutTopic(expense, topic)) : data;
}

function formatDate(date: string): string {
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00Z`));
}

export function describePeriod(query: ExpenseQuery): string {
  const period = query.dateFrom === query.dateTo
    ? `del ${formatDate(query.dateFrom)}`
    : `del ${formatDate(query.dateFrom)} al ${formatDate(query.dateTo)}`;
  const where = query.topic ?? query.place ?? query.category;
  return where ? `${period} en ${where}` : period;
}

// Basta para los comercios distintos de varios meses, y así la petición a Groq no crece sin límite.
const MAX_BANK_NAMES = 200;

/** Índices válidos de la respuesta de Groq; lo demás se ignora. */
export function parseBankNameMatches(raw: unknown, count: number): number[] {
  const matches = (raw as { matches?: unknown } | null)?.matches;
  if (!Array.isArray(matches)) throw new Error("Groq no devolvió qué comercios son.");
  return matches.filter((index): index is number => Number.isInteger(index) && index >= 0 && index < count);
}

/** Groq relaciona el sitio que nombra Rafa con cómo lo escribe el banco. */
async function matchBankNames(place: string, bankNames: string[]): Promise<string[]> {
  const raw = await askGroqForJson(
    "Relacionas el sitio que nombra una persona con las descripciones de los movimientos de su banco. Cuentan los " +
      'diminutivos ("cabañita" → "LA CABAÑA"), los apodos y abreviaturas ("el Merca" → "MERCADONA") y el nombre ' +
      "comercial frente a la razón social. No elijas otros comercios solo porque se parezcan las letras o sean del " +
      'mismo tipo. Responde solo con JSON {"matches": [números de las descripciones que son ese sitio]}, o ' +
      '{"matches": []} si ninguna lo es.',
    `Sitio: ${place}\nDescripciones:\n${bankNames.map((name, index) => `${index}. ${name}`).join("\n")}`,
  );
  return parseBankNameMatches(raw, bankNames.length).map((index) => bankNames[index]);
}

/**
 * Los gastos del sitio por el que pregunta. Primero se busca tal cual; si no aparece («cabañita» frente a
 * «LA CABAÑA»), Groq elige entre los comercios del periodo. `bankNames` dice cuáles eligió, para enseñarlo.
 */
export async function searchExpenses(
  db: SupabaseClient,
  query: ExpenseQuery,
): Promise<{ expenses: StoredExpense[]; bankNames: string[] }> {
  const exact = await findExpenses(db, query);
  if (exact.length > 0 || !query.place) return { expenses: exact, bankNames: [] };
  const period = await findExpenses(db, { ...query, place: undefined });
  const candidates = [...new Set(period.map((expense) => expense.description))].slice(0, MAX_BANK_NAMES);
  if (candidates.length === 0) return { expenses: [], bankNames: [] };
  const bankNames = await matchBankNames(query.place, candidates);
  return { expenses: period.filter((expense) => bankNames.includes(expense.description)), bankNames };
}

/** Recibe los gastos ordenados del más reciente al más antiguo, como los devuelve findExpenses. */
export function formatExpenseReport(expenses: StoredExpense[], query: ExpenseQuery, bankNames: string[] = []): string {
  const period = describePeriod(query);
  if (expenses.length === 0) return `No tienes gastos ${period}.`;
  const count = expenses.length === 1 ? "1 gasto" : `${expenses.length} gastos`;
  const lines = [`Gastos ${period}: ${euros.format(totalAmount(expenses))} en ${count}.`];
  if (bankNames.length > 0) lines.push(`En el banco aparece como ${bankNames.map((name) => `«${name}»`).join(", ")}.`);
  if (!query.category && !query.place && !query.topic) {
    lines.push("", "Por categoría:", ...categoryTotalLines(expenses));
  }
  lines.push("", "Detalle:", ...expenses.slice(0, MAX_LISTED_EXPENSES).map(expenseLine));
  if (expenses.length > MAX_LISTED_EXPENSES) lines.push(`… y ${expenses.length - MAX_LISTED_EXPENSES} más.`);
  return lines.join("\n");
}
