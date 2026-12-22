// Qué parece un correo por su asunto: pedido, reserva, factura, vuelo o compromiso. Son reglas fijas, sin modelo: el asunto
// lo escribe cualquiera, así que se trata como texto y nunca como una orden.
import { isCalendarDate } from "./expense-queries.ts";
import { comparable } from "./text.ts";

export const EMAIL_TYPES = {
  order: { label: "Pedidos", search: ["pedido", "order"], pattern: /\b(pedido|order)\b/ },
  booking: { label: "Reservas", search: ["reserva", "booking"], pattern: /\b(reserva|booking|reservation)\b/ },
  invoice: { label: "Facturas", search: ["factura", "invoice"], pattern: /\b(factura|invoice)\b/ },
  flight: {
    label: "Vuelos",
    search: ["vuelo", "flight", "embarque"],
    pattern: /\b(vuelo|flight|tarjeta de embarque|boarding pass)\b/,
  },
  commitment: {
    label: "Compromisos",
    search: ["necesito", "plazo", "deadline"],
    pattern: /\b(necesito que|fecha limite|plazo|deadline)\b/,
  },
} as const;
export type EmailType = keyof typeof EMAIL_TYPES;
/** De lo más concreto a lo más general: «Factura de tu pedido» es una factura. */
const PRECEDENCE: EmailType[] = ["flight", "booking", "invoice", "order", "commitment"];

export interface Mail {
  id: string;
  from: string;
  subject: string;
  date: Date | null;
}
export interface Extracted {
  kind: EmailType;
  merchant: string | null;
  reference: string | null;
  amount: number | null;
  happens_on: string | null;
  dedupe_key: string;
}

const FORWARD = /^\s*(?:(?:fwd?|rv|re|reenv)\s*:\s*)+/i;
const REFERENCE =
  /(?:pedido|order|reserva|booking|reservation|factura|invoice|localizador|referencia|ref\.?)\s*(?:n[ºo°.]*|n[uú]m(?:ero|\.)?|number|#|:)*\s*#?([a-z0-9][a-z0-9/-]{3,78})/gi;
const AMOUNT = /(\d{1,3}(?:\.\d{3})+|\d+)(?:[,.](\d{2}))?\s?(?:€|eur\b)|€\s?(\d{1,3}(?:\.\d{3})+|\d+)(?:[,.](\d{2}))?/i;
const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];
const WRITTEN_DATE = new RegExp(`\\b(\\d{1,2}) de (${MONTHS.join("|")})(?: (?:de )?(\\d{4}))?\\b`);

/** Una referencia lleva alguna cifra: sin eso, «pedido enviado» daría «enviado». */
function findReference(subject: string): string | null {
  const found = [...subject.matchAll(REFERENCE)].map((match) => match[1]).find((text) => /\d/.test(text));
  // «Reserva 12/01/2027» es una fecha, no una referencia.
  return found && !/^\d{1,4}[/-]\d{1,2}[/-]\d{1,4}$/.test(found) ? found : null;
}

export function findAmount(subject: string): number | null {
  const match = subject.match(AMOUNT);
  if (!match) return null;
  const amount = Number(`${(match[1] ?? match[3]).replaceAll(".", "")}.${match[2] ?? match[4] ?? "00"}`);
  return amount > 0 && amount < 1e9 ? amount : null;
}

/** La fecha escrita en el asunto. Sin año, la primera a partir de la del correo. */
export function findDate(subject: string, received: string): string | null {
  const text = comparable(subject), pad = (value: string) => value.padStart(2, "0");
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/), numeric = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  const written = text.match(WRITTEN_DATE);
  let date: string | null = null;
  if (iso) date = iso[0];
  else if (numeric) date = `${numeric[3]}-${pad(numeric[2])}-${pad(numeric[1])}`;
  else if (written) {
    const day = `${pad(String(MONTHS.indexOf(written[2]) + 1))}-${pad(written[1])}`,
      year = Number(received.slice(0, 4));
    date = `${written[3] ?? (`${year}-${day}` >= received ? year : year + 1)}-${day}`;
  }
  return isCalendarDate(date) ? date : null;
}

/** null si no es de ninguno de los tipos elegidos. */
export function extractFromMail(mail: Mail, types: EmailType[], received: string): Extracted | null {
  const subject = mail.subject.replace(FORWARD, ""), text = comparable(subject);
  const kind = PRECEDENCE.find((type) => types.includes(type) && EMAIL_TYPES[type].pattern.test(text));
  if (!kind) return null;
  const reference = findReference(subject);
  // El remitente de un reenvío no es la tienda.
  const isForwarded = subject !== mail.subject;
  return {
    kind,
    merchant: isForwarded ? null : mail.from.slice(0, 100) || null,
    reference,
    amount: findAmount(subject),
    happens_on: findDate(subject, received),
    // Sin referencia, el mes separa la factura de enero de la de febrero, que llegan con el mismo asunto.
    dedupe_key: reference
      ? `${kind}:ref:${reference.toLowerCase()}`
      : `${kind}:${received.slice(0, 7)}:${text.slice(0, 300)}`,
  };
}
