// Importación opcional desde el correo: busca solo los tipos elegidos, propone lo que encuentra y no guarda nada en el resto
// de la aplicación hasta que el usuario lo revisa. Nada de esto sale hacia Groq ni a ningún otro servicio.
import { CalendarNotConnectedError, createEvent } from "./calendar.ts";
import type { Context } from "./candidates.ts";
import { EMAIL_TYPES, type EmailType, extractFromMail, type Mail } from "./email-extraction.ts";
import { UserFacingError } from "./errors.ts";
import { type Input, readAmount, readChoice, readDate, readId, readOptionalDate, readText } from "./fields.ts";
import { GmailPermissionError, searchMails } from "./gmail.ts";
import { madridClock } from "./madrid-time.ts";
import { writePlanned } from "./money-plan.ts";
import { createOrder } from "./orders.ts";
import { findOwned, listOwned, type OwnedTable } from "./owned.ts";
import { loadPreferences, savePreferences } from "./preferences.ts";

const SEARCH_DAYS = 30;
const MAX_MAILS = 50;

export interface EmailCandidate {
  id: number;
  kind: EmailType;
  sender: string;
  subject: string;
  received_on: string;
  merchant: string | null;
  reference: string | null;
  amount: number | null;
  happens_on: string | null;
  status: "proposed" | "accepted" | "dismissed";
}
const CANDIDATES: OwnedTable<EmailCandidate> = {
  table: "email_candidates",
  columns: "id,kind,sender,subject,received_on,merchant,reference,amount,happens_on,status",
  what: "lo encontrado en el correo",
  order: "received_on",
};

/** De dónde salen los correos. En las pruebas es una lista inventada; aquí, Gmail con permiso de solo lectura. */
export type MailSource = (context: Context, query: string) => Promise<Mail[]>;
const gmailSource: MailSource = ({ db }, query) => searchMails(db, query, MAX_MAILS);

export async function loadEmailImport({ db, ownerId }: Context) {
  const [{ email_types }, candidates] = await Promise.all([
    loadPreferences(db, ownerId),
    listOwned(db, ownerId, CANDIDATES, { status: "proposed" }),
  ]);
  return {
    types: Object.entries(EMAIL_TYPES).map(([id, { label }]) => ({ id, label })),
    selected: email_types,
    candidates: candidates.reverse(),
  };
}

export const searchFor = (types: EmailType[]) =>
  `newer_than:${SEARCH_DAYS}d {${
    types.flatMap((type) => EMAIL_TYPES[type].search).map((word) => `subject:${word}`).join(" ")
  }}`;

async function readMails(context: Context, types: EmailType[], source: MailSource): Promise<Mail[]> {
  try {
    return await source(context, searchFor(types));
  } catch (error) {
    if (error instanceof CalendarNotConnectedError) {
      throw new UserFacingError("Google no está conectado, así que no puedo mirar tu correo. Conéctalo en Ajustes.");
    }
    if (error instanceof GmailPermissionError) throw new UserFacingError(error.message);
    throw error;
  }
}

/** Busca y guarda lo nuevo como propuesta. Devuelve cuántas hay nuevas. */
export async function scanMail(context: Context, source: MailSource = gmailSource): Promise<{ found: number }> {
  const { db, ownerId, now } = context, { email_types: types } = await loadPreferences(db, ownerId);
  if (!types.length) throw new UserFacingError("Elige antes qué tipos de correo quieres que busque.");
  // Del más antiguo al más nuevo: entre varios correos del mismo pedido, se queda el primero.
  const mails = (await readMails(context, types, source)).filter((mail) => mail.date && mail.date <= now)
    .sort((a, b) => a.date!.getTime() - b.date!.getTime());
  let found = 0;
  for (const mail of mails) {
    const received_on = madridClock(mail.date!).localDate, extracted = extractFromMail(mail, types, received_on);
    if (!extracted) continue;
    const { data, error } = await db.from("email_candidates").upsert({
      ...extracted,
      owner_id: ownerId,
      message_id: mail.id,
      sender: mail.from.slice(0, 200),
      subject: mail.subject.slice(0, 300),
      received_on,
    }, { onConflict: "owner_id,dedupe_key", ignoreDuplicates: true }).select("id");
    // 23505: el mismo mensaje con otra clave (se eligieron otros tipos). Ya está propuesto o resuelto.
    if (error && error.code !== "23505") throw new Error(`No se pudo guardar lo del correo: ${error.message}`);
    found += data?.length ?? 0;
  }
  return { found };
}

