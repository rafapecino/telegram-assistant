// Inicio, motor de sugerencias, modos y repaso semanal contra la base local.
import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import type { Candidate } from "../functions/_shared/candidates.ts";
import { buildContext, loadHome, resolveAttention } from "../functions/_shared/home.ts";
import { applyPersonalButton } from "../functions/_shared/personal-replies.ts";
import { loadPreferences, type Preferences, savePreferences } from "../functions/_shared/preferences.ts";
import { type NamedGenerator, runSuggestions } from "../functions/_shared/suggestion-engine.ts";
import { SUGGESTION_SOURCES } from "../functions/_shared/suggestion-sources.ts";
import { sendWeeklyReview } from "../functions/_shared/weekly-review.ts";
import { loadAutomations } from "../functions/_shared/automations.ts";
import { check, createAccount, db, dbTest, withLocalTelegram } from "./helpers.ts";

const NOW = new Date("2026-12-22T11:00:00Z");
const later = (minutes: number, from = NOW) => new Date(from.getTime() + minutes * 60_000);

const addTask = async (text: string, scheduled_on: string) =>
  check(await db.from("tasks").insert({ text, scheduled_on }).select("id").single())!.id as number;

const candidate = (key: string, changes: Partial<Candidate> = {}): Candidate => ({
  key: `test:${key}`,
  series: "de_prueba",
  topic: "orders",
  title: `Aviso ${key}`,
  reason: "Porque sí.",
  sources: ["una prueba"],
  priority: 10,
  section: "deliveries",
  ...changes,
});

/** Una fuente cuyo contenido se cambia entre vueltas. */
function source(topic: NamedGenerator["topic"], list: () => Candidate[]): NamedGenerator {
  return { name: "prueba", topic, prefix: "test:", generate: () => Promise.resolve(list()) };
}
const enable = (ownerId: string, changes: Partial<Preferences> = {}) =>
  savePreferences(db, ownerId, { topics: ["orders", "tasks", "departures"], ...changes });
const statusOf = async (key: string) =>
  check(await db.from("suggestions").select("status").eq("key", `test:${key}`).single())!.status;

dbTest("el Inicio enseña como mucho tres asuntos, lo más atrasado primero, y no inventa ninguno", async (ownerId) => {
  const context = buildContext(db, ownerId, NOW);
  assertEquals(await loadHome(context), { items: [], hiddenCount: 0, tasks: [], hasFailures: false });
  await addTask("Para hoy", "2026-12-22");
  assertEquals((await loadHome(context)).items.map((item) => item.title), ["Para hoy"]);
  await addTask("De hace una semana", "2026-12-15");
  await addTask("De ayer", "2026-12-21");
  await addTask("De mañana", "2026-12-23");
  await addTask("De hace un mes", "2026-11-22");
  const home = await loadHome(context);
  assertEquals(home.items.map((item) => item.title), ["De hace un mes", "De hace una semana", "De ayer"]);
  assertEquals([home.hiddenCount, home.items[0].actionLabel, home.items[0].section], [1, "Hecho", "reminders"]);
});

dbTest(
  "completar, aplazar y descartar un asunto del Inicio; una doble pulsación solo cuenta una vez",
  async (ownerId) => {
    const [done, snoozed, dismissed] = [
      await addTask("Completar", "2026-12-20"),
      await addTask("Aplazar", "2026-12-20"),
      await addTask("Descartar", "2026-12-20"),
    ];
    const context = buildContext(db, ownerId, NOW);
    const answers = await Promise.all(
      [1, 2, 3].map(() => resolveAttention(context, { key: `task:${done}`, resolution: "done" })),
    );
    assertEquals(answers.filter((text) => text === "Tarea completada.").length, 1);
    await resolveAttention(context, { key: `task:${snoozed}`, resolution: "later" });
    await resolveAttention(context, { key: `task:${dismissed}`, resolution: "dismiss" });
    assertEquals((await loadHome(context)).items, []);
    // Descartar el aviso no completa la tarea: sigue en su lista.
    assertEquals((await loadHome(context)).tasks.length, 2);
    const afterSnooze = await loadHome(buildContext(db, ownerId, later(181)));
    assertEquals(afterSnooze.items.map((item) => item.title), ["Aplazar"]);
    await assertRejects(() => resolveAttention(context, { key: "task:999999", resolution: "done" }));
    await assertRejects(() => resolveAttention(context, { key: `task:${snoozed}`, resolution: "borrar" }));
  },
);

dbTest("una tarea completada y vuelta a abrir se puede completar otra vez desde el Inicio", async (ownerId) => {
  const id = await addTask("Reabierta", "2026-12-20"), context = buildContext(db, ownerId, NOW);
  await resolveAttention(context, { key: `task:${id}`, resolution: "done" });
  check(await db.from("tasks").update({ completed_at: null }).eq("id", id));
  assertEquals((await loadHome(context)).items.length, 1);
  assertEquals(await resolveAttention(context, { key: `task:${id}`, resolution: "done" }), "Tarea completada.");
});

