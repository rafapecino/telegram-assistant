import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.19";
import { UserFacingError } from "./errors.ts";
import { changeExpenseCategory, knownCategoriesFor, loadMerchantCategories } from "./merchant-categories.ts";
import { fakeDb } from "./testing.ts";

Deno.test("reconoce el comercio aunque cambien el número y las mayúsculas del concepto", () => {
  const known = new Map([["netflix com", "Ocio"]]);
  assertEquals(knownCategoriesFor(["NETFLIX.COM 8842", "Netflix.com 9911", "TIENDA NUEVA 1"], known), [
    "Ocio",
    "Ocio",
    null,
  ]);
});

Deno.test("carga las categorías recordadas solo de la cuenta dueña", async () => {
  const { db, queries } = fakeDb(() => ({
    data: [{ merchant_key: "mercadona", category: "Supermercado" }],
    error: null,
  }));
  assertEquals(await loadMerchantCategories(db, "dueño"), new Map([["mercadona", "Supermercado"]]));
  assertEquals(queries[0], [
    'from("merchant_categories")',
    'select("merchant_key, category")',
    'eq("owner_id", "dueño")',
  ]);
});

Deno.test("cambiar la categoría de un gasto la recuerda para su comercio", async () => {
  const { db, queries } = fakeDb((query) =>
    query.includes("maybeSingle()") ? { data: { description: "COMPRA MERCADONA 0123" }, error: null } : { error: null }
  );
  assertEquals(await changeExpenseCategory(db, "dueño", 5, "Supermercado"), { merchant: "mercadona" });
  assertEquals(queries[1], ['from("expenses")', 'update({"category":"Supermercado"})', 'eq("id", 5)']);
  assertEquals(queries[2][0], 'from("merchant_categories")');
  assertEquals(
    queries[2][1].startsWith('upsert({"owner_id":"dueño","merchant_key":"mercadona","category":"Supermercado"'),
    true,
  );
});

Deno.test("un concepto sin letras cambia el gasto pero no se recuerda", async () => {
  const { db, queries } = fakeDb((query) =>
    query.includes("maybeSingle()") ? { data: { description: "123456" }, error: null } : { error: null }
  );
  assertEquals(await changeExpenseCategory(db, "dueño", 5, "Ocio"), { merchant: "" });
  assertEquals(queries.length, 2);
});

Deno.test("un gasto que ya no existe lo dice sin tocar nada", async () => {
  const { db, queries } = fakeDb(() => ({ data: null, error: null }));
  await assertRejects(() => changeExpenseCategory(db, "dueño", 5, "Ocio"), UserFacingError, "ya no existe");
  assertEquals(queries.length, 1);
});
