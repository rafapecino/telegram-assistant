// Vencimientos y coche contra la base local, con datos inventados.
import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { UserFacingError } from "../functions/_shared/errors.ts";
import { loadExpiries, writeExpiry } from "../functions/_shared/expiries.ts";
import { buildContext } from "../functions/_shared/home.ts";
import { runSuggestions } from "../functions/_shared/suggestion-engine.ts";
import { SUGGESTION_SOURCES } from "../functions/_shared/suggestion-sources.ts";
import { loadVehicle, writeVehicle } from "../functions/_shared/vehicle.ts";
import { check, createAccount, db, dbTest, withLocalTelegram } from "./helpers.ts";

const NOW = new Date("2026-12-22T09:00:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const context = (ownerId: string, now = NOW) => buildContext(db, ownerId, now);
const run = (now: Date) => runSuggestions(db, now, SUGGESTION_SOURCES.filter(({ name }) => name === "vencimientos"));

dbTest("un vencimiento avisa una vez; al renovarlo o quitar el aviso, el anterior se retira", async (ownerId) => {
  const itv = { action: "create", kind: "itv", name: "ITV inventada", expires_on: "2027-01-10", notice_days: 30 };
  await writeExpiry(context(ownerId), itv);
  await writeExpiry(context(ownerId), {
    action: "create",
    kind: "policy",
    name: "Seguro lejano",
    expires_on: "2027-11-01",
  });
  await withLocalTelegram(async (sent) => {
    await run(NOW);
    await run(later(10));
    assertEquals(sent.length, 1);
    assertStringIncludes(sent[0].text, "ITV inventada vence el");
    const [{ id }] = await loadExpiries(context(ownerId));
    await assertRejects(
      () => writeExpiry(context(ownerId), { action: "renew", id, expires_on: "2027-01-09" }),
      UserFacingError,
      "posterior",
    );
    await writeExpiry(context(ownerId), { action: "renew", id, expires_on: "2027-01-15" });
    await run(later(20));
    // El anterior se retira y llega el de la nueva fecha.
    assertEquals(sent.map(({ method }) => method), ["sendMessage", "editMessageText", "sendMessage"]);
    await writeExpiry(context(ownerId), { ...itv, action: "edit", id, expires_on: "2027-01-15", notice_days: "" });
    await run(later(30));
    assertEquals(sent.at(-1)!.method, "editMessageText");
    await run(later(40));
    assertEquals(sent.length, 4);
  });
});

dbTest("el coche une cada gasto una sola vez y calcula el mes y el consumo", async (ownerId) => {
  const add = (values: object) => writeVehicle(context(ownerId), { action: "add", kind: "fuel", ...values });
  const charge = (key: string, amount: number, booking_date: string) =>
    db.from("expenses").insert({
      transaction_key: key,
      account_uid: "cuenta-ficticia",
      booking_date,
      amount,
      currency: "EUR",
      description: "GASOLINERA INVENTADA",
      category: "Transporte",
    }).then(check);
  await charge("ficticio-1", 60, "2026-12-02");
  await add({ happened_on: "2026-12-01", amount: 60, liters: 40, odometer: 10_000 });
  await add({ happened_on: "2026-12-01", amount: 60, liters: 40 });
  await add({ happened_on: "2026-12-20", amount: "45.50", liters: 30, odometer: 10_500, is_cash: "on" });
  await writeVehicle(context(ownerId), { action: "add", kind: "maintenance", happened_on: "2026-11-05", amount: 100 });
  await assertRejects(() => add({ amount: 10, odometer: 9_000 }), UserFacingError, "No cuadra");
  await assertRejects(() => writeVehicle(context(ownerId), { action: "add", kind: "odometer" }), UserFacingError);

  const vehicle = await loadVehicle(context(ownerId));
  assertEquals(vehicle.months, [{ month: "2026-12", total: 165.5 }, { month: "2026-11", total: 100 }]);
  assertEquals([vehicle.consumption, vehicle.odometer], [6, 10_500]);
  // Un cargo para dos repostajes iguales: solo uno se lo queda.
  const linked = vehicle.entries.flatMap((entry) => entry.expense_id ?? []);
  assertEquals([linked.length, new Set(linked).size], [2, 2]);
  assertEquals(check(await db.from("expenses").select("amount").order("id")), [{ amount: 60 }, { amount: 45.5 }]);

  // Borrar lo pagado en efectivo quita su gasto; lo del banco se queda.
  for (const { id } of vehicle.entries) await writeVehicle(context(ownerId), { action: "delete", id });
  assertEquals(check(await db.from("expenses").select("amount")), [{ amount: 60 }]);
});

dbTest("los vencimientos y el coche de una cuenta no los ve ni los toca otra", async (ownerId) => {
  const other = await createAccount();
  await writeExpiry(context(ownerId), { action: "create", name: "DNI", kind: "dni", expires_on: "2028-01-01" });
  await writeVehicle(context(ownerId), { action: "add", kind: "fuel", amount: 20, is_cash: true });
  const [document] = await loadExpiries(context(ownerId)), [entry] = (await loadVehicle(context(ownerId))).entries;
  assertEquals([await loadExpiries(context(other)), (await loadVehicle(context(other))).entries], [[], []]);
  await assertRejects(() => writeExpiry(context(other), { action: "delete", id: document.id }), UserFacingError);
  await assertRejects(() => writeVehicle(context(other), { action: "delete", id: entry.id }), UserFacingError);
  assertEquals(check(await db.from("expenses").select("amount")), [{ amount: 20 }]);
});
