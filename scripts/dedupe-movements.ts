// Busca los gastos e ingresos que se importaron dos veces porque el banco cambió el formato de la descripción
// («CONCEPTO:» frente a «CONCEPTO») y movió la fecha uno o dos días. Por defecto solo enseña lo que borraría.
//
// Uso:
//   SUPABASE_URL=… SUPABASE_SECRET_KEY=… deno run --allow-env --allow-net scripts/dedupe-movements.ts
//   … scripts/dedupe-movements.ts --apply      (borra de verdad)
//
// Se queda con el primero que se importó. Las parejas con la descripción idéntica solo se cuentan: pueden ser dos
// pagos iguales de verdad. Un movimiento ligado a una deuda nunca se borra.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { isSameMovement } from "../supabase/functions/_shared/expenses.ts";

export interface MovementRow {
  id: number;
  account_uid: string;
  booking_date: string;
  amount: number;
  description: string;
  created_at: string;
}

export interface DuplicateReport {
  toDelete: { kept: MovementRow; duplicate: MovementRow }[];
  linkedToDebt: { kept: MovementRow; duplicate: MovementRow }[];
  sameDescriptionPairs: number;
}

const PAGE_SIZE = 1000;
const TABLES = [{ table: "expenses", debtColumn: "expense_id" }, {
  table: "incomes",
  debtColumn: "income_id",
}] as const;

/**
 * Primero se emparejan los de descripción distinta, que son los repetidos por el cambio de formato; después se cuentan
 * las parejas idénticas que quedan. Al revés, un pago repetido de verdad podría «gastar» la pareja del duplicado.
 */
export function findReformattedDuplicates(rows: MovementRow[], linkedIds: Set<number>): DuplicateReport {
  const byImportOrder = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  const report: DuplicateReport = { toDelete: [], linkedToDebt: [], sameDescriptionPairs: 0 };
  const duplicateIds = new Set<number>();
  for (const { kept, duplicate } of pairUp(byImportOrder, false)) {
    duplicateIds.add(duplicate.id);
    (linkedIds.has(duplicate.id) ? report.linkedToDebt : report.toDelete).push({ kept, duplicate });
  }
  report.sameDescriptionPairs = pairUp(byImportOrder.filter((row) => !duplicateIds.has(row.id)), true).length;
  return report;
}

/** Empareja cada movimiento con el primero anterior que sea el mismo y aún no tenga pareja. */
function pairUp(rows: MovementRow[], isSameDescription: boolean): { kept: MovementRow; duplicate: MovementRow }[] {
  const paired = new Set<number>();
  const pairs: { kept: MovementRow; duplicate: MovementRow }[] = [];
  rows.forEach((duplicate, index) => {
    const kept = rows.slice(0, index).find((earlier) =>
      !paired.has(earlier.id) && !paired.has(duplicate.id) &&
      (earlier.description === duplicate.description) === isSameDescription && isSameMovement(earlier, duplicate)
    );
    if (!kept) return;
    paired.add(kept.id).add(duplicate.id);
    pairs.push({ kept, duplicate });
  });
  return pairs;
}

async function loadAll<T>(db: SupabaseClient, table: string, columns: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0;; from += PAGE_SIZE) {
    const { data, error } = await db.from(table).select(columns).order("id").range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`No se pudo leer ${table}: ${error.message}`);
    rows.push(...(data as T[]));
    if (data.length < PAGE_SIZE) return rows;
  }
}

function describe(row: MovementRow): string {
  return `id ${row.id} (${row.booking_date}, ${Number(row.amount).toFixed(2)} €)`;
}

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Falta la variable de entorno ${name}.`);
  return value;
}

async function main(isApply: boolean): Promise<void> {
  const db = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false },
  });
  const debts = await loadAll<Record<string, number | null>>(db, "debts", "id,expense_id,income_id");
  for (const { table, debtColumn } of TABLES) {
    const rows = await loadAll<MovementRow>(db, table, "id,account_uid,booking_date,amount,description,created_at");
    const linkedIds = new Set(debts.map((debt) => debt[debtColumn]).filter((id): id is number => id !== null));
    const report = findReformattedDuplicates(rows, linkedIds);
    console.log(`\n${table}: ${isApply ? "borra" : "borraría"} ${report.toDelete.length}`);
    for (const { kept, duplicate } of report.toDelete) console.log(`  ${describe(duplicate)} repite ${describe(kept)}`);
    for (const { kept, duplicate } of report.linkedToDebt) {
      console.log(`  no se toca ${describe(duplicate)}, que repite ${describe(kept)}: está ligado a una deuda`);
    }
    console.log(`  parejas con la descripción idéntica (no se tocan): ${report.sameDescriptionPairs}`);
    if (!isApply || report.toDelete.length === 0) continue;
    const { error } = await db.from(table).delete().in("id", report.toDelete.map(({ duplicate }) => duplicate.id));
    if (error) throw new Error(`No se pudieron borrar los duplicados de ${table}: ${error.message}`);
  }
  if (!isApply) console.log("\nNo se ha borrado nada. Para borrar, vuelve a ejecutarlo con --apply.");
}

if (import.meta.main) await main(Deno.args.includes("--apply"));
