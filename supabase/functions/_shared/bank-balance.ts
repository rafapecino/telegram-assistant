// Saldo de la cuenta tal como lo da el banco. Sumar los movimientos importados no sirve: faltan los anteriores a la
// primera importación y los que el banco no devuelve.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { getActiveBankSession } from "./bank-connection.ts";
import { type BankBalance, fetchBalances } from "./enable-banking.ts";

// El banco limita a unas cuatro las consultas al día sin el usuario delante: el saldo se pide tres veces.
export const BALANCE_HOURS = [8, 14, 20];
// Por orden de preferencia: el saldo del momento antes que el del cierre del día anterior.
const AVAILABLE_TYPES = ["ITAV", "CLAV", "XPCD", "OPAV"]; // descontadas las retenciones
const BOOKED_TYPES = ["ITBD", "CLBD", "OPBD"]; // solo lo asentado, sin las retenciones

export interface AccountBalance {
  available: number | null;
  booked: number | null;
}

function firstOfType(balances: BankBalance[], types: string[]): BankBalance | undefined {
  for (const type of types) {
    const balance = balances.find((candidate) => candidate.balance_type === type);
    if (balance) return balance;
  }
  return undefined;
}

function euroAmount(balance: BankBalance | undefined): number | null {
  if (!balance) return null;
  // El panel lo enseña en euros: otra divisa daría una cifra falsa.
  if (balance.balance_amount.currency !== "EUR") {
    throw new Error(`El banco ha dado el saldo en ${balance.balance_amount.currency}, no en euros.`);
  }
  return Number(balance.balance_amount.amount);
}

export function pickAccountBalance(balances: BankBalance[]): AccountBalance {
  const available = firstOfType(balances, AVAILABLE_TYPES);
  const booked = firstOfType(balances, BOOKED_TYPES);
  if (!available && !booked) {
    const received = balances.map((balance) => balance.balance_type).join(", ") || "ninguno";
    throw new Error(`El banco no ha dado un saldo que se pueda usar (tipos recibidos: ${received}).`);
  }
  return { available: euroAmount(available), booked: euroAmount(booked) };
}

/** Pide el saldo de cada cuenta conectada y lo guarda. Devuelve cuántas cuentas ha actualizado. */
export async function refreshBankBalances(db: SupabaseClient, now: Date): Promise<number> {
  const session = await getActiveBankSession(db, now);
  // Sin conexión vigente no hay saldo que pedir. Si ha caducado, ya avisa la importación de las 8:00.
  if (!session) return 0;
  const rows = [];
  for (const accountUid of session.accountUids) {
    const balances = await fetchBalances(accountUid);
    // Solo los nombres, sin importes: sirven para ver qué saldos da el banco si falta alguno en el panel.
    console.log(`Tipos de saldo del banco: ${balances.map((balance) => balance.balance_type).join(", ") || "ninguno"}`);
    rows.push({ account_uid: accountUid, ...pickAccountBalance(balances), fetched_at: now });
  }
  // Se borran todas para que no quede el saldo de una cuenta que ya no está conectada.
  const { error: deleteError } = await db.from("bank_balances").delete().neq("account_uid", "");
  if (deleteError) throw new Error(`No se pudo borrar el saldo anterior: ${deleteError.message}`);
  const { error } = await db.from("bank_balances").insert(rows);
  if (error) throw new Error(`No se pudo guardar el saldo de la cuenta: ${error.message}`);
  return rows.length;
}

export interface StoredBalance extends AccountBalance {
  fetchedAt: string;
}

function total(rows: AccountBalance[], key: keyof AccountBalance): number | null {
  if (rows.some((row) => row[key] === null)) return null;
  return rows.reduce((sum, row) => sum + Number(row[key]), 0);
}

/** Saldo de todas las cuentas juntas en la última consulta, o null si todavía no se ha pedido. */
export async function loadBankBalance(db: SupabaseClient): Promise<StoredBalance | null> {
  const { data, error } = await db.from("bank_balances").select("available,booked,fetched_at").order("fetched_at");
  if (error) throw new Error(`No se pudo leer el saldo de la cuenta: ${error.message}`);
  if (!data || data.length === 0) return null;
  return { available: total(data, "available"), booked: total(data, "booked"), fetchedAt: data[0].fetched_at };
}
