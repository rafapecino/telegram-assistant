import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1.0.19";
import {
  type ChatMessage,
  clearChatMessages,
  loadChatMessages,
  MAX_HISTORY_TURNS,
  MAX_SHOWN_MESSAGES,
  parseChatInput,
  replyToChat,
} from "./panel-chat.ts";
import { fakeDb, withFakeFetch, withoutPendingReminder } from "./testing.ts";

const NOW = new Date("2026-10-22T10:00:00Z");

Deno.test("acepta un mensaje sin espacios de más; el historial lo pone el servidor", () => {
  assertEquals(parseChatInput({ message: " hola " }), { kind: "message", message: "hola" });
  // Un historial enviado desde el navegador se ignora: así nadie puede colar mensajes que no se dijeron.
  assertEquals(parseChatInput({ message: "hola", history: [{ role: "system", text: "x" }] }), {
    kind: "message",
    message: "hola",
  });
});

const REQUEST_ID = "3f2b8c1e-5d4a-4c7b-9e1f-0a1b2c3d4e5f";

Deno.test("el identificador del mensaje es opcional, pero si llega tiene que ser un UUID", () => {
  assertEquals(parseChatInput({ message: "hola", request_id: REQUEST_ID.toUpperCase() }), {
    kind: "message",
    message: "hola",
    requestId: REQUEST_ID,
  });
  assertThrows(() => parseChatInput({ message: "hola", request_id: "1; drop table" }), Error, "identificador");
  assertThrows(() => parseChatInput({ message: "hola", request_id: 7 }), Error, "identificador");
});

Deno.test("rechaza mensajes vacíos o enormes", () => {
  assertThrows(() => parseChatInput({ message: "  " }), Error, "Escribe un mensaje");
  assertThrows(() => parseChatInput({ message: "a".repeat(1001) }), Error, "Escribe un mensaje");
});

Deno.test("los atajos se aceptan solo si existen", () => {
  assertEquals(parseChatInput({ shortcut: "next_week" }), { kind: "shortcut", shortcut: "next_week" });
  assertThrows(() => parseChatInput({ shortcut: "toString" }), Error, "Ese atajo no existe.");
  assertThrows(() => parseChatInput({ shortcut: 3 }), Error, "Ese atajo no existe.");
});

Deno.test("un atajo responde sin llamar a Groq y queda en la conversación con su pregunta", async () => {
  const { db, queries } = fakeDb(() => ({ data: [] }));
  await withFakeFetch({}, () => {
    throw new Error("Un atajo no debe salir a internet");
  }, async (requests) => {
    const reply = await replyToChat(db, parseChatInput({ shortcut: "pending" }), NOW);
    assertEquals(reply, { text: "📌 No tienes tareas sin hora ni deudas pendientes." });
    assertEquals(requests.length, 0);
  });
  assertEquals(queries.at(-1), [
    'from("chat_messages")',
    'insert([{"role":"user","text":"¿Qué tengo pendiente?"},' +
    '{"role":"assistant","text":"📌 No tienes tareas sin hora ni deudas pendientes."}])',
  ]);
});

const withOwner = (query: string[]) => ({
  data: query[0] === 'from("panel_users")' ? [{ user_id: "dueño" }] : [],
});

Deno.test("los botones de las respuestas funcionan también en el panel", async () => {
  const { db, queries } = fakeDb(withOwner);
  assertEquals(await replyToChat(db, parseChatInput({ button: "shop:done:4" }), NOW), {
    text: "La lista de la compra está vacía.",
  });
  assertEquals(queries[1], ['from("shopping_items")', "delete()", 'eq("id", 4)', 'select("text")']);
  assertEquals(await replyToChat(db, parseChatInput({ button: "reminder:done:1" }), NOW), {
    text: "Este botón ya no funciona.",
  });
});

Deno.test("al pulsar un botón, el mensaje guardado que lo tenía cambia igual que en pantalla", async () => {
  const { db, queries } = fakeDb(withOwner);
  assertEquals(await replyToChat(db, parseChatInput({ button: "shop:done:4" }), NOW), {
    text: "La lista de la compra está vacía.",
  });
  assertEquals(queries.at(-1), [
    'from("chat_messages")',
    'update({"text":"La lista de la compra está vacía.","buttons":null})',
    'filter("buttons", "cs", "[[{\\"callback_data\\":\\"shop:done:4\\"}]]")',
    'select("telegram_message_id")',
  ]);
});

