// Previsión, suscripciones y objetivos contra la base local, con dos cuentas.
import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { UserFacingError } from "../functions/_shared/errors.ts";
import { lateGoals, loadGoals, writeGoal } from "../functions/_shared/goals.ts";
import { buildContext } from "../functions/_shared/home.ts";
import { loadMoneyPlan, writePlanned, writeReserve } from "../functions/_shared/money-plan.ts";
import { replyToPersonalIntent } from "../functions/_shared/personal-replies.ts";
import { loadSubscriptions, renewalNotices, writeSubscription } from "../functions/_shared/subscriptions.ts";
import { check, createAccount, db, dbTest } from "./helpers.ts";

const NOW = new Date("2026-12-22T11:00:00Z");
const count = async (table: string) => check(await db.from(table).select("id"))!.length;

const addExpense = async (booking_date: string, amount: number, description: string) =>
  check(
    await db.from("expenses").insert({
      transaction_key: crypto.randomUUID(),
      account_uid: "cuenta-ficticia",
      booking_date,
      amount,
      currency: "EUR",
      description,
      category: "Otros",
    }),
  );

dbTest("el disponible usa saldo, previstos y reservas; simular una compra no guarda nada", async (ownerId) => {
  const context = buildContext(db, ownerId, NOW);
  check(await db.from("bank_balances").insert({ account_uid: "a", available: 1000, booked: 1000, fetched_at: NOW }));
  await writePlanned(context, { direction: "in", description: "Reembolso", amount: 200, planned_on: "2026-12-28" });
  await writePlanned(context, { direction: "out", description: "Alquiler", amount: "300", planned_on: "2026-12-30" });
  await writeReserve(context, { name: "Viaje", amount: 100 });
  const { plan, planned, reserves } = await loadMoneyPlan(context, { purchase: "850" });
  assertEquals([plan.until, plan.forecast, plan.available, plan.purchase?.remaining], ["2026-12-31", 900, 800, -50]);
  assertEquals([await count("expenses"), await count("planned_movements")], [0, 2]);
  await writePlanned(context, { action: "delete", id: planned[0].id });
  await writeReserve(context, { id: reserves[0].id, name: "Viaje", amount: 50 });
  assertEquals((await loadMoneyPlan(context, {})).plan.available, 650);
  await assertRejects(() => loadMoneyPlan(context, { until: "2027-12-01" }), UserFacingError, "tres meses");
});

dbTest("otra cuenta no ve ni cambia previsiones, reservas, suscripciones ni objetivos", async (ownerId) => {
  const mine = buildContext(db, ownerId, NOW), other = buildContext(db, await createAccount(), NOW);
  await writeReserve(mine, { name: "Viaje", amount: 100 });
  await writePlanned(mine, { direction: "out", description: "Alquiler", amount: 300, planned_on: "2026-12-30" });
  await writeGoal(mine, { action: "create", kind: "savings", name: "Coche", target: 1000 });
  const { planned, reserves } = await loadMoneyPlan(mine, {}), [goal] = await loadGoals(mine);
  const theirs = await loadMoneyPlan(other, {});
  assertEquals([theirs.planned, theirs.reserves, await loadGoals(other)], [[], [], []]);
  await assertRejects(() => writePlanned(other, { action: "delete", id: planned[0].id }), UserFacingError);
  await assertRejects(() => writeReserve(other, { id: reserves[0].id, name: "Mío", amount: 1 }), UserFacingError);
  await assertRejects(() => writeGoal(other, { action: "finish", id: goal.id }), UserFacingError);
  assertEquals([await count("reserves"), await count("planned_movements"), await count("goals")], [1, 1, 1]);
});

