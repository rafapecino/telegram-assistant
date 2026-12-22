// Comercio normalizado: «NETFLIX.COM 8842» y «Netflix.com 9911» son el mismo.
export interface Movement {
  id: number;
  booking_date: string;
  amount: number;
  currency: string;
  description: string;
  account_uid?: string;
}

const NOISE = new Set(["compra", "pago", "tarjeta", "recibo", "transferencia", "adeudo", "de", "la", "el", "en", "a"]);
const words = (text: string) =>
  text.toLocaleLowerCase("es").normalize("NFD").replace(/\p{M}/gu, "").replace(/\d+/g, "").replace(/[^\p{L}\s]/gu, " ")
    .split(/\s+/).filter((word) => word && !NOISE.has(word));

export const merchantKey = (description: string): string => words(description).join(" ").slice(0, 200);

/** Comparten alguna palabra con sentido. */
export function isSameMerchant(one: string, other: string): boolean {
  const known = new Set(words(one).filter((word) => word.length >= 4));
  return words(other).some((word) => known.has(word));
}
