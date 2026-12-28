import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { type Candidate, type Context } from "./candidates.ts";
import { functionUrl } from "./database.ts";
import { type BankSession, createBankSession, deleteBankSession, startBankAuthorization } from "./enable-banking.ts";
import { addDaysToDate, describeDate, madridClock } from "./madrid-time.ts";

const AUTHORIZATION_LINK_LIFETIME_MINUTES = 30;
/** Con una semana da tiempo a renovar sin prisa, y el aviso llega una sola vez por conexión. */
const CONSENT_WARNING_DAYS = 7;

/** El enlace ya se usó o ha caducado: pasa, por ejemplo, al recargar la página de confirmación. */
export class InvalidBankLinkError extends Error {}

export async function createBankLink(db: SupabaseClient, now: Date): Promise<string> {
  const { data, error } = await db.from("bank_authorizations").insert({}).select("state").single();
  if (error) throw new Error(`No se pudo preparar la autorización: ${error.message}`);
  return startBankAuthorization(data.state, functionUrl("bank-callback"), now);
}

/** Canjea el código que devuelve el banco. El state se consume una sola vez para que un enlace viejo no sirva. */
export async function completeBankLink(
  db: SupabaseClient,
  state: string,
  code: string,
  now: Date,
): Promise<BankSession> {
  const oldestValidLink = new Date(now.getTime() - AUTHORIZATION_LINK_LIFETIME_MINUTES * 60_000);
  const { data: claimed, error } = await db.from("bank_authorizations")
    .update({ used_at: now.toISOString() })
    .eq("state", state)
    .is("used_at", null)
    .gte("created_at", oldestValidLink.toISOString())
    .select("state");
  if (error) throw new Error(`No se pudo validar la autorización: ${error.message}`);
  if (claimed.length === 0) {
    throw new InvalidBankLinkError(
      "Este enlace ya se usó o ha caducado. Si necesitas conectar el banco, pide otro con /conectar_banco.",
    );
  }

  const session = await createBankSession(code);
  const { error: insertError } = await db.from("bank_sessions").insert({
    session_id: session.sessionId,
    account_uids: session.accountUids,
    valid_until: session.validUntil,
  });
  if (insertError) throw new Error(`No se pudo guardar la conexión con el banco: ${insertError.message}`);
  return session;
}

export async function getActiveBankSession(db: SupabaseClient, now: Date): Promise<BankSession | null> {
  const { data, error } = await db.from("bank_sessions")
    .select("session_id, account_uids, valid_until")
    .gt("valid_until", now.toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer la conexión con el banco: ${error.message}`);
  if (!data) return null;
  return { sessionId: data.session_id, accountUids: data.account_uids, validUntil: data.valid_until };
}

/** Distingue "nunca conectado o desconectado a propósito" (false) de "conectado pero caducado" (true). */
export async function hasBankConnections(db: SupabaseClient): Promise<boolean> {
  const { count, error } = await db.from("bank_sessions").select("session_id", { count: "exact", head: true });
  if (error) throw new Error(`No se pudo leer la conexión con el banco: ${error.message}`);
  return (count ?? 0) > 0;
}

/**
 * Cierra en Enable Banking las conexiones vigentes y borra todas las guardadas. Devuelve cuántas seguían vigentes.
 * Si Enable Banking falla no se borra nada, para poder repetir el comando.
 */
export async function disconnectBank(db: SupabaseClient, now: Date): Promise<number> {
  const { data: sessions, error } = await db.from("bank_sessions").select("session_id, valid_until");
  if (error) throw new Error(`No se pudo leer la conexión con el banco: ${error.message}`);
  const activeSessions = sessions.filter((session) => new Date(session.valid_until) > now);
  for (const session of activeSessions) await deleteBankSession(session.session_id);
  if (sessions.length > 0) {
    const { error: deleteError } = await db.from("bank_sessions").delete()
      .in("session_id", sessions.map((session) => session.session_id));
    if (deleteError) throw new Error(`No se pudo borrar la conexión con el banco: ${deleteError.message}`);
  }
  return activeSessions.length;
}

/**
 * Avisa de que el permiso del banco está a punto de caducar. Sin él, la importación deja de traer movimientos y
 * solo se nota al fallar. Cuenta la conexión que caduca más tarde: al renovarla, la clave cambia y el aviso anterior se
 * retira. Una conexión ya caducada no avisa aquí: la importación ya lo cuenta.
 */
export async function bankConsentNotices({ db, now, today }: Context): Promise<Candidate[]> {
  const { data, error } = await db.from("bank_sessions").select("valid_until")
    .order("valid_until", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`No se pudo leer la conexión con el banco: ${error.message}`);
  if (!data) return [];
  const validUntil = new Date(data.valid_until);
  const lastDay = madridClock(validUntil).localDate;
  if (validUntil <= now || addDaysToDate(lastDay, -CONSENT_WARNING_DAYS) > today) return [];
  return [{
    key: `bank-consent:${lastDay}`,
    series: "bank-consent",
    // Es rara (una vez por conexión) y, si se pierde, el banco deja de importarse sin ruido: no depende de ningún tema.
    topic: "explicit",
    title: `El permiso del banco caduca ${lastDay === today ? "hoy" : `el ${describeDate(lastDay)}`}`,
    reason: "Después dejaré de importar tus gastos. Renuévalo con /conectar_banco o desde Ajustes.",
    sources: ["tu conexión con el banco"],
    priority: 70,
    section: "settings",
    validUntil,
  }];
}
