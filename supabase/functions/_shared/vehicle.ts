// El coche: kilómetros, combustible y mantenimiento, y lo que cuesta al mes. Cada anotación se une a un gasto de Finanzas y
// solo a uno: el que trae el banco o, si se pagó en efectivo, el que se apunta aquí.
import type { Context } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { euros } from "./expenses.ts";
import {
  type Input,
  readAmount,
  readChoice,
  readDate,
  readId,
  readInteger,
  readOptionalAmount,
  readOptionalText,
} from "./fields.ts";
import { loadMovementsSince } from "./finance-insights.ts";
import { addDaysToDate, describeDate } from "./madrid-time.ts";
import { parseManualEntry, saveManualEntry } from "./manual-entries.ts";
import type { Movement } from "./merchants.ts";
import { deleteOwned, findOwned, insertOwned, listOwned, type OwnedTable, updateOwned } from "./owned.ts";

const KINDS = ["fuel", "maintenance", "odometer"] as const;
/** El banco apunta el cargo el mismo día o unos pocos después. */
const CHARGE_DAYS = 5;
const MONTHS = 12;
const cents = (value: number) => Math.round(value * 100) / 100;

export interface VehicleEntry {
  id: number;
  kind: typeof KINDS[number];
  happened_on: string;
  odometer: number | null;
  liters: number | null;
  amount: number | null;
  description: string | null;
  expense_id: number | null;
}
const ENTRIES: OwnedTable<VehicleEntry> = {
  table: "vehicle_entries",
  columns: "id,kind,happened_on,odometer,liters,amount,description,expense_id",
  what: "lo del coche",
  order: "happened_on",
};

/** El único cargo del mismo importe en esos días. Con varios no se elige: quedaría unido al que no es. */
export function findVehicleCharge(entry: VehicleEntry, expenses: Movement[], used: Set<number>): Movement | null {
  if (entry.amount === null) return null;
  const last = addDaysToDate(entry.happened_on, CHARGE_DAYS);
  const matches = expenses.filter((row) =>
    !used.has(row.id) && row.currency === "EUR" && row.booking_date >= entry.happened_on && row.booking_date <= last &&
    Math.abs(Number(row.amount) - Number(entry.amount)) < 0.005
  );
  return matches.length === 1 ? matches[0] : null;
}

async function linkCharges({ db, ownerId, today }: Context, entries: VehicleEntry[]): Promise<VehicleEntry[]> {
  const oldest = addDaysToDate(today, -45);
  const waiting = entries.filter((row) => row.amount !== null && row.expense_id === null && row.happened_on >= oldest);
  if (!waiting.length) return entries;
  const columns = "id,booking_date,amount,currency,description";
  const expenses = await loadMovementsSince(db, "expenses", columns, oldest) as unknown as Movement[];
  const used = new Set(entries.flatMap((row) => row.expense_id ?? [])), linked = new Map<number, VehicleEntry>();
  for (const entry of waiting) {
    const charge = findVehicleCharge(entry, expenses, used);
    if (!charge) continue;
    used.add(charge.id);
    linked.set(entry.id, await updateOwned(db, ownerId, ENTRIES, entry.id, { expense_id: charge.id }));
  }
  return entries.map((entry) => linked.get(entry.id) ?? entry);
}

/** Litros a los 100 km entre el primer repostaje y el último: los litros del primero son de los kilómetros de antes. */
export function consumption(entries: VehicleEntry[]): number | null {
  const fuel = entries.filter((row) => row.kind === "fuel" && row.odometer !== null && row.liters !== null)
    .sort((a, b) => a.odometer! - b.odometer!);
  const kilometers = fuel.length > 1 ? fuel.at(-1)!.odometer! - fuel[0].odometer! : 0;
  if (kilometers <= 0) return null;
  const liters = fuel.slice(1).reduce((sum, row) => sum + Number(row.liters), 0);
  return Math.round(liters / kilometers * 1000) / 10;
}

/** Lo gastado en cada mes con anotaciones, del más reciente al más antiguo. */
export function monthlyCosts(entries: VehicleEntry[]): { month: string; total: number }[] {
  const months = Map.groupBy(entries.filter((row) => row.amount !== null), (row) => row.happened_on.slice(0, 7));
  return [...months].map(([month, rows]) => ({
    month,
    total: cents(rows.reduce((sum, row) => sum + Number(row.amount), 0)),
  })).sort((a, b) => b.month.localeCompare(a.month)).slice(0, MONTHS);
}

export async function loadVehicle(context: Context) {
  const entries = await linkCharges(context, await listOwned(context.db, context.ownerId, ENTRIES));
  return {
    entries: entries.toReversed(),
    months: monthlyCosts(entries),
    consumption: consumption(entries),
    odometer: entries.reduce<number | null>((max, row) => Math.max(max ?? 0, row.odometer ?? 0) || max, null),
  };
}

export function readVehicleEntry(input: Input, today: string) {
  const kind = readChoice(input.kind, KINDS, "si es combustible, mantenimiento o kilómetros");
  const isBlank = (value: unknown) => value == null || value === "";
  const happened_on = isBlank(input.happened_on) ? today : readDate(input.happened_on, "la fecha");
  if (happened_on > today) throw new UserFacingError("La fecha no puede ser futura.");
  const odometer = isBlank(input.odometer) ? null : readInteger(input.odometer, "los kilómetros", 0, 5_000_000);
  if (kind === "odometer") {
    if (odometer === null) throw new UserFacingError("¿Cuántos kilómetros marca?");
    return { kind, happened_on, odometer, liters: null, amount: null, description: null };
  }
  return {
    kind,
    happened_on,
    odometer,
    liters: kind === "fuel" ? readOptionalAmount(input.liters, "los litros") : null,
    amount: readAmount(input.amount),
    description: readOptionalText(input.description, "el concepto", 200),
  };
}

