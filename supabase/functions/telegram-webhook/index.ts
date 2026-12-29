import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { replyToText } from "../_shared/assistant.ts";
import { answerPendingQuestion } from "../_shared/chat-questions.ts";
import { replyToDocument } from "../_shared/captures.ts";
import { replyToCommand } from "../_shared/commands.ts";
import { createAdminClient, getInternalSecret } from "../_shared/database.ts";
import { buildContext } from "../_shared/home.ts";
import { loadOwnerId } from "../_shared/owner.ts";
import { MAX_FILE_BYTES } from "../_shared/documents.ts";
import { describeError } from "../_shared/errors.ts";
import { type ForwardOrigin, isForwardedText, replyToForwarded } from "../_shared/forwarded.ts";
import { transcribeAudio } from "../_shared/groq.ts";
import { applyPersonalButton } from "../_shared/personal-replies.ts";
import { parseQuickButton, replyToQuickButton, replyToQuickCommand } from "../_shared/quick-favorites.ts";
import { updateMessagesWithButton } from "../_shared/question-messages.ts";
import { applyReminderButton, parseReminderButton } from "../_shared/reminders.ts";
import {
  answerTelegramButton,
  type BotReply,
  downloadTelegramFile,
  editTelegramMessage,
  isAuthorizedUser,
  sendTelegramMessage,
} from "../_shared/telegram.ts";
import { isNewUpdate } from "../_shared/telegram-updates.ts";

// Límite para no mandar audios largos a Groq: un recordatorio o una pregunta caben de sobra.
const MAX_VOICE_SECONDS = 120;

interface TelegramMessage {
  message_id: number;
  from?: { id: number };
  text?: string;
  voice?: { file_id: string; duration?: number };
  // La misma foto en varios tamaños, de menor a mayor.
  photo?: { file_id: string }[];
  document?: { file_id: string; file_size?: number };
  caption?: string;
  // Solo si el mensaje es un reenvío.
  forward_origin?: ForwardOrigin;
}

interface TelegramCallbackQuery {
  id: string;
  from?: { id: number };
  data?: string;
  message?: { message_id: number };
}

async function buildReply(db: SupabaseClient, text: string, now: Date): Promise<string | BotReply> {
  // Un «sí» o un «no» suelto contesta a la última pregunta de hábitos, como si se pulsara su botón.
  const answer = await answerPendingQuestion(db, text, "telegram", now);
  if (answer) return answer.message;
  // Es el único comando con botones: replyToCommand solo devuelve texto.
  if (text.toLowerCase() === "/rapido") return await replyToQuickCommand(buildContext(db, await loadOwnerId(db), now));
  return await replyToCommand(db, text, now) ?? replyToText(db, text, now);
}

function toBotReply(reply: string | BotReply): BotReply {
  return typeof reply === "string" ? { text: reply } : reply;
}

/** Transcribe la nota de voz y responde como si se hubiera escrito, enseñando lo que se ha entendido. */
async function replyToVoice(
  db: SupabaseClient,
  voice: NonNullable<TelegramMessage["voice"]>,
  now: Date,
): Promise<BotReply> {
  if ((voice.duration ?? 0) > MAX_VOICE_SECONDS) return { text: "Las notas de voz pueden durar hasta 2 minutos." };
  // Telegram guarda las notas de voz como .oga; Groq las acepta con la extensión .ogg.
  const text = await transcribeAudio(await downloadTelegramFile(voice.file_id), "nota-de-voz.ogg");
  if (!text) return { text: "No he entendido la nota de voz." };
  const reply = toBotReply(await buildReply(db, text, now));
  return { ...reply, text: `🎙️ «${text}»\n\n${reply.text}` };
}

async function replyToFile(db: SupabaseClient, message: TelegramMessage, now: Date): Promise<BotReply> {
  if ((message.document?.file_size ?? 0) > MAX_FILE_BYTES) {
    return { text: "El archivo pasa de 8 MB. Manda uno más pequeño." };
  }
  const { file_id: fileId } = message.document ?? message.photo!.at(-1)!;
  return replyToDocument(db, await downloadTelegramFile(fileId), message.caption, now);
}

async function handleMessage(db: SupabaseClient, message: TelegramMessage): Promise<void> {
  const now = new Date();
  let reply: BotReply | null = null;
  if (message.voice) reply = await replyToVoice(db, message.voice, now);
  else if (message.photo?.length || message.document) reply = await replyToFile(db, message, now);
  else if (isForwardedText(message)) reply = await replyToForwarded(db, message);
  else if (message.text) reply = toBotReply(await buildReply(db, message.text.trim(), now));
  if (reply) await sendTelegramMessage(reply.text, reply.buttons);
}

/** Botones de recordatorios, lista de la compra y hábitos: se actualiza el mensaje para que se vea qué se ha hecho. */
async function handleButton(db: SupabaseClient, callback: TelegramCallbackQuery): Promise<void> {
  const data = callback.data ?? "";
  if (!callback.message) {
    await answerTelegramButton(callback.id, "Este botón ya no funciona.");
    return;
  }
  const favoriteId = parseQuickButton(data);
  if (favoriteId !== null) {
    // La propuesta va en un mensaje nuevo para que la lista de favoritos siga ahí.
    const now = new Date();
    const proposal = await replyToQuickButton(buildContext(db, await loadOwnerId(db), now), favoriteId);
    if (!proposal) return void await answerTelegramButton(callback.id, "Este favorito ya no existe.");
    await sendTelegramMessage(proposal.text, proposal.buttons);
    await answerTelegramButton(callback.id, "¿Lo apunto?");
    return;
  }
  const reminderButton = parseReminderButton(data);
  if (reminderButton) {
    const messageId = callback.message.message_id;
    await editTelegramMessage(messageId, await applyReminderButton(db, reminderButton, new Date(), messageId));
    await answerTelegramButton(callback.id, reminderButton.action === "done" ? "Hecho" : "Pospuesto");
    return;
  }
  const result = await applyPersonalButton(db, data);
  if (!result) {
    await answerTelegramButton(callback.id, "Este botón ya no funciona.");
    return;
  }
  await editTelegramMessage(callback.message.message_id, result.message.text, result.message.buttons);
  await updateMessagesWithButton(db, data, result.message, callback.message.message_id);
  await answerTelegramButton(callback.id, result.toast);
}

Deno.serve(async (request) => {
  const db = createAdminClient();
  const expectedSecret = await getInternalSecret(db, "telegram_webhook_secret");
  if (request.headers.get("x-telegram-bot-api-secret-token") !== expectedSecret) {
    return new Response("Unauthorized", { status: 401 });
  }

  const update = await request.json();
  const sender = update.message?.from?.id ?? update.callback_query?.from?.id;
  // Telegram reintenta si no recibe un 200, así que se responde 200 siempre y los errores se cuentan por el chat.
  if (!update.message && !update.callback_query) return new Response("ok");
  if (!isAuthorizedUser(sender)) {
    // Queda en los logs para poder averiguar el ID de quien escribe sin depender de otros bots.
    console.warn(`Mensaje ignorado: el usuario de Telegram ${sender} no es TELEGRAM_USER_ID`);
    return new Response("ok");
  }
  try {
    if (!await isNewUpdate(db, update.update_id)) return new Response("ok");
    if (update.callback_query) await handleButton(db, update.callback_query);
    else await handleMessage(db, update.message);
  } catch (error) {
    console.error(error);
    await sendTelegramMessage(`Algo ha fallado: ${describeError(error)}`)
      .catch((sendError) => console.error("Tampoco se pudo avisar por Telegram", sendError));
  }
  return new Response("ok");
});