dbTest("contestar un hábito desde el Inicio vale para su día y lo quita de los pendientes", async (ownerId) => {
  const habit = check(
    await db.from("habits").insert({ name: "Leer", ask_time: "09:00", created_at: "2026-12-01T10:00:00Z" })
      .select("id").single(),
  )!;
  const context = buildContext(db, ownerId, NOW);
  const keys = (await loadHome(context)).items.map((item) => item.key);
  assertEquals(keys, [`habit:${habit.id}:2026-12-22`, `habit:${habit.id}:2026-12-21`]);
  await resolveAttention(context, { key: keys[1], resolution: "no" });
  const checks = check(await db.from("habit_checks").select("date,done"));
  assertEquals(checks, [{ date: "2026-12-21", done: false }]);
  assertEquals((await loadHome(context)).items.map((item) => item.key), [keys[0]]);
});

dbTest("lo que decide una cuenta no cambia lo que ve la otra", async (ownerId) => {
  const otherId = await createAccount(), id = await addTask("Compartida en la prueba", "2026-12-20");
  await resolveAttention(buildContext(db, otherId, NOW), { key: `task:${id}`, resolution: "dismiss" });
  assertEquals((await loadHome(buildContext(db, ownerId, NOW))).items.length, 1);
  await savePreferences(db, otherId, { mode: "vacation", topics: ["orders"], max_daily_suggestions: 9 });
  const own = await loadPreferences(db, ownerId);
  assertEquals([own.mode, own.topics, own.max_daily_suggestions], ["normal", [], 2]);
  // El botón de la sugerencia de otra cuenta no hace nada.
  const row = check(await db.from("suggestions").select("id").eq("owner_id", otherId).single())!;
  await withLocalTelegram(async () => {
    const result = await applyPersonalButton(db, `sug:done:${row.id}`, NOW);
    assertEquals(result?.toast, "Ya no existe");
  });
});

dbTest("sin activar temas no se envía nada; al activarlos, una vez y con sus botones", async (ownerId) => {
  await addTask("Llevo días aquí", "2026-12-18");
  await addTask("Solo de ayer", "2026-12-21");
  await withLocalTelegram(async (sent) => {
    assertEquals(await runSuggestions(db, NOW, SUGGESTION_SOURCES), 0);
    await enable(ownerId);
    assertEquals(await runSuggestions(db, later(10), SUGGESTION_SOURCES), 1);
    assertEquals(await runSuggestions(db, later(20), SUGGESTION_SOURCES), 0);
    assertEquals(sent.map((message) => message.text), ["💡 Llevo días aquí"]);
    assertEquals(sent[0].buttons.flat().map((button) => button.text), [
      "Hecho",
      "Más tarde",
      "¿Por qué me avisas?",
      "No volver a sugerir",
    ]);
    const why = sent[0].buttons.flat()[2].callback_data;
    const explained = await applyPersonalButton(db, why, NOW);
    assertStringIncludes(explained!.message.text, "Pendiente desde el viernes 18 de diciembre.");
    assertEquals(explained!.message.buttons?.length, 2);
  });
});

dbTest("dos trabajadores a la vez no duplican avisos ni se saltan el cupo diario", async (ownerId) => {
  await enable(ownerId);
  const list = ["a", "b", "c", "d"].map((key, index) => candidate(key, { priority: index }));
  await withLocalTelegram(async (sent) => {
    await Promise.all([1, 2, 3, 4].map(() => runSuggestions(db, NOW, [source("orders", () => list)])));
    assertEquals(sent.map((message) => message.text), ["💡 Aviso d", "💡 Aviso c"]);
    assertEquals(await runSuggestions(db, later(10), [source("orders", () => list)]), 0);
    // Al día siguiente hay cupo otra vez.
    assertEquals(await runSuggestions(db, later(24 * 60), [source("orders", () => list)]), 2);
  });
});

dbTest("una cita cancelada mientras espera no se envía, y si ya se envió pierde los botones", async (ownerId) => {
  await enable(ownerId);
  let list = [candidate("cita"), candidate("enviada")];
  const night = new Date("2026-12-22T22:30:00Z"), morning = new Date("2026-12-23T07:00:00Z");
  await withLocalTelegram(async (sent) => {
    assertEquals(await runSuggestions(db, night, [source("orders", () => list)]), 0);
    list = [candidate("enviada")];
    assertEquals(await runSuggestions(db, morning, [source("orders", () => list)]), 1);
    assertEquals([sent[0].text, await statusOf("cita")], ["💡 Aviso enviada", "expired"]);
    list = [];
    await runSuggestions(db, later(10, morning), [source("orders", () => list)]);
    assertEquals([sent[1].method, sent[1].buttons], ["editMessageText", []]);
    assertStringIncludes(sent[1].text, "Ya no hace falta");
  });
});

