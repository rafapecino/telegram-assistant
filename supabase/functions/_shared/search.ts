// Búsqueda de movimientos (Finanzas) y búsqueda global del panel: recordatorios, eventos, cumpleaños, hábitos,
// compra y movimientos.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { type CalendarEvent, CalendarNotConnectedError, listEvents } from "./calendar.ts";
import { UserFacingError } from "./errors.ts";
import { EXPENSE_CATEGORIES } from "./expenses.ts";
import { addDaysToDate } from "./madrid-time.ts";

const MAX_QUERY = 100;
const MAX_RANGE_DAYS = 731;
export const INCOME_CATEGORY = "Ingresos";

export interface MovementFilters {
  text: string;
  category: string;
  from: string | null;
  to: string | null;
}

export interface Movement {
  kind: "expense" | "income";
  id: number;
  booking_date: string;
  description: string;
  amount: number;
  category: string;
}

/** Cada letra con su familia de acentos: «camion» encuentra «camión» y «ano», «año». */
const ACCENT_FAMILIES: Record<string, string> = {
  a: "aáàâäãå",
  c: "cç",
  e: "eéèêë",
  i: "iíìîï",
  n: "nñ",
  o: "oóòôöõ",
  u: "uúùûü",
};

/**
 * Expresión regular (para `imatch`) que ignora mayúsculas y acentos. `ilike` no sirve: distingue «camión» de
 * «camion». Los caracteres especiales de las expresiones regulares se buscan tal cual.
 */
export function accentInsensitivePattern(text: string): string {
  return [...foldText(text)]
    .map((character) =>
      ACCENT_FAMILIES[character] ? `[${ACCENT_FAMILIES[character]}]` : character.replace(/[\\^$.|?*+()[\]{}]/g, "\\$&")
    )
    .join("");
}

function validText(raw: string | null): string {
  const text = (raw ?? "").trim();
  if (text.length > MAX_QUERY) throw new UserFacingError(`Busca con un texto de hasta ${MAX_QUERY} caracteres.`);
  return text;
}