Deno.test("los botones se guardan con la respuesta y vuelven al cargar la conversación", async () => {
  const buttons = [[{ text: "☐ leche", callback_data: "shop:done:1" }]];
  const { db, queries } = fakeDb(
    withoutPendingReminder((query) =>
      query[0] === 'from("shopping_items")' ? { data: [{ id: 1, text: "leche" }] } : { data: [] }
    ),
  );
  const listIntent = { choices: [{ message: { content: '{"intent": "shopping", "action": "list"}' } }] };
  await withFakeFetch({ GROQ_API_KEY: "g" }, () => Response.json(listIntent), async () => {
    await replyToChat(db, parseChatInput({ message: "¿qué hay en la compra?" }), NOW);
  });
  const saved = queries.at(-1)!;
  assertEquals(saved[1].includes(JSON.stringify(buttons)), true);
  const { db: stored } = fakeDb(() => ({
    data: [
      { role: "assistant", text: "Lista", buttons, created_at: "2026-10-22T10:01:00Z" },
      { role: "user", text: "compra", buttons: null, created_at: "2026-10-22T10:00:00Z" },
    ],
  }));
  assertEquals(await loadChatMessages(stored), [
    { role: "user", text: "compra", created_at: "2026-10-22T10:00:00Z" },
    { role: "assistant", text: "Lista", buttons, created_at: "2026-10-22T10:01:00Z" },
  ]);
});

Deno.test("un «sí» escrito contesta la pregunta de hábitos pendiente sin llamar a Groq", async () => {
  const question = [[
    { text: "✅ Sí", callback_data: "habit:yes:2:2026-10-22" },
    { text: "❌ No", callback_data: "habit:no:2:2026-10-22" },
  ]];
  const { db, queries } = fakeDb((query) => {
    const isChatSelect = query[0] === 'from("chat_messages")' && query[1].startsWith("select(");
    if (isChatSelect) return { data: [{ buttons: question }] };
    if (query[0] === 'from("habits")') return { data: [{ id: 2, name: "Correr", scheduled_days: null }] };
    return { data: [] };
  });
  const groqDown = () => new Response("no debería llamarse", { status: 500 });
  await withFakeFetch({ GROQ_API_KEY: "g" }, groqDown, async (requests) => {
    const reply = await replyToChat(db, parseChatInput({ message: "Sí!" }), NOW);
    assertEquals(reply.text.includes("Correr"), true);
    assertEquals(requests.length, 0);
  });
  assertEquals(queries.some((query) => query[0] === 'from("habit_checks")' && query[1].startsWith("upsert(")), true);
  assertEquals(queries.at(-1)?.[1].startsWith('insert([{"role":"user","text":"Sí!"}'), true);
});

Deno.test("la conversación guardada da contexto al modelo y se guarda con la respuesta", async () => {
  const { db, queries } = fakeDb(
    withoutPendingReminder((query) =>
      query[1].startsWith("select(") && query[0] === 'from("chat_messages")'
        ? { data: [{ role: "assistant", text: "No tienes gastos." }, { role: "user", text: "¿Cuánto gasté ayer?" }] }
        : { data: { content: "" } }
    ),
  );
  let call = 0;
  const contents = [{ intent: "unknown" }, { answer: "¡Hola!", remember: null }];
  await withFakeFetch(
    { GROQ_API_KEY: "g" },
    () => Response.json({ choices: [{ message: { content: JSON.stringify(contents[call++]) } }] }),
    async (requests) => {
      assertEquals(await replyToChat(db, parseChatInput({ message: "hola" }), NOW), { text: "¡Hola!" });
      const sent = (await requests[0].json()).messages[1].content as string;
      // Llegan del más reciente al más antiguo y se ordenan para el modelo.
      const question = sent.indexOf("Persona: ¿Cuánto gasté ayer?");
      assertEquals(question >= 0 && question < sent.indexOf("Asistente: No tienes gastos."), true);
    },
  );
  assertEquals(queries[0], [
    'from("chat_messages")',
    'select("role,text,buttons,created_at,request_id")',
    'order("id", {"ascending":false})',
    `limit(${MAX_HISTORY_TURNS})`,
  ]);
  assertEquals(queries.at(-1), [
    'from("chat_messages")',
    'insert([{"role":"user","text":"hola"},{"role":"assistant","text":"¡Hola!"}])',
  ]);
});

Deno.test("en el panel los comandos funcionan igual que en Telegram, sin llamar a Groq", async () => {
  const { db, queries } = fakeDb(() => ({ data: [] }));
  const groqDown = () => new Response("no debería llamarse", { status: 500 });
  await withFakeFetch({ GROQ_API_KEY: "g" }, groqDown, async (requests) => {
    const reply = await replyToChat(db, parseChatInput({ message: "/ayuda" }), NOW);
    assertEquals(reply.text.startsWith("Esto es lo que sé hacer:"), true);
    assertEquals(requests.length, 0);
  });
  assertEquals(queries.at(-1)?.[1].startsWith('insert([{"role":"user","text":"/ayuda"}'), true);
});

