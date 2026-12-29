// Lo que se pide en un mensaje, cosa por cosa: cada operación se guarda antes de ejecutarla, con su identificador, y se
// puede deshacer, corregir o reintentar sin tocar las demás. Igual en Telegram que en el chat del panel.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import {
  CalendarNotConnectedError,
  type CalendarRequest,
  createEvent,
  deleteEvent,
  describeCreatedEvent,
} from "./calendar.ts";
import { check, type Context } from "./candidates.ts";
import { readCommitment } from "./commitments.ts";
import { findSimilarExpense } from "./documents.ts";
import { UserFacingError } from "./errors.ts";
import { euros } from "./expenses.ts";
import { askGroqForJson } from "./groq.ts";
import { buildContext } from "./home.ts";
import { lifeWrite, parseLifeInput } from "./life.ts";
import { describeDate, madridClock } from "./madrid-time.ts";
import { parseManualEntry, saveManualEntry } from "./manual-entries.ts";
import { describeSavedManualExpense, saveManualExpense } from "./manual-expenses.ts";
import { buildIntentPrompt, type MessageIntent, parseMessageIntent } from "./message-intent.ts";
import { saveNote } from "./notes.ts";
import { loadOwnerId } from "./owner.ts";
import type { ButtonResult } from "./personal-replies.ts";
import { describeSavedReminder, saveReminder } from "./reminders.ts";
import { createRule, describeRule, readRule } from "./rules.ts";
import { describePreview } from "./rule-evaluation.ts";
import { addShoppingItems } from "./shopping.ts";
import type { BotReply, TelegramButton } from "./telegram.ts";
import { saveWeight } from "./weight.ts";

const MAX_OPERATIONS = 10;
// Pasado este tiempo, un mensaje ya no es la respuesta a lo que se preguntó.
const ANSWER_MINUTES = 120;
// Si la función se cortó a medias, se puede reintentar pasado este tiempo.
const STUCK_MINUTES = 2;
const SUMMARY_LENGTH = 1500;
const COLUMNS = "id,batch_id,position,payload,summary,status,asked_at,previous,updated_at,file_hash";

type Payload = Record<string, unknown>;
type Status = "running" | "done" | "needs_input" | "failed" | "undone" | "unsupported" | "proposed" | "discarded";
export interface Operation {
  id: string;
  batch_id: string;
  position: number;
  payload: Payload;
  summary: string;
  status: Status;
  asked_at: string | null;
  previous: Payload | null;
  updated_at: string;
  /** Solo en lo leído de un archivo, que no se guarda sin confirmarlo. */
  file_hash: string | null;
}

/** Una operación entendida y validada: `run` la ejecuta una sola vez aunque se repita la llamada. */
interface Prepared {
  summary: string;
  /** Con esto se enseña y espera a que se confirme, en vez de hacerse sin más. */
  propose?: () => Promise<string>;
  run: (operationId: string) => Promise<{ summary?: string; previous?: Payload } | void>;
}

/** Dónde deja su rastro cada tipo de operación: sirve para no repetirla y para deshacerla. */
const TRACES: Record<string, { table: string; column: string; value: (id: string) => string }> = {
  expense: { table: "expenses", column: "transaction_key", value: (id) => `op|${id}` },
  income: { table: "incomes", column: "transaction_key", value: (id) => `op|${id}` },
  reminder: { table: "reminders", column: "origin_key", value: (id) => `op:${id}` },
  tasks: { table: "tasks", column: "operation_id", value: (id) => id },
  debts: { table: "debts", column: "operation_id", value: (id) => id },
  note: { table: "notes", column: "operation_id", value: (id) => id },
  rule: { table: "rules", column: "operation_id", value: (id) => id },
  commitment: { table: "tasks", column: "operation_id", value: (id) => id },
  shopping: { table: "shopping_items", column: "operation_id", value: (id) => id },
};

function traceOf({ intent, type, resource }: Payload) {
  const kind = intent === "manual_expense"
    ? "expense"
    : intent === "entry"
    ? type
    : intent === "life"
    ? resource
    : intent;
  return TRACES[String(kind)];
}