dbTest("de noche solo pasa lo urgente; lo caducado no se envía por la mañana", async (ownerId) => {
  await enable(ownerId);
  const night = new Date("2026-12-22T22:30:00Z"), morning = new Date("2026-12-23T07:00:00Z");
  const list = [
    candidate("urgente", { priority: 100 }),
    candidate("caduca", { validUntil: new Date("2026-12-23T01:00:00Z") }),
  ];
  await withLocalTelegram(async (sent) => {
    await runSuggestions(db, night, [source("orders", () => list)]);
    await runSuggestions(db, morning, [source("orders", () => list)]);
    assertEquals(sent.map((message) => message.text), ["💡 Aviso urgente"]);
    assertEquals(await statusOf("caduca"), "expired");
  });
});

dbTest("las vacaciones callan sugerencias opcionales, nunca lo pedido expresamente", async (ownerId) => {
  await enable(ownerId, { mode: "vacation" });
  await withLocalTelegram(async (sent) => {
    await runSuggestions(db, NOW, [
      { ...source("tasks", () => [candidate("tarea", { topic: "tasks" })]) },
      {
        name: "regla",
        topic: "explicit",
        prefix: "rule:",
        generate: () => Promise.resolve([{ ...candidate("x"), key: "rule:1", topic: "explicit", title: "Tu regla" }]),
      },
    ]);
    assertEquals(sent.map((message) => message.text), ["💡 Tu regla"]);
    await savePreferences(db, ownerId, { is_paused: true, max_daily_suggestions: 0 });
    const rule: NamedGenerator = {
      name: "regla",
      topic: "explicit",
      prefix: "rule:",
      generate: () =>
        Promise.resolve(
          [1, 2].map((id) => ({ ...candidate("x"), key: `rule:${id}`, topic: "explicit", title: `R${id}` })),
        ),
    };
    assertEquals(await runSuggestions(db, later(10), [rule]), 1);
  });
});

dbTest("un fallo del proveedor se reintenta con espera; si falla el generador no se retira nada", async (ownerId) => {
  await enable(ownerId);
  const sources = [source("orders", () => [candidate("a")])];
  let isDown = true;
  await withLocalTelegram(async (sent) => {
    assertEquals(await runSuggestions(db, NOW, sources), 0);
    assertEquals(await statusOf("a"), "pending");
    isDown = false;
    const broken = { ...sources[0], generate: () => Promise.reject(new Error("sin datos")) };
    await runSuggestions(db, later(10), [broken]);
    assertEquals([sent.length, await statusOf("a")], [0, "pending"]);
    assertEquals(await runSuggestions(db, later(20), sources), 1);
  }, () => isDown ? Response.json({ ok: false, description: "caído" }, { status: 502 }) : Response.json({}));
});

dbTest("«Más tarde» vuelve a su hora y «No volver a sugerir» silencia la familia", async (ownerId) => {
  await enable(ownerId, { max_daily_suggestions: 5 });
  const list = [candidate("a")];
  await withLocalTelegram(async (sent) => {
    const run = (at: Date) => runSuggestions(db, at, [source("orders", () => list)]);
    await run(NOW);
    const [snooze, mute] = [sent[0].buttons[0][1].callback_data, sent[0].buttons[1][1].callback_data];
    await applyPersonalButton(db, snooze, later(5));
    assertEquals(await run(later(60)), 0);
    assertEquals(await run(later(190)), 1);
    await applyPersonalButton(db, mute, later(200));
    list.push(candidate("b"));
    assertEquals(await run(later(210)), 0);
    assertEquals((await loadPreferences(db, ownerId)).muted_series, ["de_prueba"]);
  });
});

dbTest("con el canal «panel» no se manda nada a Telegram y la sugerencia sale en el Inicio", async (ownerId) => {
  await enable(ownerId, { channel: "panel" });
  await withLocalTelegram(async (sent) => {
    assertEquals(await runSuggestions(db, NOW, [source("orders", () => [candidate("a")])]), 1);
    assertEquals(sent, []);
  });
  const { items } = await loadHome(buildContext(db, ownerId, NOW));
  assertEquals([items[0].title, items[0].canMute], ["Aviso a", true]);
  const { metrics, suggestions } = await loadAutomations(db, ownerId, NOW);
  assertEquals([suggestions.length, metrics.deliveriesSent, metrics.accepted], [1, 1, 0]);
});

dbTest("el repaso semanal sale una vez aunque se repita la tarea, y se puede quitar", async (ownerId) => {
  const sunday = new Date("2026-12-27T18:00:00Z");
  await withLocalTelegram(async (sent) => {
    await Promise.all([1, 2, 3].map(() => sendWeeklyReview(db, sunday)));
    assertEquals(sent.length, 1);
    assertStringIncludes(sent[0].text, "Del lunes 21 de diciembre al domingo 27 de diciembre");
    await savePreferences(db, ownerId, { weekly_review: false });
    assertEquals(await sendWeeklyReview(db, new Date("2027-01-03T18:00:00Z")), null);
    assertEquals(sent.length, 1);
  });
});
