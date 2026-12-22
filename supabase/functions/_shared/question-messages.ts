// Los mensajes del chat del panel que llevan botones y su copia de Telegram: contestar en un sitio actualiza el otro.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { type BotReply, editTelegramMessage } from "./telegram.ts";

/**
 * Pone la respuesta en los mensajes del chat que tenían el botón pulsado, y en su copia de Telegram si la tienen.
 * `editedTelegramMessageId` es el mensaje que Telegram ya ha actualizado al pulsar allí.
 */
export async function updateMessagesWithButton(
  db: SupabaseClient,
  callbackData: string,
  reply: BotReply,
  editedTelegramMessageId?: number,
): Promise<void> {
  const { data, error } = await db.from("chat_messages")
    .update({ text: reply.text, buttons: reply.buttons ?? null })
    .filter("buttons", "cs", JSON.stringify([[{ callback_data: callbackData }]]))
    .select("telegram_message_id");
  if (error) throw new Error(`No se pudo actualizar la conversación: ${error.message}`);
  for (const { telegram_message_id: messageId } of data as { telegram_message_id: number | null }[]) {
    if (messageId === null || messageId === editedTelegramMessageId) continue;
    // La respuesta ya está apuntada: si Telegram no deja editar su copia (por ejemplo, porque se borró), solo se
    // queda con los botones viejos.
    await editTelegramMessage(messageId, reply.text, reply.buttons)
      .catch((editError) => console.error("No se pudo actualizar la pregunta en Telegram:", editError));
  }
}
