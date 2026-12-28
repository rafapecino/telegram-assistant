import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { UserFacingError } from "./errors.ts";
import {
  applyReminderButton,
  listRemindersBetween,
  nextOccurrence,
  nextOccurrenceAfter,
  parseReminderButton,
  parseReminderRequest,
  postponedTime,
  postponeReminder,
  saveReminder,
  describeSavedReminder,
  sendDueReminders,
  snoozeUntil,
} from "./reminders.ts";
import { fakeDb, withTelegram } from "./testing.ts";

const NOW = new Date("2026-10-21T10:00:00Z");

Deno.test("acepta un recordatorio válido y convierte la hora de Madrid", () => {
  assertEquals(parseReminderRequest({ text: " llamar a Juan ", local_datetime: "2026-10-22T17:00" }, NOW), {
    kind: "reminder",
    text: "llamar a Juan",
    remindAt: new Date("2026-10-22T15:00:00Z"),
    repeat: null,
  });
});

Deno.test("rechaza fechas pasadas, mal formadas o textos vacíos", () => {
  assertEquals(parseReminderRequest({ text: "x", local_datetime: "2026-10-20T10:00" }, NOW), {
    kind: "invalid",
    message: "No he creado el recordatorio: la fecha que he entendido ya ha pasado.",
  });
  assertEquals(parseReminderRequest({ text: "x", local_datetime: "el jueves" }, NOW).kind, "invalid");
  assertEquals(parseReminderRequest({ text: "  ", local_datetime: "2026-10-22T17:00" }, NOW).kind, "invalid");
});

Deno.test("un recordatorio que se repite guarda cada cuánto, y una repetición desconocida se rechaza", () => {
  const weekly = parseReminderRequest({ text: "basura", local_datetime: "2026-10-26T21:00", repeat: "weekly" }, NOW);
  assertEquals(weekly.kind === "reminder" && weekly.repeat, "weekly");
  const yearly = parseReminderRequest({ text: "x", local_datetime: "2026-10-26T21:00", repeat: "yearly" }, NOW);
  assertEquals(yearly, {
    kind: "invalid",
    message: "No he creado el recordatorio: no he entendido cada cuánto se repite.",
  });
});

Deno.test("de lunes a viernes que empieza en sábado arranca el lunes a la misma hora", () => {
  // 24 de octubre de 2026 es sábado; el lunes 26 ya es horario de invierno (UTC+1).
  const request = parseReminderRequest({ text: "fichar", local_datetime: "2026-10-24T08:00", repeat: "weekdays" }, NOW);
  assertEquals(request.kind === "reminder" && request.remindAt, new Date("2026-10-26T07:00:00Z"));
});

Deno.test("cada día mantiene la hora local aunque cambie la hora (25 de octubre)", () => {
  // Sábado 24 a las 9:00 de verano (07:00 UTC) → domingo 25 a las 9:00 de invierno (08:00 UTC).
  assertEquals(nextOccurrence(new Date("2026-10-24T07:00:00Z"), "daily", null), new Date("2026-10-25T08:00:00Z"));
});

Deno.test("de lunes a viernes salta del viernes al lunes y cada semana suma siete días", () => {
  assertEquals(nextOccurrence(new Date("2026-10-23T07:00:00Z"), "weekdays", null), new Date("2026-10-26T08:00:00Z"));
  assertEquals(nextOccurrence(new Date("2026-11-02T08:00:00Z"), "weekly", null), new Date("2026-11-09T08:00:00Z"));
});

Deno.test("cada mes el día 31 pasa al último día de los meses cortos y vuelve al 31", () => {
  const february = nextOccurrence(new Date("2027-01-31T08:00:00Z"), "monthly", 31);
  assertEquals(february, new Date("2027-02-28T08:00:00Z"));
  // 31 de marzo ya es horario de verano (UTC+2).
  assertEquals(nextOccurrence(february, "monthly", 31), new Date("2027-03-31T07:00:00Z"));
  assertEquals(nextOccurrence(new Date("2026-12-15T08:00:00Z"), "monthly", 15), new Date("2027-01-15T08:00:00Z"));
});

