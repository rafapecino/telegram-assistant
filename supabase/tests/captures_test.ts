// Fotos y documentos contra la base local: propuesta, confirmación, repetidos y dos cuentas. El lector es de mentira.
import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { captureForPanel, replyToDocument, resolveCapture } from "../functions/_shared/captures.ts";
import { UserFacingError } from "../functions/_shared/errors.ts";
import { buildContext } from "../functions/_shared/home.ts";
import { applyPersonalButton } from "../functions/_shared/personal-replies.ts";
import type { BotReply } from "../functions/_shared/telegram.ts";
import { check, createAccount, db, dbTest } from "./helpers.ts";

const NOW = new Date("2026-12-22T11:00:00Z");
const photo = (seed: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, seed]);
const TICKET = {
  kind: "expense",
  merchant: "Farmacia Inventada",
  total: 12.5,
  currency: "EUR",
  date: "2026-12-21",
  category: "Salud",
};
const VISION = ["VISION_LLM_URL", "VISION_LLM_API_KEY", "VISION_LLM_MODEL"];

/** Durante `test`, el lector de fotos y Groq contestan por orden con `answers`. */
async function reading<T>(answers: unknown[], test: () => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  for (const name of VISION) Deno.env.set(name, "https://lector.invalid");
  Deno.env.set("GROQ_API_KEY", "clave-ficticia");
  globalThis.fetch = () =>
    Promise.resolve(Response.json({ choices: [{ message: { content: JSON.stringify(answers.shift()) } }] }));
  try {
    return await test();
  } finally {
    globalThis.fetch = realFetch;
    for (const name of VISION) Deno.env.delete(name);
  }
}
const expenses = async () => check(await db.from("expenses").select("amount,booking_date,category").order("id"));
const send = (seed: number, caption?: string) => replyToDocument(db, new Blob([photo(seed)]), caption, NOW);
const press = async (reply: BotReply, label: string) =>
  (await applyPersonalButton(db, reply.buttons!.flat().find(({ text }) => text === label)!.callback_data, NOW))!;

dbTest(
  "por Telegram, un ticket se propone y solo se guarda al confirmarlo; mandarlo otra vez no lo repite",
  async () => {
    const reply = await reading([TICKET], () => send(1));
    assertStringIncludes(reply.text, "📄 ¿Lo guardo?");
    assertEquals(await expenses(), []);
    assertEquals((await press(reply, "Guardar")).toast, "Guardado");
    assertEquals((await press(reply, "Guardar")).toast, "Esto ya estaba resuelto.");
    assertStringIncludes((await reading([TICKET], () => send(1))).text, "ya me lo habías mandado");
    assertEquals(await expenses(), [{ amount: 12.5, booking_date: "2026-12-21", category: "Salud" }]);
  },
);

dbTest("corregir lo leído vuelve a pedir confirmación; otra foto del mismo ticket avisa", async () => {
  await reading([TICKET], () => send(1));
  const fixed = { intent: "entry", type: "expense", amount: 13, description: "Farmacia Inventada", category: "Salud" };
  const reply = await reading([TICKET, { operation: { ...fixed, date: "2026-12-21" } }], () => send(2, "eran 13"));
  assertStringIncludes(reply.text, "13,00");
  assertEquals(await expenses(), []);
  await press(reply, "Guardar");
  const again = await reading([{ ...TICKET, total: 13 }], () => send(3));
  assertStringIncludes(again.text, "Ya hay un gasto de 13,00");
  await press(again, "Descartar");
  assertEquals((await expenses() as unknown[]).length, 1);
});

dbTest("sin lector, el pie de foto o el siguiente mensaje dicen qué es", async () => {
  const reply = await send(1);
  assertStringIncludes(reply.text, "No he podido leer el documento");
  assertStringIncludes((await replyToDocument(db, new Blob(["hola"]), undefined, NOW)).text, "formato no me vale");
  assertEquals(await expenses(), []);
});

dbTest(
  "en el panel se revisa en un formulario, avisa de lo repetido y falla sin perder la propuesta",
  async (ownerId) => {
    const context = buildContext(db, ownerId, NOW);
    const capture = await reading([{ ...TICKET, date: "2?-12" }], () => captureForPanel(context, photo(1)));
    assertEquals([capture.isReadable, capture.kind, capture.notes.length, capture.alreadySaved], [
      true,
      "expense",
      1,
      null,
    ]);
    const form = { id: capture.id, kind: "expense", description: "Farmacia", category: "Salud", date: "2026-12-21" };
    await assertRejects(() => resolveCapture(context, { ...form, amount: "" }), UserFacingError);
    await assertRejects(() => resolveCapture(context, { ...form, amount: "0" }), UserFacingError, "mayor que 0");
    await resolveCapture(context, { ...form, amount: "12.50" });
    const second = await captureForPanel(context, photo(2));
    assertEquals([second.isReadable, second.values.amount], [false, null]);
    const repeated = { ...form, id: second.id, amount: "12.50" };
    await assertRejects(() => resolveCapture(context, repeated), UserFacingError, "Ya hay un gasto");
    await resolveCapture(context, { ...repeated, accept_duplicate: true });
    assertEquals((await expenses() as unknown[]).length, 2);
    assertStringIncludes((await captureForPanel(context, photo(2))).alreadySaved!, "Gasto");
  },
);

dbTest("otra cuenta no ve ni confirma mis documentos, y su mismo archivo es otro", async (ownerId) => {
  const mine = buildContext(db, ownerId, NOW), other = buildContext(db, await createAccount(), NOW);
  const { id } = await captureForPanel(mine, photo(1));
  await assertRejects(() => resolveCapture(other, { id, action: "discard" }), UserFacingError, "ya no está");
  assertEquals((await captureForPanel(other, photo(1))).id === id, false);
});
