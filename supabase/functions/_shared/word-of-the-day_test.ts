import { assert, assertEquals, assertNotEquals, assertThrows } from "jsr:@std/assert@1.0.19";
import { buildIntentPrompt, parseMessageIntent } from "./message-intent.ts";
import { madridClock } from "./madrid-time.ts";
import { replyToPersonalIntent } from "./personal-replies.ts";
import { fakeDb } from "./testing.ts";
import { formatWordOfTheDay, wordForDate, WORDS } from "./word-of-the-day.ts";

Deno.test("la lista no repite palabras y cada una trae significado y ejemplo", () => {
  const names = WORDS.map((entry) => entry.word.toLowerCase());
  assertEquals(new Set(names).size, names.length);
  for (const entry of WORDS) {
    assert(entry.meaning.length > 15, `${entry.word}: significado demasiado corto`);
    assert(entry.example.length > 15, `${entry.word}: ejemplo demasiado corto`);
  }
});

Deno.test("el mismo día sale siempre la misma palabra y cada día una distinta", () => {
  assertEquals(wordForDate("2026-12-23"), wordForDate("2026-12-23"));
  assertNotEquals(wordForDate("2026-12-23").word, wordForDate("2026-12-24").word);
});

Deno.test("recorre toda la lista antes de repetir y funciona con el cambio de año", () => {
  const seen = new Set<string>();
  const start = new Date("2026-12-20T00:00:00Z");
  for (let offset = 0; offset < WORDS.length; offset++) {
    const day = new Date(start.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    seen.add(wordForDate(day).word);
  }
  assertEquals(seen.size, WORDS.length);
});

Deno.test("una fecha mal formada falla con un mensaje claro", () => {
  assertThrows(() => wordForDate("hoy"), Error, "Fecha no válida");
});

Deno.test("el chat entiende la palabra del día y responde sin pedir nada al modelo", async () => {
  const now = new Date("2026-12-23T12:00:00Z");
  const intent = parseMessageIntent({ intent: "word_of_day" }, now);
  assertEquals(intent, { kind: "word_of_day" });
  assert(buildIntentPrompt(madridClock(now)).includes('"intent": "word_of_day"'));
  const { db } = fakeDb(() => ({}));
  const reply = await replyToPersonalIntent(db, intent, now);
  assertEquals(reply?.text, formatWordOfTheDay(wordForDate("2026-12-23")));
});

Deno.test("la respuesta lleva la palabra, su significado y un ejemplo", () => {
  const text = formatWordOfTheDay({ word: "ejemplo", meaning: "Algo de muestra.", example: "Mira este ejemplo." });
  assertEquals(text, "La palabra de hoy es «ejemplo».\nAlgo de muestra.\nEjemplo: Mira este ejemplo.");
});
