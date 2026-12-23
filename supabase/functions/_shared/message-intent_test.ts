import { assert, assertEquals } from "jsr:@std/assert@1.0.19";
import { buildIntentPrompt, parseMessageIntent } from "./message-intent.ts";
import { madridClock } from "./madrid-time.ts";

const NOW = new Date("2026-10-21T10:00:00Z");

Deno.test("envía cada intención a la validación de su funcionalidad", () => {
  assertEquals(
    parseMessageIntent({ intent: "reminder", text: "llamar", local_datetime: "2026-10-22T17:00" }, NOW).kind,
    "reminder",
  );
  assertEquals(
    parseMessageIntent(
      { intent: "expenses_query", date_from: "2026-10-19", date_to: "2026-10-21", category: null },
      NOW,
    ),
    { kind: "expenses_query", query: { dateFrom: "2026-10-19", dateTo: "2026-10-21", category: null } },
  );
});

Deno.test("una intención desconocida o una respuesta rara no hacen nada", () => {
  assertEquals(parseMessageIntent({ intent: "unknown" }, NOW), { kind: "unknown" });
  assertEquals(parseMessageIntent({ intent: "borrar_todo" }, NOW), { kind: "unknown" });
  assertEquals(parseMessageIntent(null, NOW), { kind: "unknown" });
});

Deno.test("los presupuestos y el balance van a su propia validación", () => {
  assertEquals(
    parseMessageIntent({ intent: "budget", action: "set", category: "Ocio", monthly_limit: 50 }, NOW),
    { kind: "budget_set", category: "Ocio", monthlyLimit: 50 },
  );
  assertEquals(
    parseMessageIntent({ intent: "balance_query", date_from: "2026-10-01", date_to: "2026-10-21" }, NOW),
    { kind: "balance_query", dateFrom: "2026-10-01", dateTo: "2026-10-21" },
  );
});

Deno.test("las funciones personales van a su propia validación", () => {
  assertEquals(parseMessageIntent({ intent: "shopping", action: "add", items: ["pan"] }, NOW), {
    kind: "shopping_add",
    items: ["pan"],
  });
  assertEquals(parseMessageIntent({ intent: "note", action: "list" }, NOW), { kind: "note_list" });
  // El año de nacimiento se valida contra el año en curso en Madrid.
  assertEquals(
    parseMessageIntent({ intent: "birthday", action: "save", name: "Ana", month: 1, day: 2, year: 2027 }, NOW).kind,
    "invalid",
  );
  assertEquals(parseMessageIntent({ intent: "habit", action: "list" }, NOW), { kind: "habit_list" });
  assertEquals(
    parseMessageIntent({ intent: "calendar", action: "list", date_from: "2026-10-22", date_to: "2026-10-22" }, NOW)
      .kind,
    "calendar_list",
  );
});

Deno.test("el correo y el autobús van a su propia validación", () => {
  assertEquals(parseMessageIntent({ intent: "gmail", query: "from:hacienda" }, NOW), {
    kind: "gmail_search",
    query: "from:hacienda",
  });
  assertEquals(parseMessageIntent({ intent: "bus", action: "list" }, NOW), { kind: "bus_stop_list" });
  assertEquals(parseMessageIntent({ intent: "gmail", action: "block", sender: "uber" }, NOW), {
    kind: "gmail_block",
    sender: "uber",
  });
});

Deno.test("conectar o desconectar servicios va a su propia validación", () => {
  assertEquals(parseMessageIntent({ intent: "connection", service: "google", action: "connect" }, NOW), {
    kind: "connection_connect",
    service: "google",
  });
});

// Todas las intenciones que acepta parseMessageIntent: si el prompt deja de nombrar una, el modelo nunca la devolverá.
const PROMPTED_INTENTS = [
  "life",
  "reminder",
  "expenses_query",
  "budget",
  "balance_query",
  "shopping",
  "note",
  "birthday",
  "habit",
  "calendar",
  "weight",
  "manual_expense",
  "entry",
  "gmail",
  "bus",
  "connection",
  "markets",
  "prices",
  "weather",
  "mode",
  "money",
  "rule",
  "day_plan",
  "order",
  "commitment",
  "pattern",
  "expiry",
  "vehicle",
  "multiple",
  "unknown",
];

Deno.test("el prompt de intenciones nombra todas las intenciones", () => {
  const prompt = buildIntentPrompt(madridClock(NOW));
  for (const intent of PROMPTED_INTENTS) {
    assert(new RegExp(`"intent": ?"${intent}"`).test(prompt), `el prompt no menciona la intención ${intent}`);
  }
});

Deno.test("el prompt solo cambia en la última línea (la hora), para que Groq pueda reutilizar el resto", () => {
  const morning = buildIntentPrompt(madridClock(new Date("2026-10-21T08:00:00Z"))).split("\n");
  const evening = buildIntentPrompt(madridClock(new Date("2026-10-22T19:30:00Z"))).split("\n");
  assertEquals(morning.slice(0, -1), evening.slice(0, -1));
  assert(morning.at(-1)!.startsWith("Ahora en Madrid es"));
  assert(morning.at(-1) !== evening.at(-1));
});

Deno.test("el prompt de intenciones no crece sin que alguien lo decida", () => {
  // Pasó de unos 8.900 a 14.300 caracteres y agotaba la cuota gratuita de Groq. Si añades una funcionalidad y salta
  // esto, recorta lo que ya hay antes de subir el tope.
  const MAX_PROMPT_CHARACTERS = 14_500;
  const length = buildIntentPrompt(madridClock(NOW)).length;
  assert(length <= MAX_PROMPT_CHARACTERS, `el prompt tiene ${length} caracteres (máximo ${MAX_PROMPT_CHARACTERS})`);
});
