// Favoritos de /rapido: lo que se apunta casi igual cada día («café 1,50 €», «sacar la basura»). Se crean en el panel y en
// Telegram salen como botones; al pulsar uno se propone la operación y solo se guarda al confirmar.
import type { Context } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { EXPENSE_CATEGORIES } from "./expenses.ts";
import { type Input, readChoice, readId, readText } from "./fields.ts";
import { parseManualEntry } from "./manual-entries.ts";
import { MAX_NOTE_LENGTH } from "./notes.ts";
import { proposeOperation } from "./operations.ts";
import { deleteOwned, insertOwned, listOwned, type OwnedTable } from "./owned.ts";
import type { BotReply, TelegramButton } from "./telegram.ts";

export const MAX_FAVORITES = 30;
const MAX_LABEL = 40;
const KINDS = ["expense", "task", "note"] as const;
type Kind = typeof KINDS[number];
type Payload = Record<string, unknown>;

export interface Favorite {
  id: number;
  label: string;
  payload: Payload;
}
const FAVORITES: OwnedTable<Favorite> = {
  table: "quick_favorites",
  columns: "id,label,payload",
  what: "los favoritos",
};

const KIND_OF_PAYLOAD = (payload: Payload): Kind =>
  payload.intent === "entry" ? "expense" : payload.intent === "life" ? "task" : "note";

/**
 * La operación que se propondrá al pulsar el favorito. Se valida ahora, con la misma lógica que al guardar, para que un
 * favorito roto no llegue a existir; la fecha se fija al pulsarlo.
 */
export function buildFavoritePayload(input: Input, today: string): Payload {
  const kind = readChoice(input.kind, KINDS, "qué apunta el favorito");
  if (kind === "expense") {
    const description = readText(input.text, "el concepto", 100);
    const entry = parseManualEntry(
      { description, amount: input.amount, category: input.category, date: today },
      "expense",
      today,
    );
    if (!EXPENSE_CATEGORIES.includes(entry.category ?? "")) throw new UserFacingError("Elige una categoría.");
    return { intent: "entry", type: "expense", description, amount: entry.amount, category: entry.category };
  }
  if (kind === "task") return { intent: "life", resource: "tasks", text: readText(input.text, "la tarea", 300) };
  return { intent: "note", action: "save", text: readText(input.text, "la nota", MAX_NOTE_LENGTH) };
}

export async function loadFavorites({ db, ownerId }: Context) {
  const favorites = await listOwned(db, ownerId, FAVORITES);
  return favorites.map(({ id, label, payload }) => ({
    id,
    label,
    kind: KIND_OF_PAYLOAD(payload),
    text: payload.text ?? payload.description,
    amount: payload.amount ?? null,
    category: payload.category ?? null,
  }));
}

export async function writeFavorite(context: Context, input: Input): Promise<void> {
  const { db, ownerId, today } = context;
  if (input.action === "delete") return await deleteOwned(db, ownerId, FAVORITES, readId(input.id));
  const label = readText(input.label, "el nombre del botón", MAX_LABEL);
  const payload = buildFavoritePayload(input, today);
  const existing = await listOwned(db, ownerId, FAVORITES);
  if (existing.length >= MAX_FAVORITES) {
    throw new UserFacingError(`Ya tienes ${MAX_FAVORITES} favoritos. Borra alguno antes de añadir otro.`);
  }
  if (existing.some((favorite) => favorite.label.toLowerCase() === label.toLowerCase())) {
    throw new UserFacingError("Ya tienes un favorito con ese nombre.");
  }
  await insertOwned(db, ownerId, FAVORITES, { label, payload });
}

const BUTTON = /^quick:(\d{1,9})$/;
export const quickButtonData = (id: number) => `quick:${id}`;
export function parseQuickButton(data: string): number | null {
  const match = data.match(BUTTON);
  return match ? Number(match[1]) : null;
}

/** /rapido: un botón por favorito, uno por fila para que se lean enteros en el móvil. */
export async function replyToQuickCommand(context: Context): Promise<BotReply> {
  const favorites = await listOwned(context.db, context.ownerId, FAVORITES);
  if (!favorites.length) {
    return {
      text: "Aún no tienes favoritos. Créalos en el panel, en Automatizaciones → Favoritos de /rapido: " +
        "un gasto, una tarea o una nota que repites a menudo.",
    };
  }
  const buttons: TelegramButton[][] = favorites.map((
    { id, label },
  ) => [{ text: label, callback_data: quickButtonData(id) }]);
  return { text: "⚡ Favoritos. Pulsa uno y te pregunto antes de apuntarlo:", buttons };
}

/** Pulsar un favorito no guarda nada: propone la operación con sus botones de siempre (Guardar, Corregir, Descartar). */
export async function replyToQuickButton(context: Context, favoriteId: number): Promise<BotReply | null> {
  const [favorite] = await listOwned(context.db, context.ownerId, FAVORITES, { id: favoriteId });
  if (!favorite) return null;
  return await proposeOperation(context.db, favorite.payload, context.now);
}
