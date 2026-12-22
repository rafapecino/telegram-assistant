import { assertEquals, assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { answerPendingQuestion } from "../functions/_shared/chat-questions.ts";
import { claimDelivery } from "../functions/_shared/deliveries.ts";
import { closeExpiredQuestions, sendDueHabitMessages } from "../functions/_shared/habits.ts";
import { replyToChat } from "../functions/_shared/panel-chat.ts";
import { applyPersonalButton } from "../functions/_shared/personal-replies.ts";
import { applyReminderButton, sendDueReminders } from "../functions/_shared/reminders.ts";
import { isNewUpdate } from "../functions/_shared/telegram-updates.ts";
import { check, createAccount, db, dbTest, withLocalTelegram } from "./helpers.ts";

// Martes 22 de diciembre de 2026, 18:00 en Madrid.
const AT_SIX = new Date("2026-12-22T17:00:05Z");
const TODAY = "2026-12-22";
const minutesAfter = (minutes: number) => new Date(AT_SIX.getTime() + minutes * 60_000);

async function createGym(): Promise<number> {
  return check(await db.from("habits").insert({ name: "Gimnasio", ask_time: "18:00" }).select("id").single())!.id;
}
const checks = async () => check(await db.from("habit_checks").select("date,done").order("date"));
const questions = async () =>
  check(await db.from("chat_messages").select("text,buttons,telegram_message_id").order("id"))!;

dbTest("dos ejecuciones simultáneas y otra repetida preguntan una sola vez", async () => {
  await createGym();
  await withLocalTelegram(async (sent) => {
    await Promise.all(Array.from({ length: 8 }, () => sendDueHabitMessages(db, AT_SIX)));
    await sendDueHabitMessages(db, minutesAfter(1));
    assertEquals(sent.map((message) => message.text), ["¿Has hecho «Gimnasio» hoy, martes 22 de diciembre?"]);
  });
  assertEquals((await questions()).length, 1);
});

dbTest("si Telegram falla se reintenta sin duplicar la pregunta del panel", async () => {
  await createGym();
  const busy = () => Response.json({ ok: false, error_code: 502, description: "Bad Gateway" }, { status: 502 });
  await withLocalTelegram(async (sent) => {
    assertEquals(await sendDueHabitMessages(db, AT_SIX), 0);
    // Todavía no toca reintentar.
    assertEquals(await sendDueHabitMessages(db, new Date(AT_SIX.getTime() + 10_000)), 0);
    assertEquals(await sendDueHabitMessages(db, minutesAfter(1)), 1);
    assertEquals(sent.length, 1);
  }, (attempt) => attempt === 1 ? busy() : Response.json({}));
  const saved = await questions();
  assertEquals([saved.length, saved[0].telegram_message_id], [1, 1000]);
});

dbTest("un envío sin respuesta no se repite: puede haber llegado", async () => {
  await createGym();
  await withLocalTelegram(async () => {
    await sendDueHabitMessages(db, AT_SIX);
    assertEquals(await sendDueHabitMessages(db, minutesAfter(5)), 0);
  }, () => {
    throw new DOMException("Signal timed out.", "TimeoutError");
  });
  assertEquals(check(await db.from("deliveries").select("status,attempts")), [{ status: "uncertain", attempts: 1 }]);
  // En el panel sí está, para contestarla allí.
  assertEquals((await questions()).length, 1);
});

dbTest("doble pulsación y respuesta desde el otro canal: vale la primera y la racha sube una vez", async () => {
  const id = await createGym();
  check(await db.from("habit_checks").insert({ habit_id: id, date: "2026-12-21", done: true }));
  await withLocalTelegram(async (sent) => {
    await sendDueHabitMessages(db, AT_SIX);
    const [[yes, no]] = sent[0].buttons;
    const results = await Promise.all([1, 2, 3].map(() => applyPersonalButton(db, yes.callback_data, minutesAfter(2))));
    assertEquals(
      new Set(results.map((result) => result?.message.text)),
      new Set(["✅ Gimnasio: hecho. Racha: 2 días."]),
    );
    assertEquals(results.filter((result) => result?.toast === "Apuntado").length, 1);
    // En el panel aún se ve la pregunta y se pulsa «No».
    const reply = await replyToChat(db, { kind: "button", data: no.callback_data }, minutesAfter(3));
    assertEquals(reply.text, "✅ Gimnasio: hecho. Racha: 2 días.");
  });
  assertEquals(await checks(), [{ date: "2026-12-21", done: true }, { date: TODAY, done: true }]);
  // Las dos copias se quedan sin botones.
  assertEquals((await questions()).map((question) => question.buttons), [null]);
});

dbTest("al día siguiente la pregunta vieja cuenta para su día y nunca para el actual", async () => {
  await createGym();
  await withLocalTelegram(async (sent) => {
    await sendDueHabitMessages(db, AT_SIX);
    const nextDay = minutesAfter(24 * 60);
    await sendDueHabitMessages(db, nextDay);
    assertEquals(sent.length, 2);
    const old = await applyPersonalButton(db, sent[0].buttons[0][0].callback_data, nextDay);
    assertEquals(old?.message.text, "✅ Gimnasio, martes 22 de diciembre: hecho.");
    assertEquals(await checks(), [{ date: TODAY, done: true }]);
    // Un «no» escrito contesta la de hoy, que es la más reciente.
    await answerPendingQuestion(db, "no", "telegram", nextDay);
    assertEquals(await checks(), [{ date: TODAY, done: true }, { date: "2026-12-23", done: false }]);
  });
});

dbTest("una pregunta caducada no apunta nada y pierde los botones sin borrarse", async () => {
  await createGym();
  await withLocalTelegram(async (sent) => {
    await sendDueHabitMessages(db, AT_SIX);
    const later = minutesAfter(3 * 24 * 60);
    const result = await applyPersonalButton(db, sent[0].buttons[0][0].callback_data, later);
    assertStringIncludes(result!.message.text, "ha caducado");
    assertEquals(await closeExpiredQuestions(db, later), 1);
    assertEquals([sent.at(-1)!.method, sent.at(-1)!.buttons], ["editMessageText", []]);
  });
  assertEquals(await checks(), []);
  const [question] = await questions();
  assertEquals(question.buttons, null);
  assertStringIncludes(question.text, "martes 22 de diciembre");
});

dbTest("cambiar la hora vuelve a preguntar y desactiva la copia anterior", async () => {
  const id = await createGym();
  await withLocalTelegram(async (sent) => {
    await sendDueHabitMessages(db, AT_SIX);
    check(await db.from("habits").update({ ask_time: "20:00" }).eq("id", id));
    await sendDueHabitMessages(db, minutesAfter(120));
    assertEquals(sent.map((message) => message.method), ["sendMessage", "sendMessage", "editMessageText"]);
    assertEquals([sent[2].messageId, sent[2].buttons], [1000, []]);
  });
  assertEquals((await questions()).length, 1);
});

dbTest("posponer dos veces el mismo aviso crea un solo recordatorio", async () => {
  const id = check(
    await db.from("reminders").insert({
      text: "Llamar",
      remind_at: AT_SIX.toISOString(),
      sent_at: AT_SIX.toISOString(),
    })
      .select("id").single(),
  )!.id;
  await Promise.all([1, 2].map(() => applyReminderButton(db, { action: "1h", reminderId: id }, AT_SIX, 77)));
  await applyReminderButton(db, { action: "tomorrow", reminderId: id }, AT_SIX, 77);
  assertEquals(check(await db.from("reminders").select("id").is("sent_at", null))!.length, 1);
});

dbTest("la misma clave de dos cuentas distintas son dos avisos", async (ownerId) => {
  const other = await createAccount(), delivery = { key: "habit:1", kind: "habit" };
  assertEquals(await claimDelivery(db, { ownerId, ...delivery }, AT_SIX), true);
  assertEquals(await claimDelivery(db, { ownerId: other, ...delivery }, AT_SIX), true);
  assertEquals(await claimDelivery(db, { ownerId, ...delivery }, AT_SIX), false);
});

dbTest("un mensaje que Telegram entrega varias veces se atiende una", async () => {
  const results = await Promise.all([1, 2, 3].map(() => isNewUpdate(db, 555)));
  assertEquals(results.filter(Boolean).length, 1);
  assertEquals(await isNewUpdate(db, 556), true);
});

async function addDueReminders(...texts: string[]) {
  check(await db.from("reminders").insert(texts.map((text) => ({ text, remind_at: AT_SIX.toISOString() }))));
}

dbTest("si falla un recordatorio, los demás salen y el que falló se reintenta", async () => {
  await addDueReminders("uno", "dos", "tres");
  const busy = () => Response.json({ ok: false, error_code: 502, description: "Bad Gateway" }, { status: 502 });
  await withLocalTelegram(async (sent) => {
    await assertRejects(() => sendDueReminders(db, AT_SIX));
    assertEquals(sent.length, 2);
    assertEquals(await sendDueReminders(db, minutesAfter(1)), 1);
    assertEquals(new Set(sent.map((message) => message.text)), new Set(["⏰ uno", "⏰ dos", "⏰ tres"]));
  }, (attempt) => attempt === 1 ? busy() : Response.json({}));
});

dbTest("un recordatorio sin respuesta de Telegram no se repite", async () => {
  await addDueReminders("uno");
  await withLocalTelegram(async () => {
    assertEquals(await sendDueReminders(db, AT_SIX), 1);
    assertEquals(await sendDueReminders(db, minutesAfter(1)), 0);
  }, () => {
    throw new DOMException("Signal timed out.", "TimeoutError");
  });
});
