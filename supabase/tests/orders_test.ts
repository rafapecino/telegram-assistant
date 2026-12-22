// Pedidos, compras repetidas, cumpleaños, noticias, peso y compromisos contra la base local, con datos inventados.
import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { replyToText } from "../functions/_shared/assistant.ts";
import { buildContext } from "../functions/_shared/home.ts";
import { applyOperationButton, parseOperationButton } from "../functions/_shared/operations.ts";
import { loadOrders, writeOrder } from "../functions/_shared/orders.ts";
import { savePreferences } from "../functions/_shared/preferences.ts";
import { addShoppingItems, listShoppingItems, tickShoppingItem } from "../functions/_shared/shopping.ts";
import { runSuggestions } from "../functions/_shared/suggestion-engine.ts";
import { SUGGESTION_SOURCES } from "../functions/_shared/suggestion-sources.ts";
import { findSuggestion, resolveSuggestion } from "../functions/_shared/suggestions.ts";
import type { BotReply } from "../functions/_shared/telegram.ts";
import { check, createAccount, db, dbTest, type SentMessage, withLocalTelegram } from "./helpers.ts";

const NOW = new Date("2026-12-22T09:00:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const context = (ownerId: string, now = NOW) => buildContext(db, ownerId, now);
const run = (topic: string, now = NOW) =>
  runSuggestions(db, now, SUGGESTION_SOURCES.filter((source) => source.topic === topic));

let nextMovement = 1;
const movement = (table: "expenses" | "incomes", booking_date: string, amount: number, description: string) =>
  db.from(table).insert({
    ...(table === "expenses" ? { category: "Compras" } : {}),
    transaction_key: `ficticio-${nextMovement++}`,
    account_uid: "cuenta-ficticia",
    booking_date,
    amount,
    currency: "EUR",
    description,
  }).then(check);

/** Durante `test`, Groq contesta lo mismo a todo y lo demás va a Telegram de mentira. */
async function withGroq(answer: unknown, test: () => Promise<void>): Promise<void> {
  const outerFetch = globalThis.fetch;
  Deno.env.set("GROQ_API_KEY", "clave-ficticia");
  globalThis.fetch = (input, init) =>
    String(input instanceof Request ? input.url : input).includes("api.groq.com")
      ? Promise.resolve(Response.json({ choices: [{ message: { content: JSON.stringify(answer) } }] }))
      : outerFetch(input, init);
  try {
    await test();
  } finally {
    globalThis.fetch = outerFetch;
  }
}

const SHOES = { action: "create", merchant: "Zapatería Inventada", item: "zapatillas", amount: 60 };

dbTest("un pedido se une al cargo que ya trajo el banco y no crea otro gasto", async (ownerId) => {
  await movement("expenses", "2026-12-20", 60, "COMPRA ZAPATERIA INVENTADA 8842");
  await writeOrder(context(ownerId), { ...SHOES, ordered_on: "2026-12-19" });
  const [order] = await loadOrders(context(ownerId));
  assertEquals(typeof order.expense_id, "number");
  // Otro pedido igual no se queda con el mismo cargo.
  await writeOrder(context(ownerId), { ...SHOES, ordered_on: "2026-12-19" });
  assertEquals((await loadOrders(context(ownerId))).filter((row) => row.expense_id !== null).length, 1);
  assertEquals(check(await db.from("expenses").select("id"))!.length, 1);
});

dbTest("el plazo de devolución solo se avisa si se conoce y se retira al terminar", async (ownerId) => {
  await savePreferences(db, ownerId, { topics: ["orders"] });
  await writeOrder(context(ownerId), { ...SHOES, ordered_on: "2026-12-10", return_by: "2026-12-24" });
  await writeOrder(context(ownerId), { action: "create", merchant: "Librería Falsa", ordered_on: "2026-12-10" });
  await withLocalTelegram(async (sent) => {
    await run("orders");
    assertEquals(sent.length, 1);
    assertStringIncludes(sent[0].text, "Puedes devolver «zapatillas» de Zapatería Inventada hasta el jueves 24");
    const order = (await loadOrders(context(ownerId))).find((row) => row.item)!;
    await writeOrder(context(ownerId), { action: "status", id: order.id, status: "returning" });
    await movement("incomes", "2026-12-22", 60, "DEVOLUCION ZAPATERIA INVENTADA");
    await run("orders", later(10));
    assertEquals(sent.at(-1)!.method, "editMessageText");
    assertStringIncludes(sent.at(-1)!.text, "Ya no hace falta");
  });
  assertEquals((await loadOrders(context(ownerId))).find((row) => row.item)!.status, "returned");
});

dbTest("reposición: tres compras con intervalo, y nada si ya está en la lista", async (ownerId) => {
  await savePreferences(db, ownerId, { topics: ["restock"] });
  for (const today of ["2026-12-01", "2026-12-08", "2026-12-15"]) {
    await addShoppingItems(db, ["Leche"]);
    const [item] = await listShoppingItems(db);
    await tickShoppingItem(db, item.id, { ownerId, today });
  }
  await withLocalTelegram(async (sent) => {
    await run("restock");
    assertEquals(sent[0].text, "💡 ¿Añado «Leche» a la compra?");
    const suggestion = (await findSuggestion(db, ownerId, { key: "restock:leche:2026-12-15" }))!;
    assertStringIncludes(suggestion.reason, "3 veces, cada 7 días");
    await addShoppingItems(db, ["leche"]);
    await run("restock", later(10));
    assertStringIncludes(sent.at(-1)!.text, "Ya no hace falta");
  });
});

dbTest("cumpleaños: prevé lo que se gastó el año pasado y no lo repite", async (ownerId) => {
  await savePreferences(db, ownerId, { topics: ["birthdays"] });
  check(await db.from("birthdays").insert({ name: "Persona Ficticia", month: 12, day: 30 }));
  await movement("expenses", "2025-12-26", 35, "Regalo cumple");
  await movement("expenses", "2025-12-26", 90, "Supermercado Falso");
  await withLocalTelegram(async (sent) => {
    await run("birthdays");
    assertEquals(sent[0].buttons.flat().some(({ text }) => text.startsWith("Prever 35,00")), true);
    const [{ key }] = check(await db.from("suggestions").select("key")) as { key: string }[];
    const suggestion = (await findSuggestion(db, ownerId, { key }))!;
    await resolveSuggestion(db, ownerId, suggestion, "done", NOW);
    assertEquals(check(await db.from("planned_movements").select("direction,amount,planned_on")), [
      { direction: "out", amount: 35, planned_on: "2026-12-30" },
    ]);
    const count = sent.length;
    await run("birthdays", later(10));
    assertEquals(sent.length, count);
  });
});

dbTest("noticias: solo titulares recientes con un interés declarado, una al día", async (ownerId) => {
  await savePreferences(db, ownerId, { topics: ["news"], interests: ["robots"] });
  const outerFetch = globalThis.fetch;
  const item = (title: string, date: string) =>
    `<item><title>${title}</title><link>https://prensa.test/${date.length}${title.length}</link><pubDate>${date}</pubDate></item>`;
  const feed = `<rss><channel>${item("Los robots aprenden a cocinar", "Tue, 22 Dec 2026 07:00:00 GMT")}${
    item("Robots de hace días", "Sat, 19 Dec 2026 07:00:00 GMT")
  }${item("Otra cosa distinta", "Tue, 22 Dec 2026 08:00:00 GMT")}</channel></rss>`;
  await withLocalTelegram(async (sent: SentMessage[]) => {
    const telegramFetch = globalThis.fetch;
    globalThis.fetch = (input, init) =>
      String(input instanceof Request ? input.url : input).startsWith("https://api.telegram.org/")
        ? telegramFetch(input, init)
        : Promise.resolve(new Response(feed));
    await run("news");
    assertEquals(sent.length, 1);
    assertStringIncludes(sent[0].text, "Los robots aprenden a cocinar");
    globalThis.fetch = telegramFetch;
    await run("news", later(10));
    assertEquals(sent.length, 1);
  });
  globalThis.fetch = outerFetch;
});

dbTest("peso: cuenta lo del mes pasado sin decir que una cosa cause la otra", async (ownerId) => {
  await savePreferences(db, ownerId, { topics: ["weight"] });
  const [habit] = check(
    await db.from("habits").insert({ name: "Caminar", created_at: "2026-10-01T10:00:00Z" }).select("id"),
  ) as { id: number }[];
  check(await db.from("weight_entries").insert([{ date: "2026-11-02", kg: 80 }, { date: "2026-11-28", kg: 79.2 }]));
  check(
    await db.from("habit_checks").insert([
      { habit_id: habit.id, date: "2026-11-03", done: true },
      { habit_id: habit.id, date: "2026-11-04", done: false },
    ]),
  );
  await withLocalTelegram(async (sent) => {
    await run("weight");
    assertStringIncludes(sent[0].text, "de 80 kg a 79,2 kg. Hábitos: Caminar, 1 de 2 días apuntados.");
  });
  const [{ reason }] = check(await db.from("suggestions").select("reason")) as { reason: string }[];
  assertStringIncludes(reason, "no digo que uno cause el otro");
});

dbTest("un compromiso solo es tarea si se confirma, y rechazado no se vuelve a proponer", async () => {
  const answer = { intent: "commitment", text: "Mandar el informe a Persona Ficticia", date: "2026-12-24" };
  await withLocalTelegram(() =>
    withGroq(answer, async () => {
      const say = () => replyToText(db, "le he dicho que el jueves le mando el informe", NOW);
      const press = async (reply: BotReply, name: string) => {
        const button = reply.buttons!.flat().find(({ text }) => text === name)!;
        return await applyOperationButton(db, parseOperationButton(button.callback_data!)!, NOW);
      };
      const tasks = async () => check(await db.from("tasks").select("text,scheduled_on"));
      const first = await say() as BotReply;
      assertStringIncludes(first.text, "¿Te lo apunto como tarea?");
      assertEquals(await tasks(), []);
      await press(first, "Descartar");
      assertEquals(await tasks(), []);
      assertEquals(typeof await say(), "string");
      assertEquals(check(await db.from("operations").select("status")), [{ status: "discarded" }]);
      check(await db.from("operations").delete().eq("status", "discarded"));
      await press(await say() as BotReply, "Apuntar");
      assertEquals(await tasks(), [{ text: answer.text, scheduled_on: "2026-12-24" }]);
    })
  );
});

dbTest("los pedidos y las compras de una cuenta no los ve ni los toca otra", async (ownerId) => {
  const other = await createAccount();
  await writeOrder(context(ownerId), SHOES);
  const [order] = await loadOrders(context(ownerId));
  assertEquals(await loadOrders(context(other)), []);
  await assertRejects(() => writeOrder(context(other), { action: "delete", id: order.id }));
  await assertRejects(() => writeOrder(context(other), { action: "status", id: order.id, status: "returned" }));
  assertEquals((await loadOrders(context(ownerId))).length, 1);
});
