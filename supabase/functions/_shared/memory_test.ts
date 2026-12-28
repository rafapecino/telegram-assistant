import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import {
  appendToMemory,
  applyMemoryButton,
  dayContext,
  inventFunnyLine,
  memoryContext,
  NICKNAMES,
  parseMemoryButton,
  parseMemorySuggestion,
  pickNicknames,
  saveMemory,
  withoutBannedTopics,
} from "./memory.ts";
import { fakeDb, withFakeFetch } from "./testing.ts";

const groqLine = (line: string) => () =>
  Response.json({ choices: [{ message: { content: JSON.stringify({ line }) } }] });

Deno.test("la frase graciosa se inventa con lo que hay en la memoria", async () => {
  const { db } = fakeDb(() => ({ data: { content: "Es ingeniero y toca la guitarra." } }));
  await withFakeFetch({ GROQ_API_KEY: "g" }, groqLine("Petzi, la guitarra te echa de menos."), async (requests) => {
    assertEquals(
      await inventFunnyLine(db, new Date("2026-12-22T07:00:00Z"), 14),
      "Petzi, la guitarra te echa de menos.",
    );
    const body = JSON.parse(await requests[0].text());
    assertStringIncludes(body.messages[1].content, "toca la guitarra");
    assertStringIncludes(body.messages[1].content, "Nochebuena: jueves, 24 de diciembre");
    assertStringIncludes(body.messages[0].content, "máximo 14 palabras");
    assertEquals(body.temperature, 1);
  });
});

Deno.test("el prompt pide una sola idea clara y prohíbe mezclar datos o inventar escenas", async () => {
  const { db } = fakeDb(() => ({ data: { content: "Le gustan las motos. Tiene un hermano." } }));
  await withFakeFetch({ GROQ_API_KEY: "g" }, groqLine("Petzi, otro lunes."), async (requests) => {
    await inventFunnyLine(db, new Date("2026-12-22T07:00:00Z"), 14);
    const instructions: string = JSON.parse(await requests[0].text()).messages[0].content;
    assertStringIncludes(instructions, "UN dato");
    assertStringIncludes(instructions, "No mezcles dos datos");
    assertStringIncludes(instructions, "ni le mandes hacer cosas ni le montes escenas absurdas");
    assertStringIncludes(instructions, "familiares");
  });
});

Deno.test("ni la tesis ni el café: no se le cuentan al modelo y, si los saca, se repite o se descarta", async () => {
  assertEquals(
    withoutBannedTopics("Es ingeniero. Está con la tesis.\n- Toma CAFÉ\n- Le gusta la guitarra"),
    "Es ingeniero.\n- Le gusta la guitarra",
  );
  const { db } = fakeDb(() => ({ data: { content: "Está con la tesis.\nEs ingeniero." } }));
  const now = new Date("2026-12-22T07:00:00Z");
  const lines = ["¿Un cafelito, Petzi?", "Petzi, qué honor."];
  await withFakeFetch({ GROQ_API_KEY: "g" }, () => groqLine(lines.shift()!)(), async (requests) => {
    assertEquals(await inventFunnyLine(db, now, 14), "Petzi, qué honor.");
    assertEquals(JSON.parse(await requests[0].text()).messages[1].content.includes("tesis"), false);
  });
  await withFakeFetch({ GROQ_API_KEY: "g" }, groqLine("¿Y la tesis, Rafa?"), async () => {
    await assertRejects(() => inventFunnyLine(db, now, 14), Error, "tema vetado");
  });
});

Deno.test("la frase sabe qué día es en Madrid y qué días señalados hay cerca", () => {
  // En UTC sigue siendo día 24.
  const christmas = dayContext(new Date("2026-12-24T23:30:00Z"));
  assertStringIncludes(christmas, "viernes, 25 de diciembre de 2026");
  assertStringIncludes(christmas, "Navidad (festivo): hoy; Santos Inocentes: lunes, 28 de diciembre");
  assertEquals(dayContext(new Date("2026-11-18T09:00:00Z")).includes("señalados"), false);
});

Deno.test("la memoria vacía no añade nada al chat y una demasiado larga no se guarda", async () => {
  assertEquals(memoryContext(""), "");
  const { db } = fakeDb(() => ({ error: null }));
  await assertRejects(() => saveMemory(db, "x".repeat(4001)), Error, "4000 caracteres");
});

Deno.test("los motes salen variados y nunca Rafita", () => {
  assertEquals(NICKNAMES.some((nickname) => /rafita/i.test(nickname)), false);
  const picked = pickNicknames(4);
  assertEquals(new Set(picked).size, 4);
  assertEquals(picked.every((nickname) => NICKNAMES.includes(nickname)), true);
});

