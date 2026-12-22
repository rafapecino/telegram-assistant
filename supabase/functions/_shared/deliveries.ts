// Cada aviso tiene una clave lógica y se reserva antes de enviarse. La reserva es una inserción con restricción única:
// de dos ejecuciones a la vez, solo una la consigue. Telegram no garantiza que un envío sea exactamente uno, así que
// un envío sin respuesta queda como «uncertain» y no se repite solo.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { TelegramError } from "./telegram.ts";

const UNIQUE_VIOLATION = "23505";
export const MAX_ATTEMPTS = 4;
const FIRST_RETRY_MINUTES = 1;
const MS_PER_MINUTE = 60_000;

export type DeliveryResult = "sent" | "failed" | "uncertain" | "skipped";

export interface Delivery {
  ownerId: string;
  key: string;
  kind: string;
  channel?: "telegram" | "panel";
}

/** true si esta ejecución se queda con el envío. Un envío fallado se puede volver a reservar cuando le toca. */
export async function claimDelivery(db: SupabaseClient, delivery: Delivery, now: Date): Promise<boolean> {
  const { error } = await db.from("deliveries").insert({
    owner_id: delivery.ownerId,
    key: delivery.key,
    kind: delivery.kind,
    channel: delivery.channel ?? "telegram",
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  });
  if (!error) return true;
  if (error.code !== UNIQUE_VIOLATION) throw new Error(`No se pudo reservar el aviso: ${error.message}`);
  return await claimRetry(db, delivery, now);
}

/** El cambio de «failed» a «sending» es atómico: dos reintentos a la vez no pasan los dos. */
async function claimRetry(db: SupabaseClient, delivery: Delivery, now: Date): Promise<boolean> {
  const { data, error } = await db.from("deliveries")
    .update({ status: "sending", updated_at: now.toISOString() })
    .eq("owner_id", delivery.ownerId).eq("key", delivery.key).eq("status", "failed")
    .lte("next_attempt_at", now.toISOString())
    .select("id");
  if (error) throw new Error(`No se pudo reintentar el aviso: ${error.message}`);
  return (data ?? []).length > 0;
}

/** Espera creciente: 1, 4 y 16 minutos, o lo que pida Telegram si es más. null: no se reintenta. */
export function nextAttemptAt(error: unknown, attempts: number, now: Date): Date | null {
  if (attempts >= MAX_ATTEMPTS || !isTransient(error)) return null;
  const backoff = FIRST_RETRY_MINUTES * 4 ** (attempts - 1) * MS_PER_MINUTE;
  const requested = error instanceof TelegramError ? (error.retryAfterSeconds ?? 0) * 1000 : 0;
  return new Date(now.getTime() + Math.max(backoff, requested));
}

/** 400 o 403 (chat bloqueado, texto no válido) fallarían siempre igual. */
function isTransient(error: unknown): boolean {
  return !(error instanceof TelegramError) || error.status === 429 || error.status >= 500;
}

/** Las marcas de cada vuelta del motor solo sirven mientras dura: guardarlas todas serían 144 filas al día. */
export async function forgetEngineRounds(db: SupabaseClient, now: Date): Promise<void> {
  const { error } = await db.from("deliveries").delete().eq("kind", "engine")
    .lt("created_at", new Date(now.getTime() - 86_400_000).toISOString());
  if (error) throw new Error(`No se pudieron olvidar las vueltas del motor: ${error.message}`);
}

/** Si la petición salió pero no hubo respuesta, puede haber llegado. Sin conexión no salió. */
export function isUncertain(error: unknown): boolean {
  if (error instanceof TelegramError) return false;
  if (error instanceof Error && error.name === "TimeoutError") return true;
  return error instanceof TypeError && !/connect error|dns error|failed to lookup/i.test(error.message);
}

async function finish(
  db: SupabaseClient,
  delivery: Delivery,
  changes: Record<string, unknown>,
  now: Date,
): Promise<void> {
  const { error } = await db.from("deliveries").update({ ...changes, updated_at: now.toISOString() })
    .eq("owner_id", delivery.ownerId).eq("key", delivery.key);
  if (error) throw new Error(`No se pudo apuntar el resultado del aviso: ${error.message}`);
}

async function recordFailure(db: SupabaseClient, delivery: Delivery, sendError: unknown, now: Date) {
  if (isUncertain(sendError)) {
    await finish(db, delivery, { status: "uncertain", error_kind: "sin respuesta" }, now);
    return "uncertain" as const;
  }
  const { data, error } = await db.from("deliveries").select("attempts")
    .eq("owner_id", delivery.ownerId).eq("key", delivery.key).single();
  if (error) throw new Error(`No se pudieron leer los intentos del aviso: ${error.message}`);
  const next = nextAttemptAt(sendError, data.attempts, now);
  await finish(db, delivery, {
    status: "failed",
    attempts: next ? data.attempts + 1 : data.attempts,
    next_attempt_at: next?.toISOString() ?? null,
    error_kind: sendError instanceof TelegramError ? `telegram ${sendError.status}` : "conexión",
  }, now);
  return "failed" as const;
}

/**
 * Reserva la clave y, si es suya, envía. `send` devuelve el id del mensaje. El fallo queda registrado y se devuelve
 * como resultado: que un aviso no salga no debe impedir los demás.
 */
export async function deliverOnce(
  db: SupabaseClient,
  delivery: Delivery,
  now: Date,
  send: () => Promise<number | null | undefined>,
): Promise<DeliveryResult> {
  if (!await claimDelivery(db, delivery, now)) return "skipped";
  let messageId: number | null | undefined;
  try {
    messageId = await send();
  } catch (sendError) {
    console.error(`Aviso no entregado (${delivery.kind}):`, sendError instanceof Error ? sendError.name : "error");
    return await recordFailure(db, delivery, sendError, now);
  }
  await finish(db, delivery, {
    status: "sent",
    provider_message_id: messageId ?? null,
    next_attempt_at: null,
    error_kind: null,
  }, now);
  return "sent";
}
