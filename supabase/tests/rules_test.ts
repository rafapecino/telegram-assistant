// Automatizaciones contra la base local, con los seis casos de la especificación. Tiempo y buses simulados.
import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { addDaysToDate } from "../functions/_shared/madrid-time.ts";
import { buildContext } from "../functions/_shared/home.ts";
import { loadRules, ruleSummaryLines, writeRule } from "../functions/_shared/rule-evaluation.ts";
import { applyOperationButton, parseOperationButton, recordOperations } from "../functions/_shared/operations.ts";
import { runSuggestions } from "../functions/_shared/suggestion-engine.ts";
import { SUGGESTION_SOURCES } from "../functions/_shared/suggestion-sources.ts";
import { check, createAccount, db, dbTest, type SentMessage, withLocalTelegram } from "./helpers.ts";

// Martes 22 de diciembre de 2026, a las 12:00 en Madrid.
const NOW = new Date("2026-12-22T11:00:00Z");
const TODAY = "2026-12-22";
const at = (utc: string) => new Date(`${utc}:00Z`);
const ruleSources = SUGGESTION_SOURCES.filter(({ prefix }) => prefix === "rule:");
const run = (now = NOW) => runSuggestions(db, now, ruleSources);
const context = (ownerId: string, now = NOW) => buildContext(db, ownerId, now);
const create = (ownerId: string, input: object, now = NOW) =>
  writeRule(context(ownerId, now), { action: "create", ...input });
const titles = (sent: SentMessage[]) => sent.map(({ text }) => text);
const load = async (ownerId: string, now = NOW) => (await loadRules(context(ownerId, now))).rules;

let serial = 0;
const movement = (amount: number, booking_date: string, description: string, extra = {}) => ({
  account_uid: "cuenta-ficticia",
  transaction_key: `regla-${++serial}`,
  amount,
  booking_date,
  description,
  currency: "EUR",
  ...extra,
});
const spend = async (amount: number, date = TODAY, category = "Restaurantes") =>
  check(await db.from("expenses").insert(movement(amount, date, "Bar Inventado", { category })));

/** Durante `test`, Open-Meteo responde con esta probabilidad de lluvia para mañana, o falla. */
async function withForecast(chance: number | null, test: () => Promise<void>): Promise<void> {
  const telegramFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== "api.open-meteo.com") return telegramFetch(input, init);
    if (chance === null) return Promise.resolve(new Response("caído", { status: 404 }));
    return Promise.resolve(Response.json({
      daily: {
        time: [TODAY, addDaysToDate(TODAY, 1)],
        temperature_2m_min: [3, 4],
        temperature_2m_max: [10, 9],
        weather_code: [0, 61],
        precipitation_probability_max: [0, chance],
      },
    }));
  };
  try {
    await test();
  } finally {
    globalThis.fetch = telegramFetch;
  }
}

dbTest("gasto: a 100 € no avisa, a 101 € avisa una vez ese mes y otra al siguiente", async (ownerId) => {
  await create(ownerId, { trigger: "spending", category: "Restaurantes", amount: 100 });
  await spend(60);
  await spend(40);
  await spend(500, TODAY, "Hogar");
  await spend(90, "2026-11-30");
  await withLocalTelegram(async (sent) => {
    await run();
    assertEquals(sent, []);
    const [rule] = await load(ownerId);
    assertStringIncludes(rule.last_reason!, "llevas 100,00");
    await spend(1);
    await run(at("2026-12-22T11:10"));
    await spend(50);
    await run(at("2026-12-22T11:20"));
    await run(at("2026-12-23T11:20"));
    assertEquals(sent.length, 1);
    assertStringIncludes(sent[0].text, "Has gastado 101,00");
    await spend(150, "2027-01-04");
    await run(at("2027-01-05T11:00"));
    // El de diciembre se retira de Telegram y llega el de enero.
    assertEquals(sent.map(({ method }) => method), ["sendMessage", "editMessageText", "sendMessage"]);
  });
  assertEquals((await load(ownerId))[0].runs.length, 2);
});

dbTest("lluvia: a su hora, con previsión; sin datos no dice que lloverá", async (ownerId) => {
  await create(ownerId, { trigger: "rain", at: "20:00", message: "Coge el paraguas" });
  await withLocalTelegram(async (sent) => {
    await withForecast(80, () => run().then(() => undefined));
    assertEquals(sent, [], "antes de su hora no se mira");
    await withForecast(null, () => run(at("2026-12-22T19:00")).then(() => undefined));
    assertEquals([sent.length, (await load(ownerId))[0].last_outcome], [0, "no_data"]);
    await withForecast(20, () => run(at("2026-12-22T19:10")).then(() => undefined));
    assertStringIncludes((await load(ownerId))[0].last_reason!, "20 % de probabilidad");
    await withForecast(80, () => run(at("2026-12-22T19:20")).then(() => undefined));
    // Ya avisada, no vuelve a preguntar por la previsión: withLocalTelegram fallaría si lo hiciera.
    await run(at("2026-12-22T19:30"));
    assertEquals(titles(sent), ["💡 Coge el paraguas. Mañana puede llover (80 %)."]);
  });
});

