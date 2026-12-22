// Gastos e ingresos apuntados a mano desde el botón «Añadir» del panel (los que no pasan por el banco).
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { UserFacingError } from "./errors.ts";
import { EXPENSE_CATEGORIES } from "./expenses.ts";
import { addDaysToDate } from "./madrid-time.ts";

const MAX_AMOUNT = 100_000;
const MAX_DESCRIPTION = 200;
// Lo bastante para apuntar algo olvidado; más atrás seguramente es un error al escribir la fecha.
const MAX_DAYS_BACK = 365;

/** Formato que el modelo debe devolver cuando cuenta un gasto o un ingreso suelto (ver message-intent.ts). */
export const ENTRY_INTENT_FORMAT =
  "Contar un gasto o un ingreso que no sea de energéticas ni de tabaco («he gastado 15 € en comer», «me han dado 20 €»): " +
  '{"intent": "entry", "type": "expense" o "income", "amount": 15, "description": "Comer", "category": ' +
  `"Restaurantes", "date": "YYYY-MM-DD" o null}. category, solo en gastos: ${
    EXPENSE_CATEGORIES.join(", ")
  }. Si no dice ` +
  "el importe, amount es null: no lo inventes. date es null si no dice cuándo.";

export interface ManualEntry {
  amount: number;
  description: string;
  date: string;
  // Solo en los gastos.
  category?: string;
}

function validAmount(raw: unknown): number {
  const amount = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) {
    throw new UserFacingError("Escribe un importe mayor que 0, por ejemplo 12,50.");
  }
  return Math.round(amount * 100) / 100;
}

function validDate(raw: unknown, today: string): string {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T12:00:00Z`))) {
    throw new UserFacingError("Fecha no válida.");
  }
  if (raw > today) throw new UserFacingError("La fecha no puede ser futura.");
  if (raw < addDaysToDate(today, -MAX_DAYS_BACK)) throw new UserFacingError("La fecha es de hace más de un año.");
  return raw;
}

export function parseManualEntry(raw: Record<string, unknown>, kind: "expense" | "income", today: string): ManualEntry {
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  if (!description || description.length > MAX_DESCRIPTION) {
    throw new UserFacingError(`Escribe una descripción de hasta ${MAX_DESCRIPTION} caracteres.`);
  }
  const entry: ManualEntry = { amount: validAmount(raw.amount), description, date: validDate(raw.date, today) };
  if (kind === "income") return entry;
  if (typeof raw.category !== "string" || !EXPENSE_CATEGORIES.includes(raw.category)) {
    throw new UserFacingError("Elige una categoría.");
  }
  return { ...entry, category: raw.category };
}

export async function saveManualEntry(
  db: SupabaseClient,
  kind: "expense" | "income",
  entry: ManualEntry,
  // Sin cuenta del banco: la clave solo tiene que ser única para no chocar con los movimientos importados.
  transactionKey = `manual|${crypto.randomUUID()}`,
): Promise<void> {
  const { error } = await db.from(kind === "expense" ? "expenses" : "incomes").insert({
    account_uid: "manual",
    transaction_key: transactionKey,
    booking_date: entry.date,
    amount: entry.amount,
    currency: "EUR",
    description: entry.description,
    ...(entry.category ? { category: entry.category } : {}),
  });
  if (error) throw new Error(`No se pudo apuntar el ${kind === "expense" ? "gasto" : "ingreso"}: ${error.message}`);
}
