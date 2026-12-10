import { assertEquals } from "jsr:@std/assert@1.0.19";
import { findReformattedDuplicates, type MovementRow } from "./dedupe-movements.ts";

function row(id: number, bookingDate: string, description: string, createdAt: string): MovementRow {
  return { id, account_uid: "account-1", booking_date: bookingDate, amount: 12.5, description, created_at: createdAt };
}

const OLD_FORMAT = "BIZUM A FAVOR DE ANA GARCIA CONCEPTO: Cena";
const NEW_FORMAT = "BIZUM A FAVOR DE ANA GARCIA CONCEPTO Cena";

Deno.test("borra el que se importó después con otro formato y se queda con el primero", () => {
  const original = row(1, "2026-10-19", OLD_FORMAT, "2026-10-19T06:00:00Z");
  const duplicate = row(2, "2026-10-20", NEW_FORMAT, "2026-10-21T06:00:00Z");
  const report = findReformattedDuplicates([duplicate, original], new Set());
  assertEquals(report.toDelete, [{ kept: original, duplicate }]);
  assertEquals(report.sameDescriptionPairs, 0);
});

Deno.test("dos pagos idénticos solo se cuentan, y el duplicado de uno de ellos sí se borra", () => {
  const first = row(1, "2026-10-19", OLD_FORMAT, "2026-10-19T06:00:00Z");
  const second = row(2, "2026-10-19", OLD_FORMAT, "2026-10-19T06:00:00Z");
  const duplicate = row(3, "2026-10-20", NEW_FORMAT, "2026-10-21T06:00:00Z");
  const report = findReformattedDuplicates([first, second, duplicate], new Set());
  assertEquals(report.toDelete.map((pair) => pair.duplicate.id), [3]);
  assertEquals(report.sameDescriptionPairs, 1);
});

Deno.test("no borra un duplicado ligado a una deuda ni uno a más de dos días", () => {
  const original = row(1, "2026-10-19", OLD_FORMAT, "2026-10-19T06:00:00Z");
  const linked = row(2, "2026-10-20", NEW_FORMAT, "2026-10-21T06:00:00Z");
  const report = findReformattedDuplicates([original, linked], new Set([2]));
  assertEquals(report.toDelete, []);
  assertEquals(report.linkedToDebt.map((pair) => pair.duplicate.id), [2]);
  const farAway = row(3, "2026-10-25", NEW_FORMAT, "2026-10-26T06:00:00Z");
  assertEquals(findReformattedDuplicates([original, farAway], new Set()).toDelete, []);
});
