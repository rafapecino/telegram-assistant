// Chat del panel web: mismas respuestas que el bot de Telegram, con la conversación guardada en la base de datos.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { replyToText } from "./assistant.ts";
import { answerPendingQuestion } from "./chat-questions.ts";
import { replyToCommand } from "./commands.ts";
import { UserFacingError } from "./errors.ts";
import type { ConversationTurn } from "./message-intent.ts";
import { applyPersonalButton } from "./personal-replies.ts";
import { updateMessagesWithButton } from "./question-messages.ts";
import { isShortcut, replyToShortcut, type Shortcut, SHORTCUT_QUESTIONS } from "./planning.ts";
import type { BotReply, TelegramButton } from "./telegram.ts";

const MAX_MESSAGE_LENGTH = 1000;
const MAX_TURN_LENGTH = 2000;
// Bastan unos pocos mensajes para entender continuaciones, y así la petición a Groq no crece sin límite.
export const MAX_HISTORY_TURNS = 10;
// Lo que se enseña al abrir el panel: más que el contexto del modelo, para poder releer la conversación.
export const MAX_SHOWN_MESSAGES = 50;

export type ChatInput =
  | { kind: "message"; message: string }
  | { kind: "button"; data: string }
  | { kind: "shortcut"; shortcut: Shortcut };

/** Un mensaje guardado, con sus botones si aún se pueden pulsar. */
export interface ChatMessage extends ConversationTurn {
  buttons?: TelegramButton[][];
  created_at?: string;
}

/** Un mensaje escrito o la pulsación de un botón de una respuesta anterior (por ejemplo, tachar de la compra). */
export function parseChatInput(raw: Record<string, unknown>): ChatInput {
  if (typeof raw.button === "string") return { kind: "button", data: raw.button.slice(0, 100) };
  if (raw.shortcut !== undefined) {
    if (!isShortcut(raw.shortcut)) throw new UserFacingError("Ese atajo no existe.");
    return { kind: "shortcut", shortcut: raw.shortcut };
  }
  const message = typeof raw.message === "string" ? raw.message.trim() : "";
  if (!message || message.length > MAX_MESSAGE_LENGTH) {
    throw new UserFacingError(`Escribe un mensaje de hasta ${MAX_MESSAGE_LENGTH} caracteres.`);
  }
  return { kind: "message", message };
}

/** Los últimos mensajes guardados, del más antiguo al más reciente. */
export async function loadChatMessages(db: SupabaseClient, limit = MAX_SHOWN_MESSAGES): Promise<ChatMessage[]> {
  const { data, error } = await db.from("chat_messages").select("role,text,buttons,created_at").order("id", {
    ascending: false,
  })
    .limit(limit);
  if (error) throw new Error(`No se pudo leer la conversación: ${error.message}`);
  return (data as (ConversationTurn & { buttons: TelegramButton[][] | null; created_at: string })[]).reverse()
    .map(({ role, text, buttons, created_at }) =>
      buttons ? { role, text, buttons, created_at } : { role, text, created_at }
    );
}

export async function clearChatMessages(db: SupabaseClient): Promise<void> {
  // Supabase no deja borrar sin filtro: este abarca todas las filas.
  const { error } = await db.from("chat_messages").delete().gt("id", 0);
  if (error) throw new Error(`No se pudo borrar la conversación: ${error.message}`);
}

async function saveTurns(db: SupabaseClient, turns: ChatMessage[]): Promise<void> {
  const { error } = await db.from("chat_messages").insert(turns);
  if (error) throw new Error(`No se pudo guardar la conversación: ${error.message}`);
}

async function replyToButton(
  db: SupabaseClient,
  input: Extract<ChatInput, { kind: "button" }>,
  now: Date,
): Promise<BotReply> {
  const result = await applyPersonalButton(db, input.data, now);
  if (!result) return { text: "Este botón ya no funciona." };
  // Como Telegram al editar el mensaje: así, al recargar, no vuelve una pregunta ya contestada.
  await updateMessagesWithButton(db, input.data, result.message);
  return result.message;
}

async function replyToMessage(db: SupabaseClient, message: string, now: Date): Promise<BotReply> {
  const history = (await loadChatMessages(db, MAX_HISTORY_TURNS))
    .map(({ role, text }) => ({ role, text: text.slice(0, MAX_TURN_LENGTH) }));
  const reply = await replyToCommand(db, message, now) ?? await replyToText(db, message, now, history);
  return typeof reply === "string" ? { text: reply } : reply;
}

export async function replyToChat(db: SupabaseClient, input: ChatInput, now: Date): Promise<BotReply> {
  if (input.kind === "button") return replyToButton(db, input, now);
  if (input.kind === "shortcut") {
    const text = await replyToShortcut(db, input.shortcut, now);
    await saveTurns(db, [{ role: "user", text: SHORTCUT_QUESTIONS[input.shortcut] }, { role: "assistant", text }]);
    return { text };
  }
  const botReply = (await answerPendingQuestion(db, input.message, "panel", now))?.message ??
    await replyToMessage(db, input.message, now);
  // Se guardan juntos al final: si la respuesta falla, no queda una pregunta sin contestar en el historial.
  const assistantTurn: ChatMessage = { role: "assistant", text: botReply.text };
  if (botReply.buttons) assistantTurn.buttons = botReply.buttons;
  await saveTurns(db, [{ role: "user", text: input.message }, assistantTurn]);
  return botReply;
}