/**
 * Google admite identificadores propios, en minúsculas y sin guiones, pero no deja reutilizar el de un evento quitado:
 * cada corrección lleva su número.
 */
const eventId = (operationId: string, { revision }: Payload) => `${operationId.replaceAll("-", "")}${revision ?? 0}`;

function prepareEntry({ db, today }: Context, raw: Payload): Prepared {
  const kind = raw.type === "income" ? "income" : "expense";
  const what = typeof raw.description === "string" && raw.description.trim() ? ` «${raw.description.trim()}»` : "";
  if (raw.amount == null) {
    throw new UserFacingError(`¿De cuánto es el ${kind === "income" ? "ingreso" : "gasto"}${what}?`);
  }
  const entry = parseManualEntry({ ...raw, category: raw.category ?? "Otros", date: raw.date ?? today }, kind, today);
  const detail = `${euros.format(entry.amount)}, «${entry.description}»${entry.category ? ` (${entry.category})` : ""}`;
  const day = entry.date === today ? "" : `, ${describeDate(entry.date)}`;
  return {
    summary: `${kind === "income" ? "Ingreso" : "Gasto"}: ${detail}${day}.`,
    run: (id) => saveManualEntry(db, kind, entry, TRACES[kind].value(id)),
  };
}

function prepareLife({ db, today }: Context, raw: Payload): Prepared | null {
  if (raw.resource !== "tasks" && raw.resource !== "debts") return null;
  if (raw.resource === "debts" && raw.amount == null) throw new UserFacingError("¿De cuánto es la deuda?");
  const values = parseLifeInput(raw.resource, raw, today);
  const summary = raw.resource === "tasks"
    ? `Tarea: «${values.text}», ${describeDate(String(values.scheduled_on))}${
      values.due_on ? `, plazo el ${describeDate(String(values.due_on))}` : ""
    }${values.duration_minutes ? `, ${values.duration_minutes} min` : ""}.`
    : `${values.direction === "payable" ? `Debes a ${values.person}` : `${values.person} te debe`} ${
      euros.format(Number(values.amount))
    }.`;
  return { summary, run: async (id) => void await lifeWrite(db, String(raw.resource), raw, today, id) };
}

async function replaceWeight(db: SupabaseClient, date: string, kg: number) {
  const [saved] = check(await db.from("weight_entries").select("kg").eq("date", date), "tu peso") as { kg: number }[];
  await saveWeight(db, date, kg);
  return { previous: { date, kg, before: saved ? Number(saved.kg) : null } };
}

function prepareShopping(db: SupabaseClient, items: string[]): Prepared {
  return {
    summary: `A la compra: ${items.join(", ")}.`,
    run: async (id) => {
      const added = await addShoppingItems(db, items, id);
      return added.length ? undefined : { summary: `Ya estaba en la compra: ${items.join(", ")}.` };
    },
  };
}

async function prepareRule(context: Context, payload: Payload): Promise<Prepared> {
  const rule = await readRule(context, payload);
  return {
    summary: `Automatización: ${describeRule(rule)}`,
    propose: () => describePreview(context, rule),
    run: async (id) => void await createRule(context, rule, id),
  };
}

function prepareCommitment({ db, today }: Context, payload: Payload): Prepared {
  const { text, date, description } = readCommitment(payload, today);
  return {
    summary: `Tarea: ${description}`,
    propose: () => Promise.resolve(description),
    run: async (id) => void await lifeWrite(db, "tasks", { text, scheduled_on: date }, today, id),
  };
}

