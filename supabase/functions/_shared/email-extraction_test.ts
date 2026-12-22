import { assertEquals } from "jsr:@std/assert@1.0.19";
import { type EmailType, extractFromMail } from "./email-extraction.ts";

const ALL: EmailType[] = ["order", "booking", "invoice", "flight", "commitment"];
const extract = (subject: string, types = ALL) =>
  extractFromMail({ id: "m1", from: "Tienda Inventada", subject, date: null }, types, "2026-12-20");

Deno.test("saca tipo, referencia, importe y fecha del asunto", () => {
  assertEquals(extract("Tu pedido nº ABC-12345 por 1.049,90 €"), {
    kind: "order",
    merchant: "Tienda Inventada",
    reference: "ABC-12345",
    amount: 1049.9,
    happens_on: null,
    dedupe_key: "order:ref:abc-12345",
  });
  const flight = extract("Tu vuelo del 3 de enero. Localizador X4K9PQ")!;
  assertEquals([flight.kind, flight.reference, flight.happens_on], ["flight", "X4K9PQ", "2027-01-03"]);
  const booking = extract("Confirmación de reserva 12/01/2027")!;
  assertEquals([booking.kind, booking.reference, booking.happens_on], ["booking", null, "2027-01-12"]);
  assertEquals(extract("Factura de tu pedido #99887, €12.50")?.amount, 12.5);
  assertEquals(extract("Factura de tu pedido #99887")?.kind, "invoice");
});

Deno.test("no inventa: sin tipo elegido, sin cifras o con una fecha imposible, nada", () => {
  assertEquals(extract("Ofertas de la semana"), null);
  assertEquals(extract("Tu pedido ha salido", ["invoice"]), null);
  assertEquals(extract("Tu pedido enviado")?.reference, null);
  assertEquals(extract("Reserva 31/02/2027")?.happens_on, null);
});

Deno.test("un reenvío es el mismo candidato y su remitente no pasa por ser la tienda", () => {
  const original = extract("Tu pedido 12345 está confirmado")!,
    forwarded = extract("Fwd: RV: Tu pedido 12345 está en camino")!;
  assertEquals(forwarded.dedupe_key, original.dedupe_key);
  assertEquals(forwarded.merchant, null);
});
