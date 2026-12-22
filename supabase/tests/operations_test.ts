// Varias cosas en un mensaje contra la base local: identificadores, deshacer, corregir, reintentar y dos cuentas.
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { replyToText } from "../functions/_shared/assistant.ts";
import { applyPersonalButton } from "../functions/_shared/personal-replies.ts";
import { hasOpenOperation } from "../functions/_shared/operations.ts";
import type { BotReply } from "../functions/_shared/telegram.ts";
import { check, createAccount, db, dbTest, psql } from "./helpers.ts";

const NOW = new Date("2026-12-22T11:00:00Z");
const rows = async (table: string, columns: string) =>
  check(await db.from(table).select(columns).order("id")) as unknown;

/** Groq de mentira: contesta con cada JSON por orden. */
async function say(text: string, ...answers: unknown[]): Promise<BotReply> {
  const realFetch = globalThis.fetch;
  Deno.env.set("GROQ_API_KEY", "clave-ficticia");
  globalThis.fetch = () =>
    Promise.resolve(Response.json({ choices: [{ message: { content: JSON.stringify(answers.shift()) } }] }));
  try {
    const reply = await replyToText(db, text, NOW);
    return typeof reply === "string" ? { text: reply } : reply;
  } finally {
    globalThis.fetch = realFetch;
  }
}
const buttonOf = (reply: BotReply, label: string) =>
  reply.buttons!.flat().find((button) => button.text === label)!.callback_data;
const press = async (reply: BotReply, label: string) => (await applyPersonalButton(db, buttonOf(reply, label), NOW))!;

const LUNCH = { intent: "entry", type: "expense", amount: 15, description: "Comer", category: "Restaurantes" };
const CALL = { intent: "reminder", text: "Llamar a Juan", local_datetime: "2026-12-23T10:00" };
const MILK = { intent: "shopping", action: "add", items: ["leche"] };
const several = (...operations: unknown[]) => ({ intent: "multiple", operations });

dbTest("el ejemplo del encargo apunta gasto, recordatorio y compra, y cada uno se deshace por separado", async () => {
  const text = "He gastado 15 € en comer, recuérdame llamar a Juan mañana a las 10 y apunta leche";
  const reply = await say(text, several(LUNCH, CALL, MILK));
  assertEquals(await rows("expenses", "amount,category,booking_date"), [
    { amount: 15, category: "Restaurantes", booking_date: "2026-12-22" },
  ]);
  assertEquals(await rows("reminders", "text,remind_at"), [
    { text: "Llamar a Juan", remind_at: "2026-12-23T09:00:00+00:00" },
  ]);
  assertEquals(await rows("shopping_items", "text"), [{ text: "leche" }]);
  const undone = await press(reply, "Deshacer 2");
  assertStringIncludes(undone.message.text, "2. ↩️ Deshecho");
  assertEquals([await rows("reminders", "text"), await rows("shopping_items", "text")], [[], [{ text: "leche" }]]);
  // Pulsarlo otra vez no hace nada, ni deshace otra cosa.
  assertEquals((await press(reply, "Deshacer 2")).toast, "Ya no se puede deshacer");
  assertEquals((await rows("expenses", "amount") as unknown[]).length, 1);
});

dbTest("solo pregunta lo que falta y la respuesta completa esa operación", async () => {
  const reply = await say(
    "he comido fuera y apunta leche",
    several({ ...LUNCH, amount: null }, MILK),
  );
  assertStringIncludes(reply.text, "1. ❓ ¿De cuánto es el gasto «Comer»?");
  assertEquals([await rows("expenses", "amount"), await rows("shopping_items", "text")], [[], [{ text: "leche" }]]);
  const done = await say("15 euros", { operation: LUNCH });
  assertStringIncludes(done.text, "1. ✅ Gasto");
  assertEquals(await rows("expenses", "amount"), [{ amount: 15 }]);
  assertEquals((await rows("shopping_items", "text") as unknown[]).length, 1);
});