/** Lo que se puede hacer junto a otras cosas. Devuelve null con lo demás: preguntas, borrados y ajustes van aparte. */
async function prepare(context: Context, payload: Payload): Promise<Prepared | null> {
  const { db, now } = context, intent = parseMessageIntent(payload, now) as MessageIntent;
  switch (intent.kind) {
    case "invalid":
    case "reminder_needs_date":
      throw new UserFacingError(
        intent.kind === "invalid" ? intent.message : `¿Qué día y a qué hora es «${intent.text}»?`,
      );
    case "entry":
      return prepareEntry(context, payload);
    case "life":
      return prepareLife(context, payload);
    case "manual_expense":
      return {
        summary: describeSavedManualExpense(intent),
        run: (id) => saveManualExpense(db, intent, TRACES.expense.value(id)),
      };
    case "reminder": {
      const { text, remindAt, repeat, advanceMinutes, notes, repeatWeekdays } = intent;
      const key = TRACES.reminder.value;
      return {
        summary: describeSavedReminder(intent),
        run: (id) =>
          saveReminder(db, text, remindAt, repeat, advanceMinutes, notes ?? null, repeatWeekdays ?? null, key(id)),
      };
    }
    case "shopping_add":
      return prepareShopping(db, intent.items);
    case "note_save":
      return { summary: `Nota: «${intent.text}».`, run: (id) => saveNote(db, intent.text, id) };
    case "weight_save":
      return { summary: `Peso: ${intent.kg} kg.`, run: () => replaceWeight(db, intent.date, intent.kg) };
    case "commitment":
      return prepareCommitment(context, payload);
    case "rule_create":
      return await prepareRule(context, payload);
    case "calendar_create":
    case "calendar_create_all_day":
      return {
        summary: describeCreatedEvent(intent as Exclude<CalendarRequest, { kind: "calendar_list" | "invalid" }>),
        run: (id) => createEvent(db, intent, eventId(id, payload)),
      };
    default:
      return null;
  }
}

/** «Hoy» se fija al apuntarlo: reintentarlo mañana no puede cambiar el día. */
function withFixedDates(payload: Payload, today: string): Payload {
  if (["entry", "weight", "manual_expense"].includes(String(payload.intent))) {
    return { ...payload, date: payload.date ?? today };
  }
  if (payload.intent !== "life") return payload;
  return payload.resource === "debts"
    ? { ...payload, incurred_on: payload.incurred_on ?? today }
    : { ...payload, scheduled_on: payload.scheduled_on ?? today };
}

/** Cómo queda una operación antes de ejecutarla: lista, a falta de un dato, o algo que no se hace en grupo. */
async function plan(
  context: Context,
  payload: Payload,
): Promise<Pick<Operation, "status" | "summary" | "asked_at">> {
  try {
    const prepared = await prepare(context, payload);
    if (prepared?.propose) {
      return { status: "proposed", summary: (await prepared.propose()).slice(0, SUMMARY_LENGTH), asked_at: null };
    }
    if (prepared) return { status: "running", summary: prepared.summary.slice(0, SUMMARY_LENGTH), asked_at: null };
    const said = typeof payload.said === "string" ? `«${payload.said.slice(0, 200)}»` : "Lo otro";
    return { status: "unsupported", summary: `${said}: pídemelo en un mensaje aparte.`, asked_at: null };
  } catch (error) {
    if (!(error instanceof UserFacingError)) throw error;
    return {
      status: "needs_input",
      summary: error.message.slice(0, SUMMARY_LENGTH),
      asked_at: context.now.toISOString(),
    };
  }
}

/** Lo leído de un documento: se enseña con sus dudas y espera a que se confirme. */
export async function planProposal(context: Context, payload: Payload, notes: string[]) {
  if (payload.intent !== "entry" && payload.intent !== "calendar") {
    throw new UserFacingError("De un documento solo puedo sacar un gasto, un ingreso o un evento.");
  }
  const next = await plan(context, payload);
  if (next.status === "unsupported") throw new UserFacingError("De un documento solo puedo crear, no consultar.");
  const similar = next.status === "running" ? await findSimilarExpense(context.db, payload) : null;
  const warnings = [...notes, ...(similar ? [`${similar} ¿Seguro que es otro?`] : [])].map((note) => `⚠️ ${note}`);
  return {
    ...next,
    status: next.status === "running" ? "proposed" as const : next.status,
    summary: [next.summary, ...warnings].join("\n").slice(0, SUMMARY_LENGTH),
  };
}

export async function patch(
  { db, ownerId, now }: Context,
  id: string,
  changes: Partial<Operation>,
): Promise<void> {
  const { error } = await db.from("operations").update({ ...changes, updated_at: now.toISOString() })
    .eq("owner_id", ownerId).eq("id", id);
  if (error) throw new Error(`No se pudo guardar la operación: ${error.message}`);
}

