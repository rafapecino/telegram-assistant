import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import type { Context } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { calculatePlan, type PlanData } from "./money-plan.ts";
import { evaluateLowBalance } from "./rule-evaluation.ts";
import { describeRule, readRule } from "./rules.ts";

// Martes 29 de diciembre de 2026, a las 12:00 en Madrid.
const NOW = new Date("2026-12-29T11:00:00Z");
const TODAY = "2026-12-29";
const WHEN = { now: NOW, today: TODAY };
const config = { trigger: "balance_low", amount: 300 } as const;

function planWith(overrides: Partial<PlanData> = {}) {
  return calculatePlan({
    today: TODAY,
    until: "2027-01-28",
    now: NOW,
    balance: { available: 500, booked: 500, fetchedAt: "2026-12-29T07:00:00Z" },
    planned: [],
    subscriptions: [],
    reserves: [],
    expenses: [],
    incomes: [],
    budgets: [],
    ...overrides,
  });
}
const rent = {
  id: 1,
  direction: "out" as const,
  description: "Alquiler inventado",
  amount: 350,
  planned_on: "2027-01-05",
  is_monthly: false,
};

Deno.test("saldo previsto por encima del límite: no avisa y dice cuánto tendrá", () => {
  const result = evaluateLowBalance(planWith(), config, WHEN);
  assertEquals(result.outcome, "waiting");
  assertStringIncludes(result.reason, "500,00");
});

Deno.test("justo en el límite no avisa: es «baja de», no «llega a»", () => {
  assertEquals(evaluateLowBalance(planWith({ planned: [{ ...rent, amount: 200 }] }), config, WHEN).outcome, "waiting");
});

Deno.test("un pago previsto que deja el saldo por debajo dispara el aviso, con las cuentas a la vista", () => {
  const result = evaluateLowBalance(planWith({ planned: [rent] }), config, WHEN);
  assertEquals(result.outcome, "fired");
  if (result.outcome !== "fired") return;
  assertEquals(result.occurrence, "2026-12");
  assertStringIncludes(result.title, "150,00");
  assertStringIncludes(result.title, "300,00");
  assertStringIncludes(result.reason, "Ahora hay 500,00");
  assertStringIncludes(result.reason, "pagos previstos: −350,00");
  assertStringIncludes(result.reason, "falta historial");
  assertEquals(result.validUntil > NOW, true);
});

Deno.test("sin saldo del banco no afirma nada", () => {
  const result = evaluateLowBalance(planWith({ balance: null }), config, WHEN);
  assertEquals(result.outcome, "no_data");
});

Deno.test("un saldo de hace más de dos días no sirve para prever", () => {
  const stale = { available: 100, booked: 100, fetchedAt: "2026-12-26T07:00:00Z" };
  assertEquals(evaluateLowBalance(planWith({ balance: stale }), config, WHEN).outcome, "no_data");
});

Deno.test("la regla de saldo pide el límite y lo describe", async () => {
  const context = {} as Context;
  const error = await assertRejects(
    () => readRule(context, { trigger: "balance_low" }),
    UserFacingError,
  );
  assertStringIncludes(error.message, "¿Por debajo de cuántos euros");
  const draft = await readRule(context, { trigger: "balance_low", amount: "300" });
  assertEquals(draft.config, { trigger: "balance_low", amount: 300 });
  assertEquals(
    describeRule(draft),
    "Cuando el saldo previsto de tu cuenta a 30 días baje de 300,00\u00a0€, una vez al mes como mucho, te aviso.",
  );
});