function validDate(raw: string | null, name: string): string | null {
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T12:00:00Z`))) {
    throw new UserFacingError(`La fecha «${name}» no es válida.`);
  }
  return raw;
}

export function parseMovementFilters(params: URLSearchParams): MovementFilters {
  const category = (params.get("category") ?? "").trim();
  if (category && category !== INCOME_CATEGORY && !EXPENSE_CATEGORIES.includes(category)) {
    throw new UserFacingError("Categoría no válida.");
  }
  const from = validDate(params.get("from"), "desde"), to = validDate(params.get("to"), "hasta");
  if (from && to && from > to) throw new UserFacingError("La fecha «desde» es posterior a «hasta».");
  if (from && to && from < addDaysToDate(to, -MAX_RANGE_DAYS)) {
    throw new UserFacingError("Busca en un periodo de como mucho dos años.");
  }
  return { text: validText(params.get("q")), category, from, to };
}

type MovementQuery = ReturnType<ReturnType<SupabaseClient["from"]>["select"]>;

function applyFilters(query: MovementQuery, kind: Movement["kind"], filters: MovementFilters): MovementQuery {
  if (filters.text) query = query.filter("description", "imatch", accentInsensitivePattern(filters.text));
  // Un gasto apuntado a mano y enlazado con el del banco no cuenta dos veces (duplicate-expenses.ts).
  if (kind === "expense") query = query.is("duplicate_of", null);
  if (kind === "expense" && filters.category) query = query.eq("category", filters.category);
  if (filters.from) query = query.gte("booking_date", filters.from);
  if (filters.to) query = query.lte("booking_date", filters.to);
  return query;
}

function tableOf(kind: Movement["kind"]): string {
  return kind === "expense" ? "expenses" : "incomes";
}

async function searchTable(
  db: SupabaseClient,
  kind: Movement["kind"],
  filters: MovementFilters,
  limit: number,
): Promise<Movement[]> {
  const columns = kind === "expense"
    ? "id,booking_date,description,amount,category"
    : "id,booking_date,description,amount";
  const query = applyFilters(db.from(tableOf(kind)).select(columns), kind, filters);
  const { data, error } = await query.order("booking_date", { ascending: false }).limit(limit);
  if (error) throw new Error(`No se pudieron buscar los movimientos: ${error.message}`);
  return (data as unknown as Omit<Movement, "kind">[]).map((row) => ({
    ...row,
    kind,
    amount: Number(row.amount),
    category: kind === "expense" ? row.category : INCOME_CATEGORY,
  }));
}

/**
 * Gastos e ingresos que cumplen los filtros, los más recientes primero. La categoría Ingresos deja fuera los gastos.
 */
export async function searchMovements(db: SupabaseClient, filters: MovementFilters, limit = 300): Promise<Movement[]> {
  const isIncomeOnly = filters.category === INCOME_CATEGORY;
  const [expenses, incomes] = await Promise.all([
    isIncomeOnly ? [] : searchTable(db, "expense", filters, limit),
    filters.category && !isIncomeOnly ? [] : searchTable(db, "income", filters, limit),
  ]);
  return [...expenses, ...incomes].sort((a, b) => b.booking_date.localeCompare(a.booking_date)).slice(0, limit);
}

export interface MovementTotals {
  expense_count: number;
  income_count: number;
  spent: number;
  earned: number;
}

const TOTALS_PAGE_SIZE = 500;

/** Suma en céntimos, para que el total no arrastre errores de coma flotante. */
async function sumTable(
  db: SupabaseClient,
  kind: Movement["kind"],
  filters: MovementFilters,
): Promise<{ count: number; total: number }> {
  let cents = 0, received = 0;
  for (;;) {
    const query = applyFilters(db.from(tableOf(kind)).select("amount", { count: "exact" }), kind, filters);
    const { data, error, count } = await query.order("id").range(received, received + TOTALS_PAGE_SIZE - 1);
    if (error) throw new Error(`No se pudieron sumar los movimientos: ${error.message}`);
    const page = (data ?? []) as unknown as { amount: string | number }[];
    for (const row of page) cents += Math.round(Number(row.amount) * 100);
    received += page.length;
    // Se avanza por lo recibido y hasta el total: el servidor puede devolver menos filas por página de las pedidas.
    if (page.length === 0 || received >= (count ?? 0)) return { count: received, total: cents / 100 };
  }
}

/**
 * Totales de todo lo que cumple los filtros, sin el tope de la lista: los gastos y los ingresos de un periodo largo
 * pasan de 300 movimientos y la lista solo enseña los más recientes.
 */
export async function totalMovements(db: SupabaseClient, filters: MovementFilters): Promise<MovementTotals> {
  const isIncomeOnly = filters.category === INCOME_CATEGORY;
  const emptySum = { count: 0, total: 0 };
  const [expenses, incomes] = await Promise.all([
    isIncomeOnly ? emptySum : sumTable(db, "expense", filters),
    filters.category && !isIncomeOnly ? emptySum : sumTable(db, "income", filters),
  ]);
  return { expense_count: expenses.count, income_count: incomes.count, spent: expenses.total, earned: incomes.total };
}

const GLOBAL_LIMIT = 8;

export interface GlobalResults {
  reminders: { id: number; text: string; remind_at: string }[];
  events: CalendarEvent[];
  birthdays: { id: number; name: string; month: number; day: number }[];
  habits: { id: number; name: string }[];
  shopping: { id: number; text: string }[];
  notes: { id: number; text: string; created_at: string }[];
  movements: Movement[];
  // Si Google falla, se enseña lo demás y se avisa.
  eventsProblem?: string;
}

/**
 * Los recordatorios ya enviados no salen en su sección, así que tampoco aquí: se encontraba uno que luego no se
 * veía en ninguna parte.
 */
async function searchColumn<T>(
  db: SupabaseClient,
  table: string,
  columns: string,
  column: string,
  text: string,
  isUnsentOnly = false,
) {
  const request = db.from(table).select(columns).filter(column, "imatch", accentInsensitivePattern(text));
  const { data, error } = await (isUnsentOnly ? request.is("sent_at", null) : request).limit(GLOBAL_LIMIT);
  if (error) throw new Error(`No se pudo buscar en ${table}: ${error.message}`);
  return data as unknown as T[];
}

/** Minúsculas y sin acentos, para que «pablo» encuentre «Pablo» y «jose» encuentre «José». */
function foldText(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Google busca el texto también en la descripción y en los invitados: un evento sin «pablo» en el título salía al
 * buscar «pablo». Solo cuentan los que lo llevan en el título, que es lo que se ve en los resultados.
 */
async function searchEvents(db: SupabaseClient, text: string, today: string): Promise<CalendarEvent[]> {
  const events = await listEvents(db, addDaysToDate(today, -365), addDaysToDate(today, 365), text);
  return events.filter((event) => foldText(event.title).includes(foldText(text))).slice(0, GLOBAL_LIMIT);
}

export async function searchEverything(db: SupabaseClient, raw: string | null, today: string): Promise<GlobalResults> {
  const text = validText(raw);
  if (text.length < 2) throw new UserFacingError("Escribe al menos dos letras para buscar.");
  const [reminders, birthdays, habits, shopping, notes, movements, events] = await Promise.all([
    searchColumn<GlobalResults["reminders"][number]>(db, "reminders", "id,text,remind_at", "text", text, true),
    searchColumn<GlobalResults["birthdays"][number]>(db, "birthdays", "id,name,month,day", "name", text),
    searchColumn<GlobalResults["habits"][number]>(db, "habits", "id,name", "name", text),
    searchColumn<GlobalResults["shopping"][number]>(db, "shopping_items", "id,text", "text", text),
    searchColumn<GlobalResults["notes"][number]>(db, "notes", "id,text,created_at", "text", text),
    searchMovements(db, { text, category: "", from: null, to: null }, GLOBAL_LIMIT),
    searchEvents(db, text, today).then((found) => ({ found }), (error: unknown) => ({ error })),
  ]);
  const results: GlobalResults = { reminders, birthdays, habits, shopping, notes, movements, events: [] };
  if ("found" in events) results.events = events.found;
  else if (!(events.error instanceof CalendarNotConnectedError)) {
    console.error("No se pudo buscar en el calendario:", events.error);
    results.eventsProblem = "No he podido buscar en Google Calendar ahora mismo.";
  }
  return results;
}
