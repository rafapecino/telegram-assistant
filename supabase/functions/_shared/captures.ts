// Del archivo a la operación propuesta: la misma en Telegram, con botones, que en el panel, con un formulario.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { check, type Context } from "./candidates.ts";
import { type DocumentPayload, findSimilarExpense, hashFile, inspectFile, readDocument } from "./documents.ts";
import { UserFacingError } from "./errors.ts";
import { type Input, readChoice } from "./fields.ts";
import { buildContext } from "./home.ts";
import {
  answerOpenOperation,
  confirmOperation,
  describeBatch,
  discardOperation,
  loadOperations,
  type Operation,
  patch,
  planProposal,
} from "./operations.ts";
import { loadOwnerId } from "./owner.ts";
import type { BotReply } from "./telegram.ts";

const UNREADABLE = "No he podido leer el documento. Dime tú qué es, por ejemplo «15 € en la farmacia el lunes».";
const EMPTY: DocumentPayload = { intent: "entry", type: "expense", amount: null, description: "Compra" };

async function findByHash({ db, ownerId }: Context, file_hash: string): Promise<Operation | null> {
  const rows = check(
    await db.from("operations").select("id").eq("owner_id", ownerId).eq("file_hash", file_hash),
    "los documentos",
  ) as { id: string }[];
  return rows.length ? (await loadOperations({ db, ownerId }, { id: rows[0].id }))[0] : null;
}

/** Guarda la propuesta. Si el archivo ya se subió, vuelve a ser la misma operación. */
async function capture(context: Context, bytes: Uint8Array<ArrayBuffer>) {
  const format = inspectFile(bytes), file_hash = await hashFile(bytes);
  const known = await findByHash(context, file_hash);
  if (known && ["done", "running", "proposed"].includes(known.status)) {
    return { operation: known, isRepeated: true, isReadable: true };
  }
  const reading = await readDocument(bytes, format, context.today);
  // Si ya se creó y se deshizo, es otra versión de lo mismo (ver eventId en operations.ts).
  const payload = { ...(reading?.payload ?? EMPTY), revision: known ? Number(known.payload.revision ?? 0) + 1 : 0 };
  const proposal = await planProposal(context, payload, reading?.notes ?? []);
  const changes = { ...proposal, ...(reading ? {} : { summary: UNREADABLE }), payload };
  if (known) await patch(context, known.id, changes);
  else {
    const row = { ...changes, owner_id: context.ownerId, batch_id: crypto.randomUUID(), position: 0, file_hash };
    // Dos subidas a la vez del mismo archivo dejan una sola propuesta.
    const { error } = await context.db.from("operations").insert(row);
    if (error && error.code !== "23505") throw new Error(`No se pudo guardar la propuesta: ${error.message}`);
  }
  return { operation: (await findByHash(context, file_hash))!, isRepeated: false, isReadable: reading !== null };
}

/** Foto o archivo mandado por Telegram. El pie de foto sirve para completar o corregir lo leído. */
export async function replyToDocument(
  db: SupabaseClient,
  file: Blob,
  caption: string | undefined,
  now: Date,
): Promise<BotReply> {
  const context = buildContext(db, await loadOwnerId(db), now);
  try {
    const { operation, isRepeated } = await capture(context, new Uint8Array(await file.arrayBuffer()));
    if (isRepeated) return await describeBatch(context, operation.batch_id, "Este archivo ya me lo habías mandado.");
    if (caption?.trim()) {
      await patch(context, operation.id, { asked_at: now.toISOString() });
      const completed = await answerOpenOperation(db, caption.trim(), now);
      if (completed) return completed;
    }
    return await describeBatch(context, operation.batch_id);
  } catch (error) {
    if (error instanceof UserFacingError) return { text: error.message };
    throw error;
  }
}

/** Lo mismo desde el panel: devuelve los campos para el formulario. */
export async function captureForPanel(context: Context, bytes: Uint8Array<ArrayBuffer>) {
  const { operation, isRepeated, isReadable } = await capture(context, bytes);
  const { id, payload, summary, status } = operation;
  // En el panel se contesta en el formulario, no en el siguiente mensaje del chat.
  if (operation.asked_at) await patch(context, id, { asked_at: null });
  return {
    id,
    isReadable,
    kind: payload.intent === "calendar" ? "event" : "expense",
    values: payload,
    notes: isReadable ? summary.split("\n").slice(1) : [],
    alreadySaved: isRepeated && status !== "proposed" ? summary : null,
  };
}

function readFormPayload(input: Input): DocumentPayload {
  if (readChoice(input.kind, ["expense", "event"], "qué es") === "expense") {
    const { amount, description, category, date } = input;
    return { intent: "entry", type: "expense", amount, description, category, date };
  }
  const { title, date, local_datetime } = input;
  return {
    intent: "calendar",
    action: "create",
    title,
    ...(local_datetime ? { local_datetime, duration_minutes: 60 } : { date }),
  };
}

/** Guarda lo revisado en el formulario. Lo que parece repetido se avisa una vez antes de apuntarlo. */
export async function resolveCapture(context: Context, input: Input): Promise<{ message: string }> {
  const [operation] = typeof input.id === "string" && /^[0-9a-f-]{36}$/.test(input.id)
    ? await loadOperations(context, { id: input.id })
    : [];
  if (!operation) throw new UserFacingError("Este documento ya no está. Súbelo otra vez.");
  if (input.action === "discard") {
    await discardOperation(context, operation);
    return { message: "Vale, no guardo nada." };
  }
  const payload = readFormPayload(input);
  const proposal = await planProposal(context, payload, []);
  if (proposal.status !== "proposed") throw new UserFacingError(proposal.summary);
  if (input.accept_duplicate !== true) {
    const similar = await findSimilarExpense(context.db, {
      ...payload,
      amount: Number(String(payload.amount).replace(",", ".")),
    });
    if (similar) throw new UserFacingError(`${similar} Si es otro, marca «No es el mismo».`);
  }
  return { message: await confirmOperation(context, operation, payload) };
}
