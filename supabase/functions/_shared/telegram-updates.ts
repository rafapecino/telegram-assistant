// Telegram repite la entrega de un mensaje si tardamos en contestar: sin esto, un gasto dictado se apuntaría dos veces.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";

const REMEMBER_DAYS = 7;

/** true la primera vez que llega ese update_id. */
export async function isNewUpdate(db: SupabaseClient, updateId: number): Promise<boolean> {
  const { data, error } = await db.from("telegram_updates")
    .upsert({ update_id: updateId }, { onConflict: "update_id", ignoreDuplicates: true }).select("update_id");
  if (error) throw new Error(`No se pudo comprobar si el mensaje es nuevo: ${error.message}`);
  return (data ?? []).length > 0;
}

export async function forgetOldUpdates(db: SupabaseClient, now: Date): Promise<void> {
  const { error } = await db.from("telegram_updates").delete()
    .lt("received_at", new Date(now.getTime() - REMEMBER_DAYS * 86_400_000).toISOString());
  if (error) throw new Error(`No se pudieron olvidar los mensajes ya atendidos: ${error.message}`);
}
