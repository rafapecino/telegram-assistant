import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { Context } from "./candidates.ts";
import {
  findDuplicatePairs,
  linkedPairs,
  looksLikeSameExpense,
  type ReviewExpense,
  writeDuplicateDecision,
} from "./duplicate-expenses.ts";
import { fakeDb } from "./testing.ts";

const expense = (overrides: Partial<ReviewExpense>): ReviewExpense => ({
  id: 1,
  booking_date: "2026-12-10",
  amount: 15,
  currency: "EUR",
  description: "Comida ficticia",
  account_uid: "manual",
  transaction_key: "manual|a",
  duplicate_of: null,
  ...overrides,
});
const bankExpense = (overrides: Partial<ReviewExpense>) =>
  expense({ id: 100, account_uid: "cuenta-ficticia", transaction_key: "banco-1", ...overrides });

Deno.test("propone la pareja con el mismo importe y fechas cercanas", () => {
  const pairs = findDuplicatePairs([expense({}), bankExpense({ booking_date: "2026-12-12" })], []);
  assertEquals(pairs.map(({ manual, bank }) => [manual.id, bank.id]), [[1, 100]]);
});

Deno.test("no propone importes distintos, otra moneda ni más de tres días de diferencia", () => {
  const manual = expense({});
  assertEquals(looksLikeSameExpense(manual, bankExpense({ amount: 15.01 })), false);
  assertEquals(looksLikeSameExpense(manual, bankExpense({ currency: "USD" })), false);
  assertEquals(looksLikeSameExpense(manual, bankExpense({ booking_date: "2026-12-14" })), false);
  assertEquals(looksLikeSameExpense(manual, bankExpense({ booking_date: "2026-12-13" })), true);
});

Deno.test("compara los importes en céntimos aunque lleguen como texto", () => {
  assertEquals(looksLikeSameExpense(expense({ amount: "15.10" }), bankExpense({ amount: 15.1 })), true);
});

Deno.test("los gastos del coche en efectivo no tienen otra mitad en el banco", () => {
  const vehicle = expense({ transaction_key: "vehicle|3" });
  assertEquals(findDuplicatePairs([vehicle, bankExpense({})], []), []);
});

Deno.test("los gastos contados por chat sí cuentan como apuntados a mano", () => {
  assertEquals(findDuplicatePairs([expense({ transaction_key: "op|7" }), bankExpense({})], []).length, 1);
});

Deno.test("no vuelve a proponer una pareja descartada", () => {
  const rows = [expense({}), bankExpense({})];
  assertEquals(findDuplicatePairs(rows, [{ id: 1, manual_id: 1, bank_id: 100 }]), []);
});

Deno.test("un gasto del banco ya enlazado no se ofrece a otro apuntado a mano", () => {
  const linked = expense({ id: 1, duplicate_of: 100 });
  const other = expense({ id: 2, transaction_key: "manual|b" });
  assertEquals(findDuplicatePairs([linked, other, bankExpense({})], []), []);
});

Deno.test("lista primero las parejas más recientes", () => {
  const rows = [
    expense({ id: 1, booking_date: "2026-12-01" }),
    bankExpense({ id: 101, booking_date: "2026-12-01" }),
    expense({ id: 2, booking_date: "2026-12-20", transaction_key: "manual|b", amount: 9 }),
    bankExpense({ id: 102, booking_date: "2026-12-20", amount: 9 }),
  ];
  assertEquals(findDuplicatePairs(rows, []).map(({ manual }) => manual.id), [2, 1]);
});

Deno.test("las parejas enlazadas salen con su gasto del banco", () => {
  const pairs = linkedPairs([expense({ duplicate_of: 100 }), bankExpense({})]);
  assertEquals(pairs.map(({ manual, bank }) => [manual.id, bank.id]), [[1, 100]]);
});

const context = (db: Context["db"]): Context => ({
  db,
  ownerId: "cuenta-ficticia",
  now: new Date("2026-12-29T10:00:00Z"),
  today: "2026-12-29",
});
const rows = [expense({}), bankExpense({})];

Deno.test("enlaza en el servidor tras volver a comprobar la pareja", async () => {
  const { db, queries } = fakeDb((query) => {
    if (query[0] === 'from("expenses")' && query.includes('in("id", [1,100])')) return { data: rows };
    if (query[0] === 'from("expenses")') return { data: [{ id: 1 }] };
    return { count: 0 };
  });
  await writeDuplicateDecision(context(db), { manual_id: 1, bank_id: 100, decision: "link" });
  assertEquals(
    queries.some((query) =>
      query.includes('update({"duplicate_of":100})') && query.includes('is("duplicate_of", null)')
    ),
    true,
  );
});

Deno.test("no enlaza dos gastos que no coinciden", async () => {
  const { db } = fakeDb(() => ({ data: [expense({}), bankExpense({ amount: 20 })] }));
  await assertRejects(
    () => writeDuplicateDecision(context(db), { manual_id: 1, bank_id: 100, decision: "link" }),
    Error,
    "no coinciden",
  );
});

Deno.test("no enlaza un gasto del que depende una deuda", async () => {
  const { db } = fakeDb((query) => {
    if (query[0] === 'from("expenses")') return { data: rows };
    return { count: query[0] === 'from("debts")' ? 1 : 0 };
  });
  await assertRejects(
    () => writeDuplicateDecision(context(db), { manual_id: 1, bank_id: 100, decision: "link" }),
    Error,
    "una deuda",
  );
});

Deno.test("avisa si el gasto del banco ya está enlazado con otro", async () => {
  const { db } = fakeDb((query) => {
    if (query.some((step) => step.startsWith("update("))) return { error: { code: "23505", message: "duplicate" } };
    if (query[0] === 'from("expenses")') return { data: rows };
    return { count: 0 };
  });
  await assertRejects(
    () => writeDuplicateDecision(context(db), { manual_id: 1, bank_id: 100, decision: "link" }),
    Error,
    "ya está enlazado con otro",
  );
});

Deno.test("deshace el enlace solo si sigue apuntando a ese gasto del banco", async () => {
  const { db, queries } = fakeDb((query) => ({
    data: query.some((step) => step.startsWith("update(")) ? [{ id: 1 }] : rows,
  }));
  await writeDuplicateDecision(context(db), { manual_id: 1, bank_id: 100, decision: "unlink" });
  assertEquals(
    queries.some((query) =>
      query.includes('update({"duplicate_of":null})') && query.includes('eq("duplicate_of", 100)')
    ),
    true,
  );
});

Deno.test("descartar guarda la pareja una sola vez", async () => {
  const { db, queries } = fakeDb((query) => {
    if (query[0] === 'from("expense_duplicate_dismissals")' && query.some((step) => step.startsWith("insert("))) {
      return { data: { id: 1, manual_id: 1, bank_id: 100 } };
    }
    if (query[0] === 'from("expense_duplicate_dismissals")') return { data: [] };
    return { data: rows };
  });
  await writeDuplicateDecision(context(db), { manual_id: 1, bank_id: 100, decision: "dismiss" });
  assertEquals(queries.filter((query) => query.some((step) => step.startsWith("insert("))).length, 1);
});

Deno.test("rechaza una decisión desconocida", async () => {
  const { db } = fakeDb(() => ({ data: rows }));
  await assertRejects(
    () => writeDuplicateDecision(context(db), { manual_id: 1, bank_id: 100, decision: "borrar" }),
    Error,
    "Elige",
  );
});
