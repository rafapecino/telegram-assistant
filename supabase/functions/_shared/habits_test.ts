import { assertEquals } from "jsr:@std/assert@1.0.19";
import {
  askHabits,
  currentStreak,
  describeAnswer,
  doneLastWeek,
  formatHabitList,
  formatHabitsForRange,
  habitButtons,
  isQuestionOpen,
  parseHabitButton,
  parseHabitRequest,
  recordHabit,
  sendDueHabitMessages,
} from "./habits.ts";
import { describeRequests, fakeDb, withTelegram } from "./testing.ts";

const TODAY = "2026-10-22";

function checks(dates: Record<string, boolean>, habitId = 1) {
  return Object.entries(dates).map(([date, done]) => ({ habit_id: habitId, date, done }));
}

Deno.test("entiende crear, apuntar, ver y borrar hábitos", () => {
  assertEquals(parseHabitRequest({ action: "create", name: " leer " }), { kind: "habit_create", name: "Leer" });
  assertEquals(parseHabitRequest({ action: "log", name: "leer", done: true }), {
    kind: "habit_log",
    name: "Leer",
    done: true,
  });
  assertEquals(parseHabitRequest({ action: "list" }), { kind: "habit_list" });
  assertEquals(parseHabitRequest({ action: "delete", name: "leer" }).kind, "habit_delete");
  // Sin saber si lo ha hecho no se apunta nada.
  assertEquals(parseHabitRequest({ action: "log", name: "leer", done: null }).kind, "invalid");
  assertEquals(parseHabitRequest({ action: "create", name: "" }).kind, "invalid");
});

Deno.test("la racha cuenta días seguidos y no se rompe si hoy aún no se ha contestado", () => {
  const history = { "2026-10-19": true, "2026-10-20": true, "2026-10-21": true };
  assertEquals(currentStreak(checks(history), TODAY), 3);
  assertEquals(currentStreak(checks({ ...history, [TODAY]: true }), TODAY), 4);
  assertEquals(currentStreak(checks({ ...history, [TODAY]: false }), TODAY), 0);
  // Un día sin hacer corta la racha.
  assertEquals(currentStreak(checks({ "2026-10-19": true, "2026-10-20": false, "2026-10-21": true }), TODAY), 1);
});

Deno.test("cuenta los días cumplidos de la última semana, hoy incluido", () => {
  const history = { "2026-10-15": true, "2026-10-16": true, "2026-10-20": false, [TODAY]: true };
  assertEquals(doneLastWeek(checks(history), TODAY), 2);
});

Deno.test("los botones llevan el hábito y el día en que se preguntó", () => {
  const [[yes, no]] = habitButtons(7, TODAY);
  assertEquals(parseHabitButton(yes.callback_data), { habitId: 7, date: TODAY, done: true });
  assertEquals(parseHabitButton(no.callback_data), { habitId: 7, date: TODAY, done: false });
  assertEquals(parseHabitButton("shop:done:7"), null);
});

Deno.test("apuntar un hábito guarda el día y devuelve la racha", async () => {
  const { db, queries } = fakeDb((query) =>
    query[0] === 'from("habit_checks")' && query[1].startsWith("select(")
      ? { data: [...checks({ "2026-10-21": true, [TODAY]: true }), ...checks({ [TODAY]: true }, 2)] }
      : {}
  );
  assertEquals(await recordHabit(db, { id: 1, name: "Leer" }, TODAY, true), 2);
  assertEquals(queries[0][1].startsWith('upsert({"habit_id":1,"date":"2026-10-22","done":true'), true);
});

/** Hábitos y respuestas inventados; el resto de la base de datos acepta todo y Telegram aún no ha preguntado nada. */
function habitsDb(habits: unknown[], answered: unknown[]) {
  return fakeDb((query) => {
    if (query[0] === 'from("habits")') return { data: habits };
    if (query[0] === 'from("habit_checks")') return { data: answered };
    if (query[0] === 'from("panel_users")') return { data: [{ user_id: "cuenta-de-prueba" }] };
    const isInsert = query[1]?.startsWith("insert(");
    if (query[0] === 'from("chat_messages")') return { data: isInsert ? { id: 9, telegram_message_id: null } : [] };
    return { data: [] };
  });
}

Deno.test("a mano solo pregunta por los hábitos que no se han apuntado hoy", async () => {
  const { db, queries } = habitsDb([{ id: 1, name: "Leer" }, { id: 2, name: "Correr" }], checks({ [TODAY]: true }, 1));
  await withTelegram(async (requests) => {
    assertEquals(await askHabits(db, new Date("2026-10-22T19:00:00Z")), 1);
    assertEquals(describeRequests(requests), ["POST /bottoken-de-prueba/sendMessage"]);
    const body = await requests[0].json();
    assertEquals(body.text, "¿Has hecho «Correr» hoy, jueves 22 de octubre?");
    assertEquals(body.reply_markup.inline_keyboard[0][0].callback_data, `habit:yes:2:${TODAY}`);
  });
  // También queda en el chat del panel, con los botones para contestarla allí.
  const insert = queries.find((query) => query[0] === 'from("chat_messages")' && query[1].startsWith("insert("));
  assertEquals(insert?.[1].includes(`"callback_data":"habit:yes:2:${TODAY}"`), true);
});