Deno.test("si el bot ha estado parado, la siguiente vez salta a la primera que aún no ha pasado", () => {
  // Diario a las 9:00 desde el 1 de octubre; ahora son las 12:00 del 21 → toca el 22 a las 9:00.
  assertEquals(
    nextOccurrenceAfter(new Date("2026-10-01T07:00:00Z"), "daily", null, NOW),
    new Date("2026-10-22T07:00:00Z"),
  );
});

Deno.test("cada semana con días elegidos va al siguiente de esos días, también de una semana a otra", () => {
  // Miércoles 4 de noviembre de 2026 a las 9:00 (08:00 UTC); toca lunes y miércoles.
  assertEquals(
    nextOccurrence(new Date("2026-11-04T08:00:00Z"), "weekly", null, [1, 3]),
    new Date("2026-11-09T08:00:00Z"),
  );
  assertEquals(
    nextOccurrence(new Date("2026-11-09T08:00:00Z"), "weekly", null, [1, 3]),
    new Date("2026-11-11T08:00:00Z"),
  );
});

Deno.test("cada viernes dicho un miércoles empieza este viernes, aunque la fecha dada sea hoy", () => {
  // NOW es el miércoles 21 de octubre a las 12:00 en Madrid.
  const request = parseReminderRequest(
    { text: "Cerrar el TR", local_datetime: "2026-10-21T12:00", repeat: "weekly", repeat_weekdays: [5] },
    NOW,
  );
  assertEquals(request.kind === "reminder" && request.remindAt, new Date("2026-10-23T10:00:00Z"));
  assertEquals(request.kind === "reminder" && request.repeatWeekdays, [5]);
  if (request.kind !== "reminder") throw new Error("debía ser un recordatorio");
  assertStringIncludes(describeSavedReminder(request), "y después cada viernes");
});

Deno.test("los días de la semana solo valen con cada semana y bien escritos", () => {
  const base = { text: "x", local_datetime: "2026-10-26T21:00" };
  for (const wrong of [{ repeat: "daily", repeat_weekdays: [5] }, { repeat: "weekly", repeat_weekdays: [] },
    { repeat: "weekly", repeat_weekdays: [0] }, { repeat: "weekly", repeat_weekdays: [5, 5] }]) {
    assertEquals(parseReminderRequest({ ...base, ...wrong }, NOW).kind, "invalid");
  }
});

Deno.test("la agenda de otra semana despliega los recordatorios que se repiten y no repite los de una vez", async () => {
  // Próxima vez guardada: viernes 23 de octubre a las 12:00 (cada viernes) y lunes 26 a las 9:00 (cada día).
  const { db } = fakeDb(() => ({
    data: [
      { text: "Cerrar el TR", remind_at: "2026-10-23T10:00:00Z", repeat: "weekly", repeat_day: null, repeat_weekdays: [5] },
      { text: "Pastilla", remind_at: "2026-10-26T08:00:00Z", repeat: "daily", repeat_day: null, repeat_weekdays: null },
      { text: "Dentista", remind_at: "2026-10-28T15:00:00Z", repeat: null, repeat_day: null, repeat_weekdays: null },
    ],
  }));
  const found = await listRemindersBetween(db, "2026-10-29", "2026-10-30");
  assertEquals(found, [
    { text: "Pastilla", remind_at: "2026-10-29T08:00:00.000Z" },
    { text: "Pastilla", remind_at: "2026-10-30T08:00:00.000Z" },
    { text: "Cerrar el TR", remind_at: "2026-10-30T11:00:00.000Z" },
  ]);
});

Deno.test("lee los botones del aviso y descarta los que no son de un recordatorio", () => {
  assertEquals(parseReminderButton("reminder:1h:12"), { action: "1h", reminderId: 12 });
  assertEquals(parseReminderButton("reminder:tomorrow:7"), { action: "tomorrow", reminderId: 7 });
  assertEquals(parseReminderButton("reminder:borrar:7"), null);
  assertEquals(parseReminderButton("otra:cosa"), null);
});

