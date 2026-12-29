import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { Context } from "./candidates.ts";
import { parseOperationButton } from "./operations.ts";
import {
  buildFavoritePayload,
  MAX_FAVORITES,
  parseQuickButton,
  quickButtonData,
  replyToQuickButton,
  replyToQuickCommand,
  writeFavorite,
} from "./quick-favorites.ts";
import { fakeDb } from "./testing.ts";

const TODAY = "2026-12-29";
const context = (db: Context["db"]): Context => ({
  db,
  ownerId: "cuenta-ficticia",
  now: new Date("2026-12-29T10:00:00Z"),
  today: TODAY,
});

Deno.test("un favorito de gasto se valida como un gasto de verdad y guarda la operación lista", () => {
  assertEquals(
    buildFavoritePayload({ kind: "expense", text: " Café ", amount: "1,5", category: "Restaurantes" }, TODAY),
    {
      intent: "entry",
      type: "expense",
      description: "Café",
      amount: 1.5,
      category: "Restaurantes",
    },
  );
});

Deno.test("rechaza lo que no se podría apuntar después", async () => {
  const bad = [
    { kind: "expense", text: "Café", amount: 0, category: "Restaurantes" },
    { kind: "expense", text: "Café", amount: 1.5, category: "Inventada" },
    { kind: "expense", text: "", amount: 1.5, category: "Ocio" },
    { kind: "task", text: "" },
    { kind: "note", text: "x".repeat(1001) },
    { kind: "evento", text: "Algo" },
  ];
  for (const input of bad) {
    await assertRejects(() => Promise.resolve().then(() => buildFavoritePayload(input, TODAY)), Error);
  }
});

Deno.test("las tareas y las notas guardan su texto con el formato de siempre", () => {
  assertEquals(buildFavoritePayload({ kind: "task", text: "Sacar la basura" }, TODAY), {
    intent: "life",
    resource: "tasks",
    text: "Sacar la basura",
  });
  assertEquals(buildFavoritePayload({ kind: "note", text: "Talla de Marta: 38" }, TODAY), {
    intent: "note",
    action: "save",
    text: "Talla de Marta: 38",
  });
});

Deno.test("el botón de un favorito cabe en Telegram y no admite otra cosa", () => {
  assertEquals(parseQuickButton(quickButtonData(12)), 12);
  assertEquals(quickButtonData(123456789).length <= 64, true);
  for (const data of ["quick:", "quick:-1", "quick:1;x", "quick:abc", "op:undo:1", "quick:1234567890"]) {
    assertEquals(parseQuickButton(data), null);
  }
});

Deno.test("/rapido saca un botón por favorito y, sin favoritos, explica dónde crearlos", async () => {
  const some = fakeDb(() => ({
    data: [{ id: 3, label: "Café", payload: {} }, { id: 4, label: "Basura", payload: {} }],
  }));
  const reply = await replyToQuickCommand(context(some.db));
  assertEquals(reply.buttons, [[{ text: "Café", callback_data: "quick:3" }], [{
    text: "Basura",
    callback_data: "quick:4",
  }]]);
  const none = fakeDb(() => ({ data: [] }));
  const empty = await replyToQuickCommand(context(none.db));
  assertEquals(empty.buttons, undefined);
  assertEquals(empty.text.includes("Favoritos de /rapido"), true);
});

Deno.test("pulsar un favorito propone la operación y no guarda ningún gasto", async () => {
  const payload = { intent: "entry", type: "expense", description: "Café", amount: 1.5, category: "Restaurantes" };
  const operationId = "0b9f2f0a-4a52-4b8e-9a51-0d1b1f0c7a11";
  const { db, queries } = fakeDb((query) => {
    if (query[0] === 'from("quick_favorites")') return { data: [{ id: 3, label: "Café", payload }] };
    if (query[0] === 'from("panel_users")') return { data: [{ user_id: "cuenta-ficticia" }] };
    if (query[0] === 'from("operations")' && query.some((step) => step.startsWith("insert("))) {
      return { data: [{ id: operationId }] };
    }
    if (query[0] === 'from("operations")') {
      return {
        data: [{
          id: operationId,
          batch_id: "lote",
          position: 0,
          payload: { ...payload, confirm_first: true },
          summary: "Gasto: 1,50 €, «Café» (Restaurantes).",
          status: "proposed",
          asked_at: null,
          previous: null,
          updated_at: "2026-12-29T10:00:00Z",
          file_hash: null,
        }],
      };
    }
    return { data: [] };
  });
  const reply = await replyToQuickButton(context(db), 3);
  assertEquals(reply?.text.includes("¿Lo guardo?"), true);
  const buttons = reply!.buttons!.flat();
  assertEquals(buttons.map(({ text }) => text), ["Guardar", "Corregir", "Descartar"]);
  assertEquals(parseOperationButton(buttons[0].callback_data)?.action, "confirm");
  const insert = queries.find((query) =>
    query[0] === 'from("operations")' && query.some((step) => step.startsWith("insert("))
  )!;
  assertEquals(insert.join(" ").includes('"status":"proposed"'), true);
  assertEquals(queries.some((query) => query[0] === 'from("expenses")'), false);
});

Deno.test("un favorito que ya no existe no propone nada", async () => {
  const { db } = fakeDb(() => ({ data: [] }));
  assertEquals(await replyToQuickButton(context(db), 99), null);
});

Deno.test("no deja pasar de 30 favoritos ni repetir el nombre", async () => {
  const full = fakeDb(() => ({
    data: Array.from({ length: MAX_FAVORITES }, (_, id) => ({ id, label: `F${id}`, payload: {} })),
  }));
  await assertRejects(
    () => writeFavorite(context(full.db), { label: "Nuevo", kind: "task", text: "Algo" }),
    Error,
    "Borra alguno",
  );
  const one = fakeDb(() => ({ data: [{ id: 1, label: "Café", payload: {} }] }));
  await assertRejects(
    () => writeFavorite(context(one.db), { label: "café", kind: "task", text: "Algo" }),
    Error,
    "con ese nombre",
  );
});

Deno.test("crear y borrar un favorito escribe solo con la cuenta dueña", async () => {
  const { db, queries } = fakeDb((query) =>
    query.some((step) => step.startsWith("insert(")) ? { data: { id: 5 } } : { data: [{ id: 5 }] }
  );
  const { db: emptyDb, queries: emptyQueries } = fakeDb((query) =>
    query.some((step) => step.startsWith("insert(")) ? { data: { id: 5 } } : { data: [] }
  );
  await writeFavorite(context(emptyDb), { label: "Basura", kind: "task", text: "Sacar la basura" });
  const insert = emptyQueries.find((query) => query.some((step) => step.startsWith("insert(")))!;
  assertEquals(insert.join(" ").includes('"owner_id":"cuenta-ficticia"'), true);
  await writeFavorite(context(db), { action: "delete", id: 5 });
  assertEquals(
    queries.some((query) => query.includes('eq("owner_id", "cuenta-ficticia")') && query.includes("delete()")),
    true,
  );
});
