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
  | { kind: "message"; message: string; requestId?: string }
  | { kind: "button"; data: string }
  | { kind: "shortcut"; shortcut: Shortcut };

/** Un mensaje guardado, con sus botones si aún se pueden pulsar. */
export interface ChatMessage extends ConversationTurn {
  buttons?: TelegramButton[][];
  created_at?: string;
  /** Solo en los mensajes del usuario enviados desde el panel: permite saber si un reintento ya se atendió. */
  request_id?: string;
}

const REQUEST_ID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  if (raw.request_id === undefined) return { kind: "message", message };
  if (typeof raw.request_id !== "string" || !REQUEST_ID_FORMAT.test(raw.request_id)) {
    throw new UserFacingError("El identificador del mensaje no es válido.");
  }
  return { kind: "message", message, requestId: raw.request_id.toLowerCase() };
}

/** Los últimos mensajes guardados, del más antiguo al más reciente. */
export async function loadChatMessages(db: SupabaseClient, limit = MAX_SHOWN_MESSAGES): Promise<ChatMessage[]> {
  const { data, error } = await db.from("chat_messages").select("role,text,buttons,created_at,request_id").order("id", {
    ascending: false,
  })
    .limit(limit);
  if (error) throw new Error(`No se pudo leer la conversación: ${error.message}`);
  type StoredTurn = ConversationTurn & {
    buttons: TelegramButton[][] | null;
    created_at: string;
    request_id: string | null;
  };
  return (data as StoredTurn[]).reverse().map(({ role, text, buttons, created_at, request_id }) => {
    const message: ChatMessage = { role, text, created_at };
    if (buttons) message.buttons = buttons;
    if (request_id) message.request_id = request_id;
    return message;
  });
}

export async function clearChatMessages(db: SupabaseClient): Promise<void> {
  // Supabase no deja borrar sin filtro: este abarca todas las filas.
  const { error } = await db.from("chat_messages").delete().gt("id", 0);
  if (error) throw new Error(`No se pudo borrar la conversación: ${error.message}`);
}

/**
 * La respuesta ya guardada de un mensaje que el panel reenvía. Si existe, la acción ya se hizo: devolverla evita repetirla
 * (por ejemplo, apuntar dos veces el mismo recordatorio).
 */
async function loadSavedReply(db: SupabaseClient, requestId: string): Promise<BotReply | null> {
  const { data: userTurn, error } = await db.from("chat_messages").select("id").eq("request_id", requestId)
    .maybeSingle();
  if (error) throw new Error(`No se pudo comprobar si el mensaje ya se atendió: ${error.message}`);
  if (!userTurn) return null;
  const { data: replies, error: repliesError } = await db.from("chat_messages").select("text,buttons")
    .eq("role", "assistant").gt("id", userTurn.id).order("id", { ascending: true }).limit(1);
  if (repliesError) throw new Error(`No se pudo leer la respuesta guardada: ${repliesError.message}`);
  const reply = (replies as { text: string; buttons: TelegramButton[][] | null }[] | null)?.[0];
  // Los dos turnos se guardan juntos: sin respuesta, el mensaje no llegó a guardarse bien y se atiende de nuevo.
  if (!reply) return null;
  return reply.buttons ? { text: reply.text, buttons: reply.buttons } : { text: reply.text };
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
  if (input.requestId) {
    const savedReply = await loadSavedReply(db, input.requestId);
    if (savedReply) return savedReply;
  }
  const botReply = (await answerPendingQuestion(db, input.message, "panel", now))?.message ??
    await replyToMessage(db, input.message, now);
  // Se guardan juntos al final: si la respuesta falla, no queda una pregunta sin contestar en el historial.
  const assistantTurn: ChatMessage = { role: "assistant", text: botReply.text };
  if (botReply.buttons) assistantTurn.buttons = botReply.buttons;
  const userTurn: ChatMessage = { role: "user", text: input.message };
  if (input.requestId) userTurn.request_id = input.requestId;
  await saveTurns(db, [userTurn, assistantTurn]);
  return botReply;
}