Deno.test("posponer a mañana es a las 9:00 del día siguiente en Madrid, aunque en UTC aún sea hoy", () => {
  // 22:30 UTC del 21 son las 00:30 del 22 en Madrid: mañana es el 23.
  assertEquals(snoozeUntil("tomorrow", new Date("2026-10-21T22:30:00Z")), new Date("2026-10-23T07:00:00Z"));
  assertEquals(snoozeUntil("1h", NOW), new Date("2026-10-21T11:00:00Z"));
});

Deno.test("posponer crea un recordatorio nuevo de una sola vez y el aviso lo dice", async () => {
  const { db, queries } = fakeDb((query) =>
    query.includes("maybeSingle()") ? { data: { text: "llamar a Juan" }, error: null } : { error: null }
  );
  const text = await applyReminderButton(db, { action: "1h", reminderId: 3 }, NOW, 55);
  assertStringIncludes(text, "Pospuesto al miércoles, 21 de octubre, 13:00");
  assertEquals(queries[1][0], 'from("reminders")');
  assertStringIncludes(queries[1][1], '"text":"llamar a Juan","remind_at":"2026-10-21T11:00:00.000Z"');
  assertStringIncludes(queries[1][1], '"repeat":null');
});

const postponable = (reminder: Record<string, unknown> | null, movedRows = [{ id: 3 }]) =>
  fakeDb((query) =>
    query.some((step) => step.startsWith("update(")) ? { data: movedRows, error: null } : { data: reminder, error: null }
  );

Deno.test("posponer desde el panel suma a la hora del recordatorio; si ya pasó, a la actual", () => {
  const upcoming = new Date("2026-10-21T15:00:00Z");
  assertEquals(postponedTime(upcoming, "1h", NOW), new Date("2026-10-21T16:00:00Z"));
  assertEquals(postponedTime(new Date("2026-10-21T08:00:00Z"), "1h", NOW), new Date("2026-10-21T11:00:00Z"));
  assertEquals(postponedTime(upcoming, "tomorrow", NOW), new Date("2026-10-22T07:00:00Z"));
});

Deno.test("posponer mueve la misma fila y recalcula el aviso previo", async () => {
  const { db, queries } = postponable({ remind_at: "2026-10-21T15:00:00Z", repeat: null, advance_minutes: 30 });
  assertEquals(await postponeReminder(db, 3, "1h", NOW), new Date("2026-10-21T16:00:00Z"));
  const update = queries[1];
  assertStringIncludes(update[1], '"remind_at":"2026-10-21T16:00:00.000Z"');
  assertStringIncludes(update[1], '"advance_at":"2026-10-21T15:30:00.000Z"');
  assertStringIncludes(update[1], '"advance_notified_at":null');
  // Con `sent_at is null`: uno que acaba de sonar no se mueve.
  assertEquals(update.slice(2), ['eq("id", 3)', 'is("sent_at", null)', 'select("id")']);
});

Deno.test("un recordatorio que se repite no se pospone: se movería toda la serie", async () => {
  const { db, queries } = postponable({ remind_at: "2026-10-21T15:00:00Z", repeat: "weekly", advance_minutes: 30 });
  await assertRejects(() => postponeReminder(db, 3, "1h", NOW), UserFacingError, "se repite");
  assertEquals(queries.length, 1);
});

Deno.test("posponer hasta mañana no adelanta uno que ya está más lejos", async () => {
  const { db, queries } = postponable({ remind_at: "2026-10-30T15:00:00Z", repeat: null, advance_minutes: 0 });
  await assertRejects(() => postponeReminder(db, 3, "tomorrow", NOW), UserFacingError, "después de esa hora");
  assertEquals(queries.length, 1);
});