dbTest("si el siguiente mensaje habla de otra cosa, se olvida la pregunta", async (ownerId) => {
  await say("he comido fuera", { ...LUNCH, amount: null });
  assertEquals(await hasOpenOperation(db, ownerId, NOW), true);
  await say("apunta pan", { operation: null }, { ...MILK, items: ["pan"] });
  assertEquals(await hasOpenOperation(db, ownerId, NOW), false);
  assertEquals([await rows("expenses", "amount"), await rows("shopping_items", "text")], [[], [{ text: "pan" }]]);
});

dbTest("corregir sustituye lo apuntado; con un dato que no vale, lo deja como estaba", async () => {
  const reply = await say("he gastado 15 en comer", LUNCH);
  await press(reply, "Corregir");
  const rejected = await say("eran -3", { operation: { ...LUNCH, amount: -3 } });
  assertStringIncludes(rejected.text, "importe mayor que 0");
  assertEquals(await rows("expenses", "amount"), [{ amount: 15 }]);
  const corrected = await say("eran 18", { operation: { ...LUNCH, amount: 18 } });
  assertStringIncludes(corrected.text, "18,00");
  assertEquals(await rows("expenses", "amount"), [{ amount: 18 }]);
  await press(corrected, "Deshacer");
  assertEquals(await rows("expenses", "amount"), []);
});

dbTest("si una falla, las demás se guardan y solo se reintenta esa, una vez", async () => {
  await psql("alter table public.reminders add constraint fallo_de_prueba check (false) not valid");
  let reply: BotReply;
  try {
    reply = await say("varias cosas", several(CALL, MILK));
    assertStringIncludes(reply.text, "1. ⚠️ No guardado:");
    assertStringIncludes(reply.text, "2. ✅");
    assertEquals((await press(reply, "Reintentar 1")).toast, "Sigue fallando");
  } finally {
    await psql("alter table public.reminders drop constraint fallo_de_prueba");
  }
  const [first, second] = await Promise.all([press(reply, "Reintentar 1"), press(reply, "Reintentar 1")]);
  assertEquals([first.toast, second.toast].includes("Guardado"), true);
  assertEquals((await rows("reminders", "text") as unknown[]).length, 1);
  assertEquals((await rows("shopping_items", "text") as unknown[]).length, 1);
});

dbTest("deshacer el peso recupera el que había, salvo que se haya cambiado después", async () => {
  check(await db.from("weight_entries").insert({ date: "2026-12-22", kg: 80 }));
  const weigh = (kg: number) => say("peso", several({ intent: "weight", action: "save", kg }, MILK));
  await press(await weigh(79), "Deshacer 1");
  assertEquals(await rows("weight_entries", "kg"), [{ kg: 80 }]);
  const reply = await weigh(78);
  check(await db.from("weight_entries").update({ kg: 77 }).eq("date", "2026-12-22"));
  await press(reply, "Deshacer 1");
  assertEquals(await rows("weight_entries", "kg"), [{ kg: 77 }]);
});

dbTest("lo que no se puede hacer en grupo se dice, sin ejecutarlo", async () => {
  await db.from("shopping_items").insert({ text: "pan" });
  const reply = await say(
    "apunta tarea y vacía la compra",
    several({ intent: "life", resource: "tasks", text: "Banco" }, {
      intent: "shopping",
      action: "clear",
      said: "vacía la compra",
    }),
  );
  assertStringIncludes(reply.text, "«vacía la compra»: pídemelo en un mensaje aparte");
  assertEquals([await rows("tasks", "text"), await rows("shopping_items", "text")], [[{ text: "Banco" }], [{
    text: "pan",
  }]]);
});

dbTest("otra cuenta no puede deshacer ni completar mis operaciones", async (ownerId) => {
  const reply = await say("he gastado 15 en comer", LUNCH);
  await press(reply, "Corregir");
  const other = await createAccount();
  check(await db.from("panel_users").update({ user_id: other }).eq("user_id", ownerId));
  assertEquals((await press(reply, "Deshacer")).toast, "Ya no existe");
  assertEquals(await hasOpenOperation(db, other, NOW), false);
  assertEquals(await rows("expenses", "amount"), [{ amount: 15 }]);
});
