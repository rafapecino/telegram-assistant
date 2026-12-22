import { assertEquals } from "jsr:@std/assert@1.0.19";
import { createEvent, deleteEvent } from "./calendar.ts";
import { parseMessageIntent } from "./message-intent.ts";
import { parseOperationButton } from "./operations.ts";
import { fakeDb, withFakeFetch } from "./testing.ts";

const NOW = new Date("2026-12-22T11:00:00Z");

Deno.test("varias cosas en un mensaje se separan; una sola es como si fuera suelta", () => {
  const milk = { intent: "shopping", action: "add", items: ["leche"] };
  const entry = { intent: "entry", type: "expense", amount: 15 };
  assertEquals(parseMessageIntent({ intent: "multiple", operations: [entry, milk] }, NOW), {
    kind: "multiple",
    operations: [entry, milk],
  });
  assertEquals(parseMessageIntent({ intent: "multiple", operations: [milk] }, NOW), {
    kind: "shopping_add",
    items: ["leche"],
  });
  for (const operations of [undefined, [], ["leche"], null]) {
    assertEquals(parseMessageIntent({ intent: "multiple", operations }, NOW), { kind: "unknown" });
  }
});

Deno.test("los botones de una operación caben en Telegram y no admiten otra cosa", () => {
  const id = "0b9f2f0a-4a52-4b8e-9a51-0d1b1f0c7a11";
  assertEquals(parseOperationButton(`op:undo:${id}`), { action: "undo", id });
  assertEquals(`op:retry:${id}`.length <= 64, true);
  for (const data of [`op:borrar:${id}`, "op:undo:1", `op:undo:${id};x`]) {
    assertEquals(parseOperationButton(data), null);
  }
});

Deno.test("un evento con identificador propio no se duplica al reintentar y se puede quitar", async () => {
  const { db } = fakeDb(() => ({ data: { refresh_token: "r" }, error: null }));
  const env = { GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "s" };
  await withFakeFetch(env, (request) => {
    if (request.url.includes("oauth2")) return Response.json({ access_token: "t" });
    if (request.method === "DELETE") return new Response(null, { status: 410 });
    return Response.json({ error: { message: "The requested identifier already exists." } }, { status: 409 });
  }, async (requests) => {
    await createEvent(db, { kind: "calendar_create_all_day", title: "Cita", date: "2026-12-24" }, "abc0");
    await deleteEvent(db, "abc0");
    const calls = requests.filter((request) => request.url.includes("calendar/v3"));
    assertEquals((await calls[0].json()).id, "abc0");
    assertEquals(new URL(calls[1].url).pathname.endsWith("/events/abc0"), true);
  });
});
