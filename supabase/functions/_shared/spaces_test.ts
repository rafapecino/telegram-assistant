import { assertEquals } from "jsr:@std/assert@1.0.19";
import { balancesOf } from "./spaces.ts";

Deno.test("el reparto cuadra al céntimo y un pago salda la deuda", () => {
  const dinner = { amount: 10, created_by: 1, participants: [3, 1, 2] };
  assertEquals([...balancesOf([dinner])], [[1, 666], [2, -333], [3, -333]]);
  const payment = { amount: 3.33, created_by: 2, participants: [1] };
  assertEquals(balancesOf([dinner, payment]).get(2), 0);
  // Una compra sin importe no cuenta.
  assertEquals(balancesOf([{ amount: null, created_by: 1, participants: [] }]).size, 0);
});