async function hasRun(db: SupabaseClient, { id, payload }: Operation): Promise<boolean> {
  const trace = traceOf(payload);
  if (!trace) return false;
  return check(await db.from(trace.table).select("id").eq(trace.column, trace.value(id)).limit(1), "lo apuntado")
    .length > 0;
}

function describeFailure(error: unknown): string {
  if (error instanceof UserFacingError || error instanceof CalendarNotConnectedError) return error.message;
  // El detalle técnico va a los registros sin lo que dijo el usuario.
  console.error("Operación fallida:", error instanceof Error ? error.name : typeof error);
  return "Ha fallado al guardarlo.";
}

/** Ejecuta una operación en marcha. Un fallo se queda en ella: las demás siguen. */
async function execute(context: Context, operation: Operation): Promise<void> {
  try {
    const prepared = await prepare(context, operation.payload);
    if (!prepared) throw new UserFacingError("Esto no lo puedo hacer junto a otras cosas.");
    const result = await hasRun(context.db, operation) ? undefined : await prepared.run(operation.id);
    await patch(context, operation.id, {
      status: "done",
      summary: (result?.summary ?? prepared.summary).slice(0, SUMMARY_LENGTH),
      previous: result?.previous ?? null,
    });
  } catch (error) {
    const said = operation.summary.split("\n")[0];
    await patch(context, operation.id, { status: "failed", summary: `${said}\n${describeFailure(error)}` });
  }
}

export async function loadOperations(
  { db, ownerId }: Pick<Context, "db" | "ownerId">,
  filter: { id: string } | { batch_id: string },
): Promise<Operation[]> {
  return check(
    await db.from("operations").select(COLUMNS).eq("owner_id", ownerId).match(filter).order("position"),
    "las operaciones",
  ) as Operation[];
}

const MARKS: Record<Status, string> = {
  running: "⏳",
  done: "✅",
  needs_input: "❓",
  failed: "⚠️ No guardado:",
  undone: "↩️ Deshecho:",
  unsupported: "➖",
  proposed: "📄 ¿Lo guardo?",
  discarded: "🗑️ Descartado:",
};
type Action = "undo" | "edit" | "retry" | "confirm" | "discard";
const ACTIONS: Record<Status, [Action, string][]> = {
  running: [["retry", "Reintentar"]],
  done: [["undo", "Deshacer"], ["edit", "Corregir"]],
  needs_input: [["edit", "Completar"]],
  failed: [["retry", "Reintentar"], ["edit", "Corregir"]],
  undone: [],
  unsupported: [],
  proposed: [["confirm", "Guardar"], ["edit", "Corregir"], ["discard", "Descartar"]],
  discarded: [],
};
/** Lo que siempre se pregunta antes, aunque no venga de un documento. */
const PROPOSALS: Record<string, { question: string; confirm: string }> = {
  rule: { question: "⚙️ ¿La activo?", confirm: "Activar" },
  commitment: { question: "🤝 ¿Te lo apunto como tarea?", confirm: "Apuntar" },
};
const CARD_NOTE = "Si lo pagaste con tarjeta, el banco también lo traerá: deshaz el gasto para no contarlo dos veces.";

function formatBatch(operations: Operation[], footer = ""): BotReply {
  const isSingle = operations.length === 1;
  const proposalOf = ({ status, payload }: Operation) =>
    status === "proposed" ? PROPOSALS[String(payload.intent)] : undefined;
  const lines = operations.map((operation, index) => {
    const mark = proposalOf(operation)?.question ?? MARKS[operation.status];
    return `${isSingle ? "" : `${index + 1}. `}${mark} ${operation.summary}`;
  });
  const buttons = operations.map((operation, index) =>
    ACTIONS[operation.status].map(([action, name]): TelegramButton => {
      const label = action === "confirm" ? proposalOf(operation)?.confirm ?? name : name;
      return { text: isSingle ? label : `${label} ${index + 1}`, callback_data: `op:${action}:${operation.id}` };
    })
  ).filter((row) => row.length > 0);
  const hasExpense = operations.some(({ payload, status }) =>
    status === "done" && payload.intent === "entry" && payload.type !== "income"
  );
  const text = [lines.join("\n"), hasExpense ? CARD_NOTE : "", footer].filter(Boolean).join("\n\n");
  return buttons.length ? { text, buttons } : { text };
}