/** El cuentakilómetros no va hacia atrás: casi siempre es un número mal escrito. */
function checkOdometer(entry: Pick<VehicleEntry, "happened_on" | "odometer">, others: VehicleEntry[]): void {
  if (entry.odometer === null) return;
  const wrong = others.find((row) =>
    row.odometer !== null &&
    (row.happened_on < entry.happened_on
      ? row.odometer > entry.odometer!
      : row.happened_on > entry.happened_on && row.odometer < entry.odometer!)
  );
  if (!wrong) return;
  const when = describeDate(wrong.happened_on), kilometers = wrong.odometer!.toLocaleString("es-ES");
  throw new UserFacingError(`No cuadra con los ${kilometers} km del ${when}. Revisa el número.`);
}

const cashKey = (id: number) => `vehicle|${id}`;

/** En efectivo el banco no lo trae: se apunta el gasto y se une aquí mismo. */
async function payInCash({ db, ownerId, today }: Context, entry: VehicleEntry): Promise<void> {
  const description = entry.description ?? (entry.kind === "fuel" ? "Combustible" : "Mantenimiento del coche");
  const values = { amount: entry.amount, description, date: entry.happened_on, category: "Transporte" };
  await saveManualEntry(db, "expense", parseManualEntry(values, "expense", today), cashKey(entry.id));
  const { data, error } = await db.from("expenses").select("id").eq("transaction_key", cashKey(entry.id)).single();
  if (error) throw new Error(`No se pudo unir el gasto del coche: ${error.message}`);
  await updateOwned(db, ownerId, ENTRIES, entry.id, { expense_id: data.id });
}

async function addEntry(context: Context, input: Input): Promise<VehicleEntry> {
  const { db, ownerId, today } = context, values = readVehicleEntry(input, today);
  checkOdometer(values, await listOwned(db, ownerId, ENTRIES));
  const isCash = input.is_cash === true || input.is_cash === "on";
  // Se valida antes de guardar nada: si no, quedaría la anotación sin su gasto.
  if (isCash && values.amount !== null) {
    parseManualEntry(
      { ...values, date: values.happened_on, description: "Coche", category: "Transporte" },
      "expense",
      today,
    );
  }
  const entry = await insertOwned(db, ownerId, ENTRIES, values);
  if (!isCash || entry.amount === null) return entry;
  try {
    await payInCash(context, entry);
  } catch (error) {
    await deleteOwned(db, ownerId, ENTRIES, entry.id);
    throw error;
  }
  return entry;
}

/** Con la anotación se va su gasto en efectivo, que se creó con ella. El del banco se queda. */
async function removeEntry({ db, ownerId }: Context, id: number): Promise<void> {
  await findOwned(db, ownerId, ENTRIES, id);
  const { error } = await db.from("expenses").delete().eq("transaction_key", cashKey(id));
  if (error) throw new Error(`No se pudo borrar el gasto del coche: ${error.message}`);
  await deleteOwned(db, ownerId, ENTRIES, id);
}

export async function writeVehicle(context: Context, input: Input): Promise<void> {
  if (input.action === "add") return void await addEntry(context, input);
  if (input.action === "delete") return await removeEntry(context, readId(input.id));
  throw new UserFacingError("No sé qué hacer con esa anotación del coche.");
}

export const VEHICLE_INTENT_FORMAT =
  "Coche, solo si habla de kilómetros, de litros o pide apuntarlo en el coche («he echado 40 litros por 62 € con 85.000 " +
  'km»): {"intent": "vehicle", "action": "add", "kind": "fuel" | "maintenance" | "odometer", "amount": 62 o null, ' +
  '"liters": 40 o null, "odometer": 85000 o null, "happened_on": "YYYY-MM-DD" o null si es hoy, "description": null, ' +
  '"is_cash": true solo si dice que pagó en efectivo}. Cuánto cuesta el coche o cuánto consume: {"intent": "vehicle", ' +
  '"action": "summary"}. Un gasto de gasolina sin nada de lo anterior es un gasto normal';

export type VehicleRequest = { kind: "vehicle"; raw: Input };

const monthName = (month: string) =>
  new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${month}-01T00:00:00Z`));

export async function replyToVehicle(context: Context, { raw }: VehicleRequest): Promise<string> {
  if (raw.action !== "summary") {
    const { amount, liters, odometer } = await addEntry(context, raw);
    const parts = [
      amount && euros.format(Number(amount)),
      liters && `${Number(liters).toLocaleString("es-ES")} litros`,
      odometer && `${odometer.toLocaleString("es-ES")} km`,
    ].filter(Boolean);
    const isCash = raw.is_cash === true;
    const note = !amount || isCash ? "" : " El gasto lo traerá el banco: no lo he sumado.";
    return `Apuntado en el coche: ${parts.join(", ")}.${note}`;
  }
  const { months, consumption: average, odometer } = await loadVehicle(context);
  if (!months.length && odometer === null) return "Aún no has apuntado nada del coche.";
  return [
    "Tu coche:",
    ...months.slice(0, 6).map(({ month, total }) => `• ${monthName(month)}: ${euros.format(total)}`),
    ...(average === null ? [] : [`• Consumo medio: ${average.toLocaleString("es-ES")} litros a los 100 km`]),
    ...(odometer === null ? [] : [`• Último cuentakilómetros: ${odometer.toLocaleString("es-ES")} km`]),
  ].join("\n");
}
