import { assertEquals } from "jsr:@std/assert@1.0.19";
import { merchantKey, type Movement } from "./merchants.ts";
import { addMonths, findCandidates, monthlyCost, type Subscription, withNextRenewal } from "./subscriptions.ts";

const TODAY = "2026-12-22";
const charges = (description: string, rows: [string, number][]): Movement[] =>
  rows.map(([booking_date, amount], index) => ({
    id: index,
    booking_date,
    amount,
    currency: "EUR",
    description: `${description} ${1000 + index}`,
  }));
const find = (rows: Movement[], known: string[] = []) => findCandidates(rows, new Set(known), TODAY);

Deno.test("propone una cuota mensual con su próxima fecha y avisa de que el importe cambia", () => {
  const rows = charges("STREAMING.PRUEBA", [["2026-10-05", 12.99], ["2026-11-05", 12.99], ["2026-12-05", 13.99]]);
  const [candidate] = find(rows);
  assertEquals([candidate.period, candidate.amount, candidate.nextRenewalOn, candidate.hasVariableAmount], [
    "monthly",
    13.99,
    "2027-01-05",
    true,
  ]);
});

Deno.test("reconoce una cuota anual con dos cargos y calcula lo que cuesta al mes", () => {
  const [candidate] = find(charges("DOMINIO PRUEBA", [["2025-03-01", 120], ["2026-03-02", 120]]));
  assertEquals([candidate.period, candidate.nextRenewalOn, monthlyCost(candidate)], ["yearly", "2027-03-02", 10]);
});

Deno.test("no propone compras normales, cuotas que ya acabaron ni lo rechazado", () => {
  const shopping = charges("SUPER PRUEBA", [["2026-10-05", 20], ["2026-11-05", 90], ["2026-12-05", 45]]);
  const irregular = charges("BAR PRUEBA", [["2026-12-01", 10], ["2026-12-04", 10], ["2026-12-15", 10]]);
  const ended = charges("REVISTA PRUEBA", [["2026-05-05", 5], ["2026-06-05", 5], ["2026-07-05", 5]]);
  assertEquals(find([...shopping, ...irregular, ...ended]), []);
  const gym = charges("GIMNASIO PRUEBA", [["2026-10-01", 30], ["2026-11-01", 30], ["2026-12-01", 30]]);
  assertEquals(find(gym).length, 1);
  assertEquals(find(gym, [merchantKey("Gimnasio prueba")]), []);
});

const subscription = (next_renewal_on: string): Subscription => ({
  id: 1,
  merchant_key: "gimnasio prueba",
  name: "Gimnasio Prueba",
  amount: 30,
  period: "monthly",
  next_renewal_on,
  notice_days: 3,
  status: "active",
});

Deno.test("la próxima renovación avanza cuando llega el cargo y usa el último importe", () => {
  const rows = charges("GIMNASIO PRUEBA", [["2026-12-20", 32]]);
  const active = withNextRenewal(subscription("2026-12-22"), rows, TODAY);
  assertEquals([active.nextOn, active.amount, active.monthlyCost], ["2027-01-22", 32, 32]);
  // Sin cargo aún, el de hoy sigue pendiente.
  assertEquals(withNextRenewal(subscription("2026-12-22"), [], TODAY).nextOn, "2026-12-22");
  // Una fecha antigua sin cargos avanza hasta la que toca, y el día 31 no se pierde al pasar por febrero.
  assertEquals(withNextRenewal(subscription("2026-01-31"), [], TODAY).nextOn, "2026-12-31");
  assertEquals([addMonths("2027-01-31", 1), addMonths("2028-01-31", 1)], ["2027-02-28", "2028-02-29"]);
});