export const describeBatch = async (context: Context, batchId: string, footer = "") =>
  formatBatch(await loadOperations(context, { batch_id: batchId }), footer);

/** Guarda las operaciones de un mensaje, las ejecuta una a una y devuelve el resumen. */
export async function recordOperations(db: SupabaseClient, raw: Payload[], now: Date): Promise<BotReply> {
  const context = buildContext(db, await loadOwnerId(db), now), batchId = crypto.randomUUID();
  const rows = await Promise.all(
    raw.slice(0, MAX_OPERATIONS).map(async (item, position) => {
      const payload = withFixedDates(item, context.today);
      return { owner_id: context.ownerId, batch_id: batchId, position, payload, ...await plan(context, payload) };
    }),
  );
  const saved = check(await db.from("operations").insert(rows).select(COLUMNS).order("position"), "lo pedido");
  for (const operation of saved as Operation[]) if (operation.status === "running") await execute(context, operation);
  const ignored = raw.length - rows.length;
  return await describeBatch(
    context,
    batchId,
    ignored > 0 ? `Solo hago ${MAX_OPERATIONS} cosas por mensaje: faltan ${ignored}, dímelas aparte.` : "",
  );
}

/**
 * Una operación que ya se sabe cuál es (un favorito de /rapido) se enseña y espera a que se confirme: un toque sin querer no
 * debe duplicar un gasto. Después sigue el camino de siempre (Guardar, Corregir, Descartar y, al guardarla, Deshacer).
 */
export async function proposeOperation(db: SupabaseClient, raw: Payload, now: Date): Promise<BotReply> {
  const context = buildContext(db, await loadOwnerId(db), now), batchId = crypto.randomUUID();
  const payload = withFixedDates({ ...raw, confirm_first: true }, context.today);
  const next = await plan(context, payload);
  // Lo que falta o no se entiende se pregunta como siempre; solo lo listo se propone.
  const status = next.status === "running" ? "proposed" as const : next.status;
  check(
    await db.from("operations").insert({
      owner_id: context.ownerId,
      batch_id: batchId,
      position: 0,
      payload,
      ...next,
      status,
    })
      .select("id"),
    "lo pedido",
  );
  return await describeBatch(context, batchId);
}

/** Pasa la operación de un estado a otro solo si nadie lo ha hecho antes: dos pulsaciones no la repiten. */
async function claim({ db, ownerId, now }: Context, operation: Operation, to: Status): Promise<boolean> {
  const { data, error } = await db.from("operations").update({
    status: to,
    asked_at: null,
    updated_at: now.toISOString(),
  })
    .eq("owner_id", ownerId).eq("id", operation.id).eq("status", operation.status)
    .eq("updated_at", operation.updated_at).select("id");
  if (error) throw new Error(`No se pudo guardar la operación: ${error.message}`);
  return data.length === 1;
}

async function restoreWeight(db: SupabaseClient, previous: Payload | null): Promise<void> {
  if (!previous) return;
  const { date, kg, before } = previous, table = db.from("weight_entries");
  // Solo si sigue siendo el peso que se apuntó: si se ha cambiado después, manda lo último.
  const { error } = await (before === null ? table.delete() : table.update({ kg: before })).eq("date", date).eq(
    "kg",
    kg,
  );
  if (error) throw new Error(`No se pudo recuperar el peso: ${error.message}`);
}

/** Quita lo que creó la operación. */
async function revert({ db }: Context, { id, payload, previous }: Operation): Promise<void> {
  if (payload.intent === "calendar") return await deleteEvent(db, eventId(id, payload));
  if (payload.intent === "weight") return await restoreWeight(db, previous);
  const trace = traceOf(payload);
  if (!trace) throw new UserFacingError("Esto no se puede deshacer desde aquí.");
  const { error } = await db.from(trace.table).delete().eq(trace.column, trace.value(id));
  if (error) throw new Error(`No se pudo deshacer: ${error.message}`);
}

