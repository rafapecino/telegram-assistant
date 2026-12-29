import { assertEquals, assertStringIncludes, assertThrows } from "jsr:@std/assert@1.0.19";
import { consumptionProgress, deliveryNotices, lifeWrite, parseLifeInput, weekStart } from "./life.ts";
import { fakeDb } from "./testing.ts";
Deno.test("tareas y deudas validan fecha, importe, dirección y conservan precisión", () => {
  assertEquals(parseLifeInput("tasks", { text: " Llamar al banco " }, "2026-10-29"), {
    text: "Llamar al banco",
    scheduled_on: "2026-10-29",
    due_on: null,
    duration_minutes: null,
  });
  assertThrows(() => parseLifeInput("debts", { person: "A", amount: 12.001, direction: "receivable" }, "2026-10-29"));
  assertThrows(() => parseLifeInput("debts", { person: "A", amount: -12, direction: "receivable" }, "2026-10-29"));
  assertThrows(() => parseLifeInput("debts", { person: "A", amount: 12, direction: "wrong" }, "2026-10-29"));
  assertThrows(() => parseLifeInput("tasks", { text: "A", scheduled_on: "2026-02-30" }, "2026-10-29"));
  assertThrows(() => parseLifeInput("consumption_goals", { item: "energy", weekly_limit: 1.5 }, "2026-10-29"));
});
Deno.test("una tarea admite plazo y duración, ambos opcionales y validados", () => {
  assertEquals(
    parseLifeInput("tasks", { text: "Renovar el DNI", due_on: "2026-11-05", duration_minutes: "45" }, "2026-10-29"),
    { text: "Renovar el DNI", scheduled_on: "2026-10-29", due_on: "2026-11-05", duration_minutes: 45 },
  );
  assertEquals(parseLifeInput("tasks", { text: "A", due_on: "", duration_minutes: "" }, "2026-10-29").due_on, null);
  assertEquals(
    parseLifeInput("tasks", { text: "A", scheduled_on: "2026-10-29", due_on: "2026-10-29" }, "2026-10-29").due_on,
    "2026-10-29",
  );
  assertThrows(() => parseLifeInput("tasks", { text: "A", due_on: "2026-10-28" }, "2026-10-29"), Error, "anterior");
  assertThrows(() => parseLifeInput("tasks", { text: "A", due_on: "2026-02-30" }, "2026-10-29"), Error, "plazo");
  for (const minutes of [4, 481, 30.5, "abc"]) {
    assertThrows(
      () => parseLifeInput("tasks", { text: "A", duration_minutes: minutes }, "2026-10-29"),
      Error,
      "5 a 480",
    );
  }
  assertEquals(parseLifeInput("tasks", { text: "A", duration_minutes: 5 }, "2026-10-29").duration_minutes, 5);
  assertEquals(parseLifeInput("tasks", { text: "A", duration_minutes: 480 }, "2026-10-29").duration_minutes, 480);
});
Deno.test("guardar una tarea con plazo y duración los escribe y los dice en la respuesta", async () => {
  const { db, queries } = fakeDb(() => ({ error: null }));
  await lifeWrite(db, "tasks", { text: "Pedir cita", due_on: "2026-11-02", duration_minutes: 20 }, "2026-10-29");
  assertEquals(
    queries[0].some((step) => step.includes('"due_on":"2026-11-02"') && step.includes('"duration_minutes":20')),
    true,
  );
});
Deno.test("semana lunes-domingo y objetivos no infieren latas de cualquier pago pequeño", () => {
  assertEquals(weekStart("2026-11-01"), "2026-10-26");
  const [g] = consumptionProgress([{ item: "energy", weekly_limit: 3 }], [{
    description: "ENERGÉTICA x2 (apuntado a mano)",
    amount: 3,
    booking_date: "2026-10-29",
  }, { description: "Compra cualquiera", amount: 1.2, booking_date: "2026-10-29" }], "2026-10-29");
  assertEquals(g.used, 2);
  assertEquals(g.spent_month, 3);
});
const email = (subject: string, date = "2026-10-29T10:00:00Z", from = "Tienda") => ({
  subject,
  date: new Date(date),
  from,
});
Deno.test("paquetes: no oculta otro pedido, no reutiliza ayer como hoy y no confunde no entregado", () => {
  const result = deliveryNotices([
    email("Pedido 123456 en reparto"),
    email("Pedido 123456 entregado", "2026-10-29T11:00:00Z"),
    email("Pedido 999999 llega hoy"),
    email("Tu paquete llega hoy", "2026-10-28T10:00:00Z"),
    email("Pedido 888888 no entregado"),
  ], "2026-10-29");
  assertEquals(result.length, 1);
  assertEquals(result[0].reference, "999999");
  assertEquals(
    deliveryNotices([
      email("Pedido 123456 en reparto"),
      email("Pedido 123456 entregado", "2026-10-29T11:00:00Z", "Otra tienda"),
    ], "2026-10-29").length,
    1,
  );
});
Deno.test("escrituras rechazan estados inválidos antes de tocar la base de datos", async () => {
  const { db, queries } = fakeDb(() => ({ data: { id: 1 } }));
  let rejected = false;
  try {
    await lifeWrite(db, "task_status", { id: 1, done: "sí" }, "2026-10-29");
  } catch {
    rejected = true;
  }
  assertEquals(rejected, true);
  assertEquals(queries.length, 0);
  await lifeWrite(db, "task_status", { id: 1, done: false }, "2026-10-29");
  assertStringIncludes(queries[0].join(" "), '"completed_at":null');
});
