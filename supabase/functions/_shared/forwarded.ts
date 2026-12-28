// Un mensaje reenviado al bot se guarda como nota, sin pasar por el modelo: es el texto de otra persona, no una orden
// («recuérdame…» dentro de un reenvío no debe crear nada), y así tampoco sale a ningún tercero.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { MAX_NOTE_LENGTH } from "./notes.ts";
import type { ButtonResult } from "./personal-replies.ts";
import { formatMadridDateTime } from "./madrid-time.ts";
import { saveReminder, snoozeUntil } from "./reminders.ts";
import type { BotReply } from "./telegram.ts";

const PREVIEW_LENGTH = 80;
const BUTTON = /^forwarded:remind:(\d+)$/;

/** Origen del reenvío tal como lo manda Telegram (Bot API 7.0 en adelante). */
export type ForwardOrigin =
  | { type: "user"; sender_user: { first_name: string; last_name?: string } }
  | { type: "hidden_user"; sender_user_name: string }
  | { type: "chat"; sender_chat: { title?: string } }
  | { type: "channel"; chat: { title?: string } };

export interface ForwardedMessage {
  text: string;
  forward_origin: ForwardOrigin;
}

export function isForwardedText(
  message: { text?: string; forward_origin?: ForwardOrigin },
): message is ForwardedMessage {
  return Boolean(message.forward_origin && message.text?.trim());
}

export function describeForwardOrigin(origin: ForwardOrigin): string | null {
  const name = origin.type === "user"
    ? [origin.sender_user.first_name, origin.sender_user.last_name].filter(Boolean).join(" ")
    : origin.type === "hidden_user"
    ? origin.sender_user_name
    : origin.type === "chat"
    ? origin.sender_chat.title
    : origin.chat.title;
  return name?.trim() || null;
}

/** Texto de la nota: el mensaje entero (hasta el límite de las notas) y, si se sabe, de quién era. */
export function forwardedNoteText(message: ForwardedMessage): { text: string; isTruncated: boolean } {
  const origin = describeForwardOrigin(message.forward_origin);
  const suffix = origin ? `\n(Reenviado de ${origin})` : "";
  const body = message.text.trim();
  const room = MAX_NOTE_LENGTH - suffix.length;
  return { text: `${body.slice(0, room)}${suffix}`, isTruncated: body.length > room };
}

export async function replyToForwarded(db: SupabaseClient, message: ForwardedMessage): Promise<BotReply> {
  const { text, isTruncated } = forwardedNoteText(message);
  const { data, error } = await db.from("notes").insert({ text }).select("id").single();
  if (error) throw new Error(`No se pudo guardar la nota: ${error.message}`);
  const body = message.text.trim();
  const preview = body.length > PREVIEW_LENGTH ? `${body.slice(0, PREVIEW_LENGTH)}…` : body;
  return {
    text: `📝 Guardado en notas: «${preview}»${
      isTruncated ? `\nEra largo: he guardado los primeros ${MAX_NOTE_LENGTH} caracteres.` : ""
    }`,
    buttons: [[{ text: "⏰ Recordármelo mañana 9:00", callback_data: `forwarded:remind:${data.id}` }]],
  };
}

export function parseForwardedButton(data: string): number | null {
  const match = data.match(BUTTON);
  return match ? Number(match[1]) : null;
}

/** Convierte la nota en un recordatorio de mañana a las 9:00. Pulsarlo dos veces deja uno solo (clave de origen). */
export async function applyForwardedButton(db: SupabaseClient, noteId: number, now: Date): Promise<ButtonResult> {
  const { data: note, error } = await db.from("notes").select("text").eq("id", noteId).maybeSingle();
  if (error) throw new Error(`No se pudo leer la nota: ${error.message}`);
  if (!note) return { message: { text: "Esa nota ya no existe." }, toast: "No existe" };
  const remindAt = snoozeUntil("tomorrow", now);
  // Sin aviso previo: el propio recordatorio ya es de mañana a primera hora.
  await saveReminder(db, note.text, remindAt, null, 0, null, null, `forwarded:${noteId}`);
  return {
    message: { text: `📝 ${note.text}\n\n⏰ Te lo recordaré el ${formatMadridDateTime(remindAt)}.` },
    toast: "Recordatorio creado",
  };
}