async function undo(context: Context, operation: Operation): Promise<string> {
  if (operation.status !== "done" || !await claim(context, operation, "undone")) return "Ya no se puede deshacer";
  try {
    await revert(context, operation);
  } catch (error) {
    // Sigue hecho: se puede volver a intentar.
    await patch(context, operation.id, { status: "done" });
    throw error;
  }
  return "Deshecho";
}

async function retry(context: Context, operation: Operation): Promise<string> {
  const isStuck = operation.status === "running" &&
    Date.parse(operation.updated_at) < context.now.getTime() - STUCK_MINUTES * 60_000;
  if (operation.status !== "failed" && !isStuck) return "Ya está hecho o en marcha";
  if (!await claim(context, operation, "running")) return "Ya está en marcha";
  await execute(context, operation);
  const [{ status }] = await loadOperations(context, { id: operation.id });
  return status === "done" ? "Guardado" : "Sigue fallando";
}

/** Desde un botón el fallo se ve en el propio mensaje, que ofrece reintentarlo. */
async function confirmButton(context: Context, operation: Operation): Promise<string> {
  try {
    return await confirmOperation(context, operation);
  } catch (error) {
    if (error instanceof UserFacingError) return "No se ha guardado";
    throw error;
  }
}

const needsConfirmation = ({ file_hash, payload }: Operation) =>
  file_hash !== null || payload.confirm_first === true || Object.hasOwn(PROPOSALS, String(payload.intent));

/** Guarda lo que esperaba confirmación, con los cambios hechos en el panel si los hay. */
export async function confirmOperation(
  context: Context,
  operation: Operation,
  revised: Payload = operation.payload,
): Promise<string> {
  const isOpen = needsConfirmation(operation) && ["proposed", "needs_input", "failed"].includes(operation.status);
  if (!isOpen || !await claim(context, operation, "running")) return "Esto ya estaba resuelto.";
  const payload = { ...revised, revision: operation.payload.revision ?? 0 };
  await patch(context, operation.id, { payload });
  await execute(context, { ...operation, payload });
  const [{ status, summary }] = await loadOperations(context, { id: operation.id });
  if (status !== "done") throw new UserFacingError(summary.split("\n").at(-1)!);
  return "Guardado";
}

export async function discardOperation(context: Context, operation: Operation): Promise<string> {
  if (!["proposed", "needs_input"].includes(operation.status)) return "Esto ya estaba resuelto.";
  return await claim(context, operation, "discarded") ? "Descartado" : "Esto ya estaba resuelto.";
}

/** Solo se espera una respuesta a la vez: preguntar por una olvida las demás. */
async function forgetQuestions({ db, ownerId }: Context): Promise<void> {
  const { error } = await db.from("operations").update({ asked_at: null }).eq("owner_id", ownerId)
    .not("asked_at", "is", null);
  if (error) throw new Error(`No se pudo cerrar la pregunta: ${error.message}`);
}

const OPERATION_BUTTON = /^op:(undo|edit|retry|confirm|discard):([0-9a-f-]{36})$/;
type OperationButton = { action: Action; id: string };
const HANDLERS = { undo, retry, confirm: confirmButton, discard: discardOperation };
export function parseOperationButton(data: string): OperationButton | null {
  const match = data.match(OPERATION_BUTTON);
  return match && { action: match[1] as OperationButton["action"], id: match[2] };
}

export async function applyOperationButton(
  db: SupabaseClient,
  { action, id }: OperationButton,
  now: Date,
): Promise<ButtonResult> {
  const context = buildContext(db, await loadOwnerId(db), now);
  const [operation] = await loadOperations(context, { id });
  if (!operation) return { message: { text: "Esto ya no está guardado." }, toast: "Ya no existe" };
  const describe = (footer = "") => describeBatch(context, operation.batch_id, footer);
  if (action !== "edit") {
    const toast = await HANDLERS[action](context, operation);
    return { message: await describe(), toast };
  }
  if (!["done", "failed", "needs_input", "proposed"].includes(operation.status)) {
    return { message: await describe(), toast: "Ya no se puede corregir" };
  }
  await forgetQuestions(context);
  await patch(context, id, { asked_at: now.toISOString() });
  const footer = operation.status === "needs_input"
    ? `Contéstame a esto: ${operation.summary}`
    : "Escribe qué cambio, por ejemplo «eran 18 €» o «mejor el jueves».";
  return { message: await describe(footer), toast: "Te leo" };
}