Deno.test("la lista de motes no repite ninguno", () => {
  const normalized = NICKNAMES.map((nickname) => nickname.toLowerCase());
  assertEquals(new Set(normalized).size, normalized.length);
});

Deno.test("solo se propone un dato nuevo, corto y que no esté ya en la memoria", () => {
  assertEquals(parseMemorySuggestion({ remember: " Le encanta  el sushi. " }, ""), "Le encanta el sushi");
  assertEquals(parseMemorySuggestion({ remember: "Le encanta el sushi" }, "- le encanta el SUSHI"), null);
  assertEquals(parseMemorySuggestion({ remember: null }, ""), null);
  assertEquals(parseMemorySuggestion({ remember: "   " }, ""), null);
  assertEquals(parseMemorySuggestion({ remember: "x".repeat(301) }, ""), null);
  assertEquals(parseMemorySuggestion({ answer: "hola" }, ""), null);
});

Deno.test("el dato se añade como una línea más, y si no cabe no se toca la memoria", () => {
  assertEquals(appendToMemory("", "Le encanta el sushi"), "- Le encanta el sushi");
  assertEquals(appendToMemory("Es ingeniero.\n", "Le encanta el sushi"), "Es ingeniero.\n- Le encanta el sushi");
  assertEquals(appendToMemory("x".repeat(3990), "Le encanta el sushi"), null);
});

Deno.test("los botones de la memoria se reconocen y los demás no", () => {
  assertEquals(parseMemoryButton("memory:yes:7"), { suggestionId: 7, accept: true });
  assertEquals(parseMemoryButton("memory:no:7"), { suggestionId: 7, accept: false });
  assertEquals(parseMemoryButton("shop:done:7"), null);
});

const SUGGESTION = { text: "Le encanta el sushi", answer: "¡Qué buen gusto, Petzi!" };

Deno.test("«Guárdalo» apunta el dato en la memoria y borra la propuesta", async () => {
  const { db, queries } = fakeDb((query) => {
    if (query[0] === 'from("memory_suggestions")' && query[1].startsWith("select(")) return { data: SUGGESTION };
    if (query[0] === 'from("memory")' && query[1].startsWith("select(")) return { data: { content: "Es ingeniero." } };
    return { error: null };
  });
  assertEquals(await applyMemoryButton(db, { suggestionId: 7, accept: true }), {
    message: { text: "¡Qué buen gusto, Petzi!\n\n🧠 Apuntado en tu memoria: «Le encanta el sushi»" },
    toast: "Guardado",
  });
  const saved = queries.find((query) => query[0] === 'from("memory")' && query[1].startsWith("upsert("));
  assertStringIncludes(saved![1], "Es ingeniero.\\n- Le encanta el sushi");
  assertEquals(queries.at(-1), ['from("memory_suggestions")', "delete()", 'eq("id", 7)']);
});

Deno.test("«No» deja la respuesta sin la pregunta y no toca la memoria", async () => {
  const { db, queries } = fakeDb((query) => query[1].startsWith("select(") ? { data: SUGGESTION } : { error: null });
  assertEquals(await applyMemoryButton(db, { suggestionId: 7, accept: false }), {
    message: { text: "¡Qué buen gusto, Petzi!" },
    toast: "Vale, no lo apunto",
  });
  assertEquals(queries.some((query) => query[0] === 'from("memory")'), false);
});

Deno.test("si la memoria está llena lo dice y da el dato para añadirlo a mano", async () => {
  const { db, queries } = fakeDb((query) => {
    if (query[0] === 'from("memory_suggestions")' && query[1].startsWith("select(")) return { data: SUGGESTION };
    if (query[0] === 'from("memory")') return { data: { content: "x".repeat(3995) } };
    return { error: null };
  });
  const result = await applyMemoryButton(db, { suggestionId: 7, accept: true });
  assertEquals(result.toast, "Memoria llena");
  assertStringIncludes(result.message.text, "añádelo a mano: «Le encanta el sushi»");
  assertEquals(queries.some((query) => query[1].startsWith("upsert(")), false);
});

Deno.test("un botón de una propuesta ya respondida no hace nada", async () => {
  const { db, queries } = fakeDb(() => ({ data: null }));
  assertEquals((await applyMemoryButton(db, { suggestionId: 7, accept: true })).toast, "Ya respondida");
  assertEquals(queries.length, 1);
});