dbTest(
  "una suscripción se confirma, avisa con la antelación elegida y al cancelarla deja de contar",
  async (ownerId) => {
    const context = buildContext(db, ownerId, NOW);
    for (const day of ["2026-09-24", "2026-10-24", "2026-11-24"]) await addExpense(day, 15, "STREAMING PRUEBA 99");
    for (const day of ["2026-10-02", "2026-11-02", "2026-12-02"]) await addExpense(day, 40, "PELUQUERIA PRUEBA");
    const { candidates } = await loadSubscriptions(context);
    assertEquals(candidates.map((row) => row.period), ["monthly", "monthly"]);
    const input = (index: number) => {
      const { merchantKey, name, amount, period, nextRenewalOn } = candidates[index];
      return { merchant_key: merchantKey, name, amount, period, next_renewal_on: nextRenewalOn, notice_days: 3 };
    };
    await writeSubscription(context, { action: "reject", ...input(0) });
    await writeSubscription(context, { action: "confirm", ...input(1) });
    await assertRejects(() => writeSubscription(context, { action: "confirm", ...input(1) }), UserFacingError, "ya la");
    const saved = await loadSubscriptions(context);
    assertEquals([saved.candidates.length, saved.monthlyTotal, saved.active[0].nextOn], [0, 15, "2026-12-24"]);
    const [notice] = await renewalNotices(context);
    assertStringIncludes(notice.title, "se renueva el jueves 24 de diciembre");
    assertEquals((await loadMoneyPlan(context, {})).plan.payments, 15);
    await writeSubscription(context, { action: "cancel", id: saved.active[0].id });
    assertEquals([(await loadSubscriptions(context)).monthlyTotal, await renewalNotices(context)], [0, []]);
    assertEquals((await loadMoneyPlan(context, {})).plan.payments, 0);
  },
);

dbTest("los objetivos miden ahorro, peso y hábitos; se editan y se dan por cumplidos", async (ownerId) => {
  const context = buildContext(db, ownerId, NOW);
  await assertRejects(
    () => writeGoal(context, { action: "create", kind: "weight", target: 70 }),
    UserFacingError,
    "peso",
  );
  check(await db.from("weight_entries").insert({ date: "2026-12-01", kg: 80 }));
  const habit = check(await db.from("habits").insert({ name: "Correr" }).select("id").single())!;
  check(
    await db.from("habit_checks").insert([
      { habit_id: habit.id, date: "2026-12-20", done: true }, // domingo: semana anterior
      { habit_id: habit.id, date: "2026-12-21", done: true },
      { habit_id: habit.id, date: "2026-12-22", done: false },
    ]),
  );
  await writeGoal(context, { action: "create", kind: "weight", target: 75 });
  await writeGoal(context, { action: "create", kind: "habit", habit_id: habit.id, target: 3 });
  await writeGoal(context, { action: "create", kind: "savings", name: "Coche", target: 1000, due_on: "2027-01-05" });
  check(await db.from("weight_entries").insert({ date: "2026-12-22", kg: 77.5 }));
  const [weight, runs, savings] = await loadGoals(context);
  assertEquals([weight.progress, runs.current, savings.progress], [0.5, 1, 0]);
  await writeGoal(context, { action: "saved", id: savings.id, saved: 1200 });
  await writeGoal(context, { action: "edit", id: weight.id, target: 78, due_on: null });
  assertEquals((await loadGoals(context)).filter((goal) => goal.isReached).map((goal) => goal.kind).sort(), [
    "savings",
    "weight",
  ]);
  await writeGoal(context, { action: "finish", id: savings.id });
  assertEquals(check(await db.from("goals").select("status").eq("id", savings.id).single())!.status, "done");
});

dbTest("un objetivo que va por detrás se avisa una vez al mes, y no si va bien", async (ownerId) => {
  const start = buildContext(db, ownerId, NOW), later = buildContext(db, ownerId, new Date("2027-01-10T11:00:00Z"));
  await writeGoal(start, { action: "create", kind: "savings", name: "Coche", target: 1000, due_on: "2027-01-20" });
  assertEquals((await lateGoals(later)).map((item) => item.key.replace(/\d+:/, "")), ["goal:2027-01"]);
  const [goal] = await loadGoals(start);
  await writeGoal(start, { action: "saved", id: goal.id, saved: 700 });
  assertEquals(await lateGoals(later), []);
});

dbTest("por chat: apuntar un cobro, reservar y explicar un dato que falta", async () => {
  const ask = async (input: Record<string, unknown>) =>
    (await replyToPersonalIntent(db, { kind: "money", input }, NOW))!.text;
  assertStringIncludes(
    await ask({ action: "expect", direction: "in", description: "Nómina", amount: 1200, planned_on: "2026-12-28" }),
    "Cobro previsto: Nómina",
  );
  assertStringIncludes(await ask({ action: "reserve", name: "Viaje", amount: 100 }), "No he movido dinero");
  assertStringIncludes(
    await ask({ action: "expect", direction: "in", description: "Nómina" }),
    "No es válido el importe",
  );
  assertStringIncludes(await ask({ action: "plan" }), "Falta el saldo del banco");
});
