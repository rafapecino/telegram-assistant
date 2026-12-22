import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import type { Movement } from "./merchants.ts";
import { calculatePlan, formatPlan, parseMoneyRequest, type PlanData, weeklySpending } from "./money-plan.ts";
import { addDaysToDate } from "./madrid-time.ts";

const TODAY = "2026-12-22";
let id = 0;
const movement = (booking_date: string, amount: number, description: string, changes: Partial<Movement> = {}) => ({
  id: ++id,
  booking_date,
  amount,
  description,
  currency: "EUR",
  account_uid: "cuenta-1",
  ...changes,
});
const planned = (
  direction: "in" | "out",
  amount: number,
  planned_on: string,
  description: string,
  is_monthly = false,
) => ({
  id: ++id,
  direction,
  amount,
  planned_on,
  description,
  is_monthly,
});
const data = (changes: Partial<PlanData> = {}): PlanData => ({
  today: TODAY,
  until: "2026-12-31",
  now: new Date("2026-12-22T11:00:00Z"),
  balance: { available: 1000, booked: 1010, fetchedAt: "2026-12-22T07:00:00Z" },
  planned: [],
  subscriptions: [],
  reserves: [],
  expenses: [],
  incomes: [],
  budgets: [],
  ...changes,
});
/** Doce semanas a 116,67 € por semana: 150 € en los nueve días que quedan hasta fin de mes. */
const everyday = Array.from(
  { length: 12 },
  (_, week) => movement(addDaysToDate(TODAY, -7 * week - 3), 116.67, "Supermercado inventado"),
);

Deno.test("1.000 + 200 − 300 − 150 = 750 previstos; con 100 reservados, 650 disponibles", () => {
  const plan = calculatePlan(data({
    planned: [planned("in", 200, "2026-12-28", "Reembolso"), planned("out", 300, "2026-12-30", "Alquiler")],
    reserves: [{ id: 1, name: "Viaje", amount: 100 }],
    expenses: everyday,
    purchase: 800,
  }));
  assertEquals([plan.income, plan.payments, plan.variable], [200, 300, 150]);
  assertEquals([plan.forecast, plan.available], [750, 650]);
  assertEquals(plan.purchase, { amount: 800, remaining: -150 });
  assertStringIncludes(formatPlan(plan), "te faltarían 150,00");
});

Deno.test("un cobro o un pago que ya está en el banco no se cuenta otra vez", () => {
  const plan = calculatePlan(data({
    planned: [
      planned("in", 1200, "2026-12-24", "Nómina Empresa Inventada"),
      planned("out", 300, "2026-12-23", "Alquiler"),
      planned("out", 300, "2026-12-24", "Academia"),
    ],
    incomes: [movement("2026-12-21", 1215.5, "NOMINA EMPRESA INVENTADA SL")],
    expenses: [movement("2026-12-22", 300, "Recibo 8841")],
  }));
  // Un solo cargo de 300 € tapa uno de los dos pagos previstos, no los dos.
  assertEquals([plan.income, plan.payments, plan.items.length], [0, 300, 1]);
  assertStringIncludes(plan.notes.join(" "), "Ya está en el saldo");
});

Deno.test("un cobro que no ha llegado en su día no se da por seguro y un pago retrasado se sigue restando", () => {
  const plan = calculatePlan(data({
    planned: [planned("in", 500, "2026-12-20", "Cliente"), planned("out", 60, "2026-12-20", "Seguro")],
  }));
  assertEquals([plan.income, plan.payments, plan.available], [0, 60, 940]);
});

Deno.test("las suscripciones se restan una vez aunque también estén apuntadas a mano", () => {
  const streaming = {
    name: "Streaming Inventado",
    merchant_key: "streaming inventado",
    amount: 15,
    period: "monthly" as const,
  };
  const gym = { name: "Gimnasio Prueba", merchant_key: "gimnasio prueba", amount: 30, period: "weekly" as const };
  const plan = calculatePlan(data({
    subscriptions: [{ ...streaming, nextOn: "2026-12-28" }, { ...gym, nextOn: "2026-12-23" }],
    planned: [planned("out", 15, "2026-12-27", "Streaming inventado")],
  }));
  assertEquals(plan.payments, 15 + 30 + 30);
});

Deno.test("fin de mes: un pago mensual del día 31 cae en el último día de febrero", () => {
  const plan = calculatePlan(data({
    today: "2027-02-20",
    until: "2027-02-28",
    now: new Date("2027-02-20T11:00:00Z"),
    balance: { available: 100, booked: null, fetchedAt: "2027-02-20T07:00:00Z" },
    planned: [planned("out", 40, "2026-12-31", "Cuota", true)],
  }));
  assertEquals(plan.items, [{ date: "2027-02-28", description: "Cuota", amount: -40, source: "planned" }]);
});

Deno.test("traspasos propios, otras divisas y devoluciones no inflan el gasto habitual", () => {
  const noise = [
    movement("2026-12-10", 5000, "Traspaso a cuenta de ahorro"),
    movement("2026-12-03", 700, "Ahorro", { account_uid: "cuenta-1" }),
    movement("2026-12-11", 900, "Hotel", { currency: "USD" }),
    movement("2026-12-12", 400, "Tienda Prueba"),
  ];
  const incomes = [
    movement("2026-12-04", 700, "Ahorro", { account_uid: "cuenta-2" }),
    movement("2026-12-15", 400, "TIENDA PRUEBA"),
  ];
  const plan = calculatePlan(data({ expenses: [...everyday, ...noise], incomes }));
  assertEquals(plan.variable, 150);
  assertStringIncludes(plan.notes.join(" "), "otras divisas");
});

Deno.test("sin historial suficiente se omite el gasto del día a día y se dice qué falta", () => {
  const plan = calculatePlan(data({ expenses: everyday.slice(0, 3) }));
  assertEquals([plan.variable, plan.available], [null, 1000]);
  assertStringIncludes(plan.notes.join(" "), "Falta un mes de gastos");
  assertEquals(weeklySpending([], TODAY), null);
});

Deno.test("sin saldo fiable se enseña el presupuesto que queda, nunca un disponible", () => {
  const budgets = [
    { budget: { id: 1, category: "Total", monthly_limit: 900 }, spent: 600 },
    { budget: { id: 2, category: "Ocio", monthly_limit: 100 }, spent: 10 },
  ];
  const stale = { available: 1000, booked: null, fetchedAt: "2026-12-19T07:00:00Z" };
  for (const balance of [null, stale]) {
    const plan = calculatePlan(data({ balance, budgets, purchase: 100 }));
    assertEquals([plan.available, plan.forecast, plan.budgetLeft, plan.purchase?.remaining], [null, null, 300, 200]);
    assertStringIncludes(formatPlan(plan), "de tu presupuesto");
  }
  const nothing = calculatePlan(data({ balance: null, purchase: 100 }));
  assertStringIncludes(formatPlan(nothing), "No tengo datos para saber si te llega");
});

Deno.test("una acción que no existe no se ejecuta", () => {
  assertEquals(parseMoneyRequest({ action: "transfer", amount: 10 }).kind, "invalid");
});
