// Vencimientos: DNI, ITV, pólizas, contratos y revisiones. Solo se guardan el nombre y la fecha.
import type { Candidate, Context } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { type Input, readChoice, readDate, readId, readInteger, readText } from "./fields.ts";
import { addDaysToDate, describeDate, madridLocalToUtc } from "./madrid-time.ts";
import { deleteOwned, findOwned, insertOwned, listOwned, type OwnedTable, updateOwned } from "./owned.ts";

const KINDS = ["dni", "itv", "policy", "contract", "service", "other"] as const;
const DEFAULT_NOTICE_DAYS = 30;

export interface Expiry {
  id: number;
  kind: typeof KINDS[number];
  name: string;
  expires_on: string;
  notice_days: number | null;
}
const DOCUMENTS: OwnedTable<Expiry> = {
  table: "documents",
  columns: "id,kind,name,expires_on,notice_days",
  what: "el vencimiento",
  order: "expires_on",
};

export const loadExpiries = ({ db, ownerId }: Context): Promise<Expiry[]> => listOwned(db, ownerId, DOCUMENTS);

/** Vacío es «sin aviso»; que no llegue el dato es «lo normal». */
function readNotice(value: unknown): number | null {
  if (value === undefined) return DEFAULT_NOTICE_DAYS;
  return value === null || value === "" ? null : readInteger(value, "los días de aviso", 0, 365);
}

export function readExpiry(input: Input) {
  return {
    kind: input.kind == null ? "other" as const : readChoice(input.kind, KINDS, "un tipo"),
    name: readText(input.name, "el nombre", 100),
    expires_on: readDate(input.expires_on, "la fecha de vencimiento"),
    notice_days: readNotice(input.notice_days),
  };
}

export async function writeExpiry({ db, ownerId }: Context, input: Input): Promise<void> {
  if (input.action === "create") return void await insertOwned(db, ownerId, DOCUMENTS, readExpiry(input));
  const saved = await findOwned(db, ownerId, DOCUMENTS, readId(input.id));
  if (input.action === "delete") return await deleteOwned(db, ownerId, DOCUMENTS, saved.id);
  if (input.action === "edit") return void await updateOwned(db, ownerId, DOCUMENTS, saved.id, readExpiry(input));
  if (input.action !== "renew") throw new UserFacingError("No sé qué hacer con ese vencimiento.");
  const expires_on = readDate(input.expires_on, "la nueva fecha");
  if (expires_on <= saved.expires_on) {
    throw new UserFacingError("La nueva fecha tiene que ser posterior a la anterior.");
  }
  await updateOwned(db, ownerId, DOCUMENTS, saved.id, { expires_on });
}

/** La clave lleva la fecha: al renovar, el aviso anterior se retira y el siguiente es otro. */
export async function expiryNotices(context: Context): Promise<Candidate[]> {
  const { today } = context;
  return (await loadExpiries(context)).flatMap(({ id, name, expires_on, notice_days }) => {
    if (notice_days === null || expires_on < today || addDaysToDate(expires_on, -notice_days) > today) return [];
    return [{
      key: `document:${id}:${expires_on}`,
      series: `document:${id}`,
      topic: "explicit" as const,
      title: `${name} vence ${expires_on === today ? "hoy" : `el ${describeDate(expires_on)}`}`,
      reason: `Pediste que te avisara ${notice_days} días antes.`,
      sources: ["tus documentos"],
      priority: 60,
      section: "documents",
      validUntil: madridLocalToUtc(`${addDaysToDate(expires_on, 1)}T00:00`),
    }];
  });
}

export const EXPIRY_INTENT_FORMAT =
  "Vencimiento de un documento, la ITV, un seguro, un contrato o una revisión («la ITV me caduca el 3 de marzo»): " +
  '{"intent": "expiry", "action": "create", "kind": "dni" | "itv" | "policy" | "contract" | "service" | "other", ' +
  '"name": "ITV", "expires_on": "YYYY-MM-DD", "notice_days": 30}. notice_days solo si dice con cuánta antelación ' +
  'quiere el aviso; null si no quiere aviso. No pongas números de documento. Ver lo que caduca: {"intent": "expiry", ' +
  '"action": "list"}';

export type ExpiryRequest = { kind: "expiry"; raw: Input };

export async function replyToExpiry(context: Context, { raw }: ExpiryRequest): Promise<string> {
  if (raw.action !== "list") {
    const expiry = readExpiry(raw);
    await writeExpiry(context, { ...expiry, action: "create" });
    const notice = expiry.notice_days === null ? "Sin aviso." : `Te aviso ${expiry.notice_days} días antes.`;
    return `Apuntado: ${expiry.name} vence el ${describeDate(expiry.expires_on)}. ${notice}`;
  }
  const lines = (await loadExpiries(context)).map(({ name, expires_on }) =>
    `• ${name}: ${expires_on < context.today ? "venció" : "vence"} el ${describeDate(expires_on)}`
  );
  return lines.length ? ["Tus vencimientos:", ...lines].join("\n") : "No tienes vencimientos apuntados.";
}