Deno.test("posponer uno que ya sonó, o que suena justo ahora, dice que ya no está pendiente", async () => {
  await assertRejects(() => postponeReminder(postponable(null).db, 3, "1h", NOW), UserFacingError, "ya ha sonado");
  const reminder = { remind_at: "2026-10-21T15:00:00Z", repeat: null, advance_minutes: 0 };
  await assertRejects(() => postponeReminder(postponable(reminder, []).db, 3, "1h", NOW), UserFacingError, "ya ha sonado");
});

Deno.test("el aviso lleva botones y los que se repiten se reprograman para la siguiente vez", async () => {
  const due = [
    { id: 1, text: "una vez", remind_at: "2026-10-21T10:00:00Z", repeat: null, repeat_day: null, advance_minutes: 30 },
    {
      id: 2,
      text: "cada semana",
      remind_at: "2026-10-21T10:00:00Z",
      repeat: "weekly",
      repeat_day: null,
      advance_minutes: 30,
    },
  ];
  const { db, queries } = fakeDb((query) => {
    if (query.some((step) => step.startsWith('update({"advance_notified_at"'))) return { data: [] };
    return query.some((step) => step.startsWith("select(")) ? { data: due } : {};
  });
  await withTelegram(async (requests) => {
    assertEquals(await sendDueReminders(db, NOW), 2);
    const sent = await Promise.all(requests.map((request) => request.json()));
    assertEquals(sent.map((message) => message.text), ["⏰ una vez", "⏰ cada semana"]);
    assertEquals(
      sent[0].reply_markup.inline_keyboard[0].map((button: { callback_data: string }) => button.callback_data),
      [
        "reminder:done:1",
        "reminder:1h:1",
        "reminder:tomorrow:1",
      ],
    );
  });
  // Solo el semanal se vuelve a programar: siete días después, sin marcar como enviado y con su aviso previo.
  assertEquals(queries.length, 3);
  assertEquals(queries[2].slice(1), [
    'update({"remind_at":"2026-10-28T11:00:00.000Z","sent_at":null,"advance_at":"2026-10-28T10:30:00.000Z",' +
    '"advance_notified_at":null})',
    'eq("id", 2)',
  ]);
});

Deno.test("el aviso previo llega antes de la hora y sin botones", async () => {
  const { db } = fakeDb((query) =>
    query.some((step) => step.startsWith('update({"advance_notified_at"'))
      ? { data: [{ id: 5, text: "dentista", remind_at: "2026-10-21T10:30:00Z" }] }
      : { data: [] }
  );
  await withTelegram(async (requests) => {
    assertEquals(await sendDueReminders(db, NOW), 0);
    const sent = await Promise.all(requests.map((request) => request.json()));
    assertEquals(sent.map((message) => message.text), [
      "🔔 Aviso previo: dentista\n📅 miércoles, 21 de octubre, 12:30",
    ]);
    assertEquals(sent[0].reply_markup, undefined);
  });
});

Deno.test("si se repite y la hora de hoy ya ha pasado, empieza la próxima vez", () => {
  // Miércoles 21 de octubre a las 12:00 en Madrid; pide «de lunes a viernes a las 9:30» desde hoy.
  const request = parseReminderRequest({
    text: "grabar las clases",
    local_datetime: "2026-10-21T09:30",
    repeat: "weekdays",
  }, NOW);
  assertEquals(request.kind === "reminder" && request.remindAt, new Date("2026-10-22T07:30:00Z"));
  const once = parseReminderRequest({ text: "grabar las clases", local_datetime: "2026-10-21T09:30" }, NOW);
  assertEquals(once.kind, "invalid");
});

