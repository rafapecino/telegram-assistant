import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import {
  applyForwardedButton,
  describeForwardOrigin,
  type ForwardedMessage,
  forwardedNoteText,
  isForwardedText,
  parseForwardedButton,
  replyToForwarded,
} from "./forwarded.ts";
import { MAX_NOTE_LENGTH } from "./notes.ts";
import { fakeDb } from "./testing.ts";

const NOW = new Date("2026-10-21T10:00:00Z");
const fromMarta = (text: string): ForwardedMessage => ({
  text,
  forward_origin: { type: "user", sender_user: { first_name: "Marta", last_name: "Prueba" } },
});

Deno.test("solo es un reenvío de texto si trae origen y algo escrito", () => {
  assertEquals(isForwardedText({ text: "hola" }), false);
  assertEquals(isForwardedText({ text: "  ", forward_origin: { type: "hidden_user", sender_user_name: "X" } }), false);
  assertEquals(isForwardedText(fromMarta("hola")), true);
});

Deno.test("dice de quién viene el reenvío, también si la persona o el canal lo ocultan", () => {
  assertEquals(describeForwardOrigin(fromMarta("x").forward_origin), "Marta Prueba");
  assertEquals(describeForwardOrigin({ type: "hidden_user", sender_user_name: "Ana Oculta" }), "Ana Oculta");
  assertEquals(describeForwardOrigin({ type: "channel", chat: { title: "Canal de prueba" } }), "Canal de prueba");
  assertEquals(describeForwardOrigin({ type: "chat", sender_chat: {} }), null);
});

Deno.test("la nota lleva el texto y el origen; si no cabe, recorta el texto y avisa", () => {
  assertEquals(forwardedNoteText(fromMarta(" Nos vemos a las 5 ")), {
    text: "Nos vemos a las 5\n(Reenviado de Marta Prueba)",
    isTruncated: false,
  });
  const long = forwardedNoteText(fromMarta("a".repeat(MAX_NOTE_LENGTH + 50)));
  assertEquals(long.text.length, MAX_NOTE_LENGTH);
  assertEquals(long.isTruncated, true);
  assertStringIncludes(long.text, "(Reenviado de Marta Prueba)");
});

Deno.test("reenviar guarda la nota sin llamar al modelo y ofrece recordarla mañana", async () => {
  const { db, queries } = fakeDb(() => ({ data: { id: 7 }, error: null }));
  const reply = await replyToForwarded(db, fromMarta("Nos vemos a las 5"));
  assertEquals(queries[0][0], 'from("notes")');
  assertStringIncludes(queries[0][1], '"text":"Nos vemos a las 5\\n(Reenviado de Marta Prueba)"');
  assertStringIncludes(reply.text, "Guardado en notas: «Nos vemos a las 5»");
  assertEquals(reply.buttons?.[0][0].callback_data, "forwarded:remind:7");
});

Deno.test("un reenvío largo se resume en la respuesta, no se repite entero", async () => {
  const { db } = fakeDb(() => ({ data: { id: 8 }, error: null }));
  const reply = await replyToForwarded(db, fromMarta("b".repeat(200)));
  assertStringIncludes(reply.text, `«${"b".repeat(80)}…»`);
  assertEquals(reply.text.includes("b".repeat(81)), false);
});

Deno.test("el botón se lee solo si es de un reenvío", () => {
  assertEquals(parseForwardedButton("forwarded:remind:7"), 7);
  assertEquals(parseForwardedButton("forwarded:remind:x"), null);
  assertEquals(parseForwardedButton("reminder:done:7"), null);
});

Deno.test("recordarlo crea un recordatorio de mañana a las 9:00 con clave de origen, sin aviso previo", async () => {
  const { db, queries } = fakeDb((query) =>
    query.includes("maybeSingle()") ? { data: { text: "Nos vemos a las 5" }, error: null } : { error: null }
  );
  const result = await applyForwardedButton(db, 7, NOW);
  assertEquals(queries[1][0], 'from("reminders")');
  assertStringIncludes(queries[1][1], '"remind_at":"2026-10-22T07:00:00.000Z"');
  assertStringIncludes(queries[1][1], '"advance_minutes":0');
  assertStringIncludes(queries[1][1], '"origin_key":"forwarded:7"');
  assertStringIncludes(result.message.text, "Te lo recordaré el");
});

Deno.test("si la nota ya no existe no crea ningún recordatorio", async () => {
  const { db, queries } = fakeDb(() => ({ data: null, error: null }));
  const result = await applyForwardedButton(db, 7, NOW);
  assertEquals(result.message.text, "Esa nota ya no existe.");
  assertEquals(queries.length, 1);
});
