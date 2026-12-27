import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { fakeDb } from "./testing.ts";
import {
  buildWeeklyReview,
  compareExpenses,
  describePeriod,
  formatWeeklyReview,
  habitProgress,
  reviewActions,
  reviewPeriod,
} from "./weekly-review.ts";

const SUNDAY_EVENING = new Date("2026-12-27T18:00:00Z");
const expense = (booking_date: string, amount: number, category = "Ocio") => ({ booking_date, amount, category });

Deno.test("la semana va de lunes a domingo; a medias se compara con los mismos días de la anterior", () => {
  assertEquals(reviewPeriod("2026-12-27"), {
    from: "2026-12-21",
    to: "2026-12-27",
    previousFrom: "2026-12-14",
    previousTo: "2026-12-20",
    isComplete: true,
  });
  const partial = reviewPeriod("2026-12-22");
  assertEquals([partial.from, partial.to, partial.previousFrom, partial.previousTo], [
    "2026-12-21",
    "2026-12-22",
    "2026-12-14",
    "2026-12-15",
  ]);
  // El gasto del jueves anterior no entra: este jueves aún no ha llegado.
  const compared = compareExpenses(
    [expense("2026-12-21", 30), expense("2026-12-14", 20), expense("2026-12-17", 500)],
    partial,
  );
  assertEquals([compared.total, compared.previous, compared.percent], [30, 20, 50]);
});

Deno.test("si la semana cruza de año, el periodo lo dice", () => {
  const period = reviewPeriod("2027-01-03");
  assertEquals(period.from, "2026-12-28");
  assertEquals(describePeriod(period), "Del lunes 28 de diciembre de 2026 al domingo 3 de enero de 2027");
  assertStringIncludes(describePeriod(reviewPeriod("2026-12-22")), "(semana sin terminar)");
});

Deno.test("con la semana anterior a cero no hay porcentaje", () => {
  assertEquals(compareExpenses([expense("2026-12-21", 30)], reviewPeriod("2026-12-22")).percent, null);
});

Deno.test("los hábitos cuentan sobre los días programados, sin hoy hasta su hora ni antes de crearlos", () => {
  const habits = [
    { id: 1, name: "Correr", scheduled_days: [1, 3, 7], ask_time: "20:00:00" },
    { id: 2, name: "Leer", created_at: "2026-12-26T10:00:00Z" },
    { id: 3, name: "Los martes", scheduled_days: [2], created_at: "2026-12-26T10:00:00Z" },
  ];
  const checks = [{ habit_id: 1, date: "2026-12-21", done: true }, { habit_id: 1, date: "2026-12-23", done: false }];
  assertEquals(habitProgress(habits, checks, reviewPeriod("2026-12-27"), SUNDAY_EVENING), [
    { name: "Correr", done: 1, scheduled: 2 },
    { name: "Leer", done: 0, scheduled: 1 },
  ]);
});

Deno.test("como mucho tres acciones, y ninguna si no hay datos", () => {
  const facts = {
    period: reviewPeriod("2026-12-27"),
    expenses: null,
    habits: [{ name: "Correr", done: 0, scheduled: 3 }, { name: "Leer", done: 6, scheduled: 7 }],
    overdueTasks: [{ id: 7, text: "Devolver el paquete", scheduled_on: "2026-12-20" }],
    debts: [
      { person: "Ana", amount: 5, direction: "payable" as const },
      { person: "Luis", amount: 12, direction: "payable" as const },
      { person: "Eva", amount: 90, direction: "receivable" as const },
    ],
    commitments: null,
    isCalendarConnected: true,
    priceDrops: null,
  };
  assertEquals(reviewActions(facts).map((action) => [action.section, action.taskId]), [
    ["reminders", 7],
    ["finances", undefined],
    ["habits", undefined],
  ]);
  assertStringIncludes(reviewActions(facts)[1].text, "Luis");
  assertEquals(reviewActions({ ...facts, habits: null, overdueTasks: [], debts: null }), []);
});

Deno.test("repaso tolera un origen caído sin inventar ceros ni perder otros bloques", async () => {
  const { db } = fakeDb((query) =>
    query[0] === 'from("expenses")'
      ? { data: null, error: new Error("Origen no disponible") }
      : { data: [], error: null }
  );
  const review = await buildWeeklyReview(db, SUNDAY_EVENING);
  assertEquals([review.expenses, review.debts, review.actions], [null, [], []]);
  const text = formatWeeklyReview(review);
  assertStringIncludes(text, "Gastos: no se han podido consultar");
  assertEquals(text.includes("Deudas pendientes"), false);
  assertStringIncludes(text, "calendario está sin conectar");
});

Deno.test("una semana vacía no saca conclusiones ni acciones", async () => {
  const { db } = fakeDb(() => ({ data: [], error: null }));
  const text = formatWeeklyReview(await buildWeeklyReview(db, SUNDAY_EVENING));
  assertEquals(text.includes("%") || text.includes("Para hacer"), false);
});

Deno.test("las secciones sin nada que contar no salen en el mensaje", async () => {
  const { db } = fakeDb(() => ({ data: [], error: null }));
  const review = { ...(await buildWeeklyReview(db, SUNDAY_EVENING)), isCalendarConnected: true };
  const text = formatWeeklyReview(review);
  assertEquals(/ninguna|ninguno|nada apuntado/.test(text), false);
  for (const title of ["Gastos", "Hábitos", "Tareas vencidas", "Deudas pendientes", "Próximos 7 días"]) {
    assertEquals(text.includes(title), false, title);
  }
  assertStringIncludes(text, "Tu semana");
});