Deno.test("se puede elegir no tener aviso previo, también en los que se repiten", async () => {
  const request = parseReminderRequest({
    text: "vitamina",
    local_datetime: "2026-10-22T09:00",
    repeat: "daily",
    advance_minutes: 0,
  }, NOW);
  assertEquals(request.kind === "reminder" && request.advanceMinutes, 0);
  const { db, queries } = fakeDb(() => ({}));
  await saveReminder(db, "vitamina", new Date("2026-10-22T07:00:00Z"), "daily", 0);
  assertStringIncludes(queries[0][1], '"advance_minutes":0,"advance_at":null');
  const due = [{
    id: 3,
    text: "vitamina",
    remind_at: "2026-10-21T10:00:00Z",
    repeat: "daily",
    repeat_day: null,
    advance_minutes: 0,
  }];
  const sent = fakeDb((query) => {
    if (query.some((step) => step.startsWith('update({"advance_notified_at"'))) return { data: [] };
    return query.some((step) => step.startsWith("select(")) ? { data: due } : {};
  });
  await withTelegram(async () => {
    assertEquals(await sendDueReminders(sent.db, NOW), 1);
  });
  assertStringIncludes(sent.queries.at(-1)![1], '"advance_at":null');
});

const MEDICAL_NOTES = "Ir en ayunas de 4 a 6 horas\nLlevar la primera orina de la mañana\nLlevar las gafas";

Deno.test("un recordatorio guarda sus indicaciones aparte del texto", () => {
  assertEquals(
    parseReminderRequest(
      { text: " Cita médica ", notes: ` ${MEDICAL_NOTES} `, local_datetime: "2026-10-22T08:30" },
      NOW,
    ),
    {
      kind: "reminder",
      text: "Cita médica",
      remindAt: new Date("2026-10-22T06:30:00Z"),
      repeat: null,
      notes: MEDICAL_NOTES,
    },
  );
});

Deno.test("sin día, el recordatorio queda pendiente de la fecha en vez de inventarla", () => {
  assertEquals(parseReminderRequest({ text: "Cita médica", notes: MEDICAL_NOTES, local_datetime: null }, NOW), {
    kind: "reminder_needs_date",
    text: "Cita médica",
    repeat: null,
    notes: MEDICAL_NOTES,
  });
});

Deno.test("unas indicaciones demasiado largas se rechazan", () => {
  const request = parseReminderRequest(
    { text: "x", notes: "a".repeat(1001), local_datetime: "2026-10-22T08:30" },
    NOW,
  );
  assertEquals(request.kind, "invalid");
});

Deno.test("guardar un recordatorio guarda también sus indicaciones", async () => {
  const { db, queries } = fakeDb(() => ({ error: null }));
  await saveReminder(db, "Cita médica", new Date("2026-10-22T06:30:00Z"), null, 1440, MEDICAL_NOTES);
  assertStringIncludes(queries[0][1], `"notes":${JSON.stringify(MEDICAL_NOTES)}`);
});

Deno.test("el aviso y el aviso previo llevan las indicaciones debajo", async () => {
  const reminder = { id: 7, text: "Cita médica", notes: MEDICAL_NOTES, remind_at: "2026-10-21T10:30:00Z" };
  const advance = fakeDb((query) =>
    query.some((step) => step.startsWith('update({"advance_notified_at"'))
      ? { data: [reminder] }
      : { data: [] }
  ).db;
  const due = fakeDb((query) =>
    query.some((step) => step.startsWith('update({"advance_notified_at"'))
      ? { data: [] }
      : { data: [{ ...reminder, repeat: null, repeat_day: null, advance_minutes: 1440 }] }
  ).db;
  await withTelegram(async (requests) => {
    await sendDueReminders(advance, NOW);
    await sendDueReminders(due, NOW);
    const sent = await Promise.all(requests.map((request) => request.json()));
    assertEquals(sent.map((message) => message.text), [
      `🔔 Aviso previo: Cita médica\n📅 miércoles, 21 de octubre, 12:30\n\n${MEDICAL_NOTES}`,
      `⏰ Cita médica\n\n${MEDICAL_NOTES}`,
    ]);
  });
});

Deno.test("posponer conserva las indicaciones", async () => {
  const { db, queries } = fakeDb((query) =>
    query.includes("maybeSingle()")
      ? { data: { text: "Cita médica", notes: MEDICAL_NOTES }, error: null }
      : { error: null }
  );
  await applyReminderButton(db, { action: "1h", reminderId: 7 }, NOW, 55);
  assertStringIncludes(queries[1][1], `"notes":${JSON.stringify(MEDICAL_NOTES)}`);
});