Deno.test("sin hábitos no pregunta nada", async () => {
  const { db } = fakeDb(() => ({ data: [] }));
  await withTelegram(async (requests) => {
    assertEquals(await askHabits(db, new Date("2026-10-22T19:00:00Z")), 0);
    assertEquals(requests.length, 0);
  });
});

Deno.test("la lista de hábitos enseña racha y semana de cada uno", () => {
  const text = formatHabitList(
    [{ id: 1, name: "Leer" }, { id: 2, name: "Correr" }],
    [...checks({ "2026-10-21": true }), ...checks({ "2026-10-21": false }, 2)],
    TODAY,
  );
  assertEquals(text.split("\n"), [
    "Tus hábitos (te pregunto los días elegidos a las 21:00 o a la hora que les pongas):",
    "• Leer: racha de 1 día · 1 de 7 días previstos esta semana",
    "• Correr: racha de 0 días · 0 de 7 días previstos esta semana",
  ]);
  assertEquals(formatHabitList([], [], TODAY), "No sigues ningún hábito. Prueba con «quiero leer cada día».");
});

Deno.test("en varios días dice qué días toca cada rutina", () => {
  const habits = [
    { id: 1, name: "Leer", scheduled_days: [1, 2, 3, 4, 5, 6, 7] },
    { id: 2, name: "Correr", scheduled_days: [1, 4] },
    { id: 3, name: "Nadar", scheduled_days: [6] },
  ];
  assertEquals(
    formatHabitsForRange(habits, "2026-10-19", "2026-10-25"),
    "Rutinas:\n• Leer: todos los días\n• Correr: lunes y jueves\n• Nadar: sábado",
  );
  assertEquals(formatHabitsForRange([habits[2]], "2026-10-19", "2026-10-21"), "");
});

// Datos inventados: «Correr» a las 18:00 con aviso previo, «Estirar» a las 18:00 sin aviso y ya apuntado, «Leer» sin hora.
const TIMED_HABITS = [
  { id: 1, name: "Correr", ask_time: "18:00:00", advance_reminder: true },
  { id: 2, name: "Estirar", ask_time: "18:00:00", advance_reminder: false },
  { id: 3, name: "Leer", ask_time: null, advance_reminder: false },
];
async function dueTexts(at: string): Promise<string[]> {
  const { db } = habitsDb(TIMED_HABITS, checks({ [TODAY]: true }, 2));
  let texts: string[] = [];
  await withTelegram(async (requests) => {
    await sendDueHabitMessages(db, new Date(at));
    texts = await Promise.all(requests.map(async (request) => (await request.json()).text));
  });
  return texts;
}

Deno.test("un hábito con hora avisa 30 minutos antes y pregunta a su hora; el ya apuntado no", async () => {
  // 22 de octubre, horario de verano: 15:30 UTC son las 17:30 en Madrid.
  assertEquals(await dueTexts("2026-10-22T15:29:50Z"), []);
  assertEquals(await dueTexts("2026-10-22T15:30:20Z"), ["⏰ En 30 minutos: «Correr»."]);
  assertEquals(await dueTexts("2026-10-22T16:00:40Z"), ["¿Has hecho «Correr» hoy, jueves 22 de octubre?"]);
  // Pasado el margen ya no se pregunta.
  assertEquals(await dueTexts("2026-10-22T16:31:00Z"), []);
});

Deno.test("a las 21:00 se pregunta por los hábitos sin hora", async () => {
  assertEquals(await dueTexts("2026-10-22T19:00:10Z"), ["¿Has hecho «Leer» hoy, jueves 22 de octubre?"]);
});

Deno.test("la respuesta a la pregunta de otro día dice de qué día era", () => {
  const habit = { id: 1, name: "Correr" };
  assertEquals(describeAnswer(habit, true, 3, TODAY, TODAY), "✅ Correr: hecho. Racha: 3 días.");
  assertEquals(describeAnswer(habit, false, 0, "2026-10-21", TODAY), "❌ Correr, miércoles 21 de octubre: no hecho.");
});

Deno.test("una pregunta se puede contestar el mismo día y el siguiente", () => {
  assertEquals(["2026-10-20", "2026-10-21", TODAY, "2026-10-23"].map((date) => isQuestionOpen(date, TODAY)), [
    false,
    true,
    true,
    false,
  ]);
});