dbTest("cobro: solo con un ingreso contabilizado de quien paga, y no mueve dinero", async (ownerId) => {
  const pay = { trigger: "income", payer: "Empresa Inventada", message: "Aparta 300 €" };
  await assertRejects(() => create(ownerId, { ...pay, payer: null }), Error, "¿Quién te ingresa la nómina?");
  const add = async (amount: number, date: string, description: string) =>
    check(await db.from("incomes").insert(movement(amount, date, description)));
  await add(1500, "2026-11-28", "NOMINA EMPRESA INVENTADA SL");
  const { preview } = await writeRule(context(ownerId), { ...pay, action: "preview" }) as {
    preview: { simulation: string };
  };
  assertStringIncludes(preview.simulation, "habría avisado: Aparta 300 €. Ha entrado 1500,00");
  await create(ownerId, pay);
  await add(20, TODAY, "Bizum de Empresa Otra");
  await withLocalTelegram(async (sent) => {
    await run();
    assertEquals(sent, [], "ni la nómina anterior ni un ingreso parecido");
    await add(1600, TODAY, "NOMINA EMPRESA INVENTADA SL");
    await run(at("2026-12-22T11:10"));
    await run(at("2026-12-22T11:20"));
    assertEquals(sent.length, 1);
  });
  assertEquals(check(await db.from("reserves").select("id")), []);
  assertEquals(check(await db.from("expenses").select("id")), []);
});

dbTest("hábito: cuenta solo los días que tocaba con un «no» apuntado", async (ownerId) => {
  const habit = check(
    await db.from("habits").insert({
      name: "Gimnasio",
      scheduled_days: [1, 3, 5],
      created_at: "2026-11-01T10:00:00Z",
    }).select("id").single(),
  )!;
  await create(ownerId, {
    trigger: "habit_missed",
    habit: "gimnasio",
    times: 3,
    message: "Vuelve",
    action_type: "task",
  });
  const answer = async (date: string, done: boolean) =>
    check(await db.from("habit_checks").insert({ habit_id: habit.id, date, done }));
  await answer("2026-12-11", true); // viernes
  await answer("2026-12-14", false); // lunes
  await answer("2026-12-15", false); // martes: no tocaba
  // El miércoles 16 se quedó sin contestar: no es una falta.
  await answer("2026-12-18", false); // viernes
  await withLocalTelegram(async (sent) => {
    await run();
    assertEquals(sent, []);
    assertStringIncludes((await load(ownerId))[0].last_reason!, "Llevas 2 faltas");
    await answer("2026-12-21", false); // lunes
    await run(at("2026-12-22T11:10"));
    await answer("2026-12-23", false);
    await run(at("2026-12-24T11:10"));
    assertEquals(sent.length, 1, "la misma racha avisa una sola vez");
    assertEquals(sent[0].buttons[0][0].text, "Crear tarea");
  });
});

dbTest("transporte: pide solo lo que falta y avisa a la hora, con la parada configurada", async (ownerId) => {
  const rule = { trigger: "transit", stop: "Trabajo", weekdays: [4], at: "17:45", line: "627" };
  await assertRejects(() => create(ownerId, rule), Error, "Me falta la parada");
  // 06002 es cabecera de línea: sale del horario guardado, sin llamar a nadie.
  check(await db.from("bus_stops").insert({ name: "Trabajo", stop_id: "06002", network: "interurbano" }));
  await assertRejects(() => create(ownerId, { ...rule, at: null }), Error, "¿A qué hora lo miro?");
  await assertRejects(() => create(ownerId, { ...rule, stop: null }), Error, "¿Desde qué parada?");
  await create(ownerId, rule);
  assertEquals((await load(ownerId))[0].nextCheckAt, "2026-12-24T16:45:00.000Z");
  await withLocalTelegram(async (sent) => {
    await run(at("2026-12-23T16:50"));
    await run(at("2026-12-24T16:30"));
    assertEquals(sent, []);
    await run(at("2026-12-24T16:50"));
    await run(at("2026-12-24T17:00"));
    assertEquals(sent.length, 1);
    assertStringIncludes(sent[0].text, "627");
  });
});