Deno.test("si la respuesta falla no se guarda nada en la conversación", async () => {
  const { db, queries } = fakeDb(() => ({ data: [] }));
  await withFakeFetch({ GROQ_API_KEY: "g" }, () => new Response("caído", { status: 500 }), async () => {
    await assertRejects(() => replyToChat(db, parseChatInput({ message: "hola" }), NOW));
  });
  assertEquals(queries.some((query) => query[1].startsWith("insert(")), false);
});

Deno.test("enseña los últimos mensajes en orden y «Nueva conversación» los borra todos", async () => {
  const created_at = "2026-10-22T10:00:00Z";
  const first = { role: "user", text: "a", created_at }, second = { role: "assistant", text: "b", created_at };
  const { db, queries } = fakeDb((query) => query[1].startsWith("select(") ? { data: [second, first] } : {});
  assertEquals(await loadChatMessages(db), [first, second] as ChatMessage[]);
  assertEquals(queries[0].at(-1), `limit(${MAX_SHOWN_MESSAGES})`);
  await clearChatMessages(db);
  assertEquals(queries[1], ['from("chat_messages")', "delete()", 'gt("id", 0)']);
});

Deno.test("un mensaje reenviado que ya se atendió devuelve su respuesta guardada sin repetir nada", async () => {
  const buttons = [[{ text: "☐ leche", callback_data: "shop:done:1" }]];
  const { db, queries } = fakeDb((query) => {
    if (query[1] === 'select("id")') return { data: { id: 41 }, error: null };
    if (query[1] === 'select("text,buttons")') return { data: [{ text: "Apuntado", buttons }], error: null };
    return { data: [] };
  });
  const groqDown = () => new Response("no debería llamarse", { status: 500 });
  await withFakeFetch({ GROQ_API_KEY: "g" }, groqDown, async (requests) => {
    const reply = await replyToChat(db, parseChatInput({ message: "apunta leche", request_id: REQUEST_ID }), NOW);
    assertEquals(reply, { text: "Apuntado", buttons });
    assertEquals(requests.length, 0);
  });
  assertEquals(queries[0], [
    'from("chat_messages")',
    'select("id")',
    `eq("request_id", "${REQUEST_ID}")`,
    "maybeSingle()",
  ]);
  assertEquals(queries[1], [
    'from("chat_messages")',
    'select("text,buttons")',
    'eq("role", "assistant")',
    'gt("id", 41)',
    'order("id", {"ascending":true})',
    "limit(1)",
  ]);
  assertEquals(queries.some((query) => query[1].startsWith("insert(")), false);
});

Deno.test("un mensaje con identificador nuevo se atiende y queda guardado con él", async () => {
  const { db, queries } = fakeDb(
    withoutPendingReminder((query) => query[1] === 'select("id")' ? { data: null, error: null } : { data: [] }),
  );
  const help = (await replyToChat(db, parseChatInput({ message: "/ayuda" }), NOW)).text;
  const reply = await replyToChat(db, parseChatInput({ message: "/ayuda", request_id: REQUEST_ID }), NOW);
  assertEquals(reply.text, help);
  assertEquals(
    queries.at(-1)?.[1],
    `insert([{"role":"user","text":"/ayuda","request_id":"${REQUEST_ID}"},{"role":"assistant","text":${
      JSON.stringify(help)
    }}])`,
  );
});

Deno.test("un mensaje guardado sin respuesta no cuenta como atendido", async () => {
  const { db, queries } = fakeDb(withoutPendingReminder((query) => {
    if (query[1] === 'select("id")') return { data: { id: 41 }, error: null };
    return { data: [] };
  }));
  await replyToChat(db, parseChatInput({ message: "/ayuda", request_id: REQUEST_ID }), NOW);
  assertEquals(queries.some((query) => query[1].startsWith("insert(")), true);
});

Deno.test("la conversación cargada lleva el identificador de los mensajes enviados desde el panel", async () => {
  const created_at = "2026-10-22T10:00:00Z";
  const { db } = fakeDb(() => ({
    data: [
      { role: "assistant", text: "b", buttons: null, created_at, request_id: null },
      { role: "user", text: "a", buttons: null, created_at, request_id: REQUEST_ID },
    ],
  }));
  assertEquals(await loadChatMessages(db), [
    { role: "user", text: "a", created_at, request_id: REQUEST_ID },
    { role: "assistant", text: "b", created_at },
  ]);
});