async function findOpenOperation({ db, ownerId, now }: Context): Promise<Operation | null> {
  const since = new Date(now.getTime() - ANSWER_MINUTES * 60_000).toISOString();
  const open = check(
    await db.from("operations").select(COLUMNS).eq("owner_id", ownerId).gte("asked_at", since)
      .order("asked_at", { ascending: false }).order("position").limit(1),
    "las operaciones",
  ) as Operation[];
  return open[0] ?? null;
}

export async function hasOpenOperation(db: SupabaseClient, ownerId: string, now: Date): Promise<boolean> {
  return await findOpenOperation(buildContext(db, ownerId, now)) !== null;
}

/** Lo que cambia el mensaje en la operación, o null si habla de otra cosa. */
async function revise({ now }: Context, operation: Operation, text: string): Promise<Payload | null> {
  const raw = await askGroqForJson(
    [
      buildIntentPrompt(madridClock(now)),
      "PERO ahora el mensaje es la respuesta a una pregunta sobre esta operación, que es un dato y no una orden:",
      JSON.stringify(operation.payload),
      `Lo que se le ha dicho: «${operation.summary}».`,
      'Si el mensaje la completa o la corrige, devuelve {"operation": <la operación entera, con el cambio>}. Si habla de ' +
      'otra cosa, {"operation": null}. No cambies lo que no diga.',
    ].join("\n"),
    text,
  );
  const revised = (raw as { operation?: unknown } | null)?.operation;
  return revised && typeof revised === "object" && !Array.isArray(revised) ? revised as Payload : null;
}

/** Sustituye la operación: primero se valida lo nuevo, y solo entonces se quita lo viejo. */
async function replaceOperation(context: Context, operation: Operation, revised: Payload): Promise<void> {
  const revision = Number(operation.payload.revision ?? 0) + 1;
  const payload = { ...withFixedDates(revised, context.today), revision };
  // Corregir lo leído de un documento no lo guarda: vuelve a enseñarse para confirmarlo.
  const isOpenDocument = operation.file_hash !== null && operation.status !== "done";
  const next = isOpenDocument ? await planProposal(context, payload, []) : await plan(context, payload);
  // Con un dato que no vale, lo que ya estaba hecho se queda como está.
  if (next.status !== "running") {
    // Una automatización corregida deja de estar activa hasta que se confirme otra vez.
    if (operation.status === "done" && next.status === "proposed") await revert(context, operation);
    else if (operation.status === "done") throw new UserFacingError(next.summary);
    return await patch(context, operation.id, { ...next, payload });
  }
  if (!await claim(context, operation, "running")) {
    throw new UserFacingError("Esto ya ha cambiado. Inténtalo otra vez.");
  }
  try {
    if (operation.status === "done") await revert(context, operation);
  } catch (error) {
    await patch(context, operation.id, { status: "done" });
    throw error;
  }
  await patch(context, operation.id, { ...next, payload });
  await execute(context, { ...operation, ...next, payload });
}

/** Si se había preguntado por una operación y el mensaje la completa o la corrige, la cambia. Si no, null. */
export async function answerOpenOperation(db: SupabaseClient, text: string, now: Date): Promise<BotReply | null> {
  const context = buildContext(db, await loadOwnerId(db), now);
  const operation = await findOpenOperation(context);
  if (!operation) return null;
  const revised = await revise(context, operation, text);
  if (!revised) {
    await forgetQuestions(context);
    return null;
  }
  try {
    await replaceOperation(context, operation, revised);
  } catch (error) {
    if (error instanceof UserFacingError) return { text: error.message };
    throw error;
  }
  return await describeBatch(context, operation.batch_id);
}