/** Lo que se guarda al aceptar, con lo que el usuario haya corregido. Se valida antes de tocar nada. */
function readAcceptance({ ownerId, today }: Context, candidate: EmailCandidate, input: Input) {
  const { kind, id } = candidate, name = readText(input.merchant, "el nombre", 100);
  if (kind === "order") {
    const amount = input.amount, reference = candidate.reference, ordered_on = candidate.received_on;
    return (context: Context) => createOrder(context, { merchant: name, amount, reference, ordered_on });
  }
  if (kind === "invoice") {
    const amount = readAmount(input.amount), planned_on = readDate(input.happens_on, "la fecha de cobro");
    return (context: Context) => writePlanned(context, { direction: "out", description: name, amount, planned_on });
  }
  if (kind === "commitment") {
    const scheduled_on = readOptionalDate(input.happens_on, "la fecha") ?? today;
    return async ({ db }: Context) => {
      const { error } = await db.from("tasks").insert({ text: name, scheduled_on });
      if (error) throw new Error(`No se pudo crear la tarea: ${error.message}`);
    };
  }
  const date = readDate(input.happens_on, "la fecha");
  // Con identificador propio, repetirlo no crea dos eventos.
  const eventId = `correo${ownerId.replaceAll("-", "")}${id}`;
  return ({ db }: Context) => createEvent(db, { kind: "calendar_create_all_day", title: name, date }, eventId);
}

/** Pasa de un estado a otro solo si nadie lo ha hecho antes: dos pulsaciones no guardan dos veces. */
async function move({ db, ownerId }: Context, id: number, from: string, changes: Input): Promise<boolean> {
  const { data, error } = await db.from("email_candidates").update(changes).eq("owner_id", ownerId).eq("id", id)
    .eq("status", from).select("id");
  if (error) throw new Error(`No se pudo cambiar lo encontrado en el correo: ${error.message}`);
  return data.length === 1;
}

async function accept(context: Context, input: Input): Promise<void> {
  const candidate = await findOwned(context.db, context.ownerId, CANDIDATES, readId(input.id));
  const save = readAcceptance(context, candidate, input);
  if (!await move(context, candidate.id, "proposed", { status: "accepted" })) {
    throw new UserFacingError("Esto ya estaba resuelto.");
  }
  try {
    await save(context);
  } catch (error) {
    await move(context, candidate.id, "accepted", { status: "proposed" });
    if (error instanceof CalendarNotConnectedError) throw new UserFacingError(error.message);
    throw error;
  }
}

/** Quitar un tipo retira también lo que estaba propuesto de él. */
async function chooseTypes({ db, ownerId }: Context, input: Input): Promise<void> {
  const known = Object.keys(EMAIL_TYPES) as EmailType[];
  const types = Array.isArray(input.types)
    ? input.types.map((type) => readChoice(type, known, "un tipo de correo"))
    : [];
  await savePreferences(db, ownerId, { email_types: types });
  const removed = known.filter((type) => !types.includes(type));
  const { error } = await db.from("email_candidates").delete().eq("owner_id", ownerId).eq("status", "proposed")
    .in("kind", removed);
  if (error) throw new Error(`No se pudo retirar lo propuesto: ${error.message}`);
}

export async function writeEmailImport(context: Context, input: Input): Promise<object | void> {
  if (input.action === "types") return await chooseTypes(context, input);
  if (input.action === "scan") return await scanMail(context);
  if (input.action === "accept") return await accept(context, input);
  if (input.action !== "dismiss") throw new UserFacingError("No sé qué hacer con ese correo.");
  // Descartado: se olvida el contenido y queda solo la clave, para no volver a proponerlo.
  const changes = { status: "dismissed", sender: "", subject: "", merchant: null, reference: null, amount: null };
  await move(context, readId(input.id), "proposed", changes);
}