dbTest("precio: baja reciente y dinero disponible suficiente", async (ownerId) => {
  const watch = check(
    await db.from("price_watches").insert({
      query: "Consola inventada",
      best_price: 400,
      checked_at: NOW.toISOString(),
    })
      .select("id").single(),
  )!;
  await create(ownerId, { trigger: "price", product: "consola inventada" });
  const setBalance = async (booked: number) =>
    check(
      await db.from("bank_balances").upsert({
        account_uid: "cuenta-ficticia",
        booked,
        fetched_at: NOW.toISOString(),
      }),
    );
  const drop = async (old_price: number, new_price: number, when: Date) => {
    check(
      await db.from("price_drops").insert({ watch_id: watch.id, query: "x", old_price, new_price, observed_at: when }),
    );
    check(await db.from("price_watches").update({ best_price: new_price, checked_at: when }).eq("id", watch.id));
  };
  await withLocalTelegram(async (sent) => {
    await run();
    assertStringIncludes((await load(ownerId))[0].last_reason!, "no ha bajado");
    await drop(400, 350, at("2026-12-22T11:05"));
    await run(at("2026-12-22T11:10"));
    assertStringIncludes((await load(ownerId))[0].last_reason!, "no sé cuánto dinero");
    await setBalance(300);
    await run(at("2026-12-22T11:20"));
    assertStringIncludes((await load(ownerId))[0].last_reason!, "no te llega");
    assertEquals(sent, []);
    await setBalance(900);
    await run(at("2026-12-22T11:30"));
    await run(at("2026-12-22T11:40"));
    assertEquals(sent.length, 1);
    await run(at("2026-12-26T11:40"));
    assertStringIncludes((await load(ownerId))[0].last_reason!, "No tengo un precio reciente");
  });
});

dbTest("pausar, corregir, borrar y resumen de la mañana; otra cuenta no ve ni toca nada", async (ownerId) => {
  await create(ownerId, { trigger: "spending", amount: 100 });
  await create(ownerId, { trigger: "spending", amount: 90, action_type: "summary" });
  const [rule] = await load(ownerId), other = await createAccount();
  assertEquals((await loadRules(context(other))).rules, []);
  for (const action of ["pause", "edit", "delete"]) {
    await assertRejects(() => writeRule(context(other), { action, id: rule.id, trigger: "rain" }));
  }
  await spend(120);
  await withLocalTelegram(async (sent) => {
    await writeRule(context(ownerId), { action: "pause", id: rule.id });
    await run();
    assertEquals(sent, [], "una en pausa y la otra va al resumen");
    const morning = await ruleSummaryLines(context(ownerId, at("2026-12-23T07:00")));
    assertEquals(morning.length, 1);
    await writeRule(context(ownerId), { action: "resume", id: rule.id });
    await run(at("2026-12-22T11:10"));
    assertEquals(sent.length, 1);
    // Con otra condición empieza de nuevo.
    await writeRule(context(ownerId), { action: "edit", id: rule.id, trigger: "spending", amount: 119 });
    await run(at("2026-12-22T11:20"));
    assertEquals(titles(sent).filter((text) => text.includes("límite de aviso son 119,00")).length, 1);
    await writeRule(context(ownerId), { action: "delete", id: rule.id });
    await run(at("2026-12-22T11:30"));
  });
  assertEquals((await load(ownerId)).length, 1);
  const open = check(await db.from("suggestions").select("status").eq("owner_id", ownerId));
  assertEquals(open!.every(({ status }) => status === "expired"), true);
});

dbTest("nada fuera del esquema: ni otros disparadores ni otras acciones", async (ownerId) => {
  for (
    const input of [{ trigger: "sql" }, { trigger: "rain", action_type: "pay" }, { trigger: "spending", amount: -1 }]
  ) {
    await assertRejects(() => create(ownerId, input));
  }
  const { error } = await db.from("rules").insert({ owner_id: ownerId, config: { trigger: "code" }, action: "notify" });
  assertEquals(error?.code, "23514");
});

dbTest("por chat: interpretación y simulación, y solo se activa al confirmarla", async (ownerId) => {
  await spend(101);
  const raw = { intent: "rule", action: "create", trigger: "spending", category: "Restaurantes", amount: 100 };
  const reply = await recordOperations(db, [raw], NOW);
  assertStringIncludes(reply.text, "⚙️ ¿La activo? Cuando lo gastado en el mes en Restaurantes pase de 100,00");
  assertStringIncludes(reply.text, "Simulación: Con los datos de ahora avisaría");
  assertEquals(await load(ownerId), []);
  const press = async (label: string, from = reply) => {
    const button = from.buttons!.flat().find(({ text }) => text === label)!;
    return (await applyOperationButton(db, parseOperationButton(button.callback_data)!, NOW)).message;
  };
  const active = await press("Activar");
  assertEquals((await load(ownerId)).length, 1);
  await press("Deshacer", active);
  assertEquals(await load(ownerId), []);
  const missing = await recordOperations(db, [{ ...raw, amount: null }], NOW);
  assertStringIncludes(missing.text, "¿A partir de cuántos euros al mes?");
});
