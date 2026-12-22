import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { loadStoredAlerts, morningAlertLines } from "./aemet.ts";
import { type Birthday, birthdaysOn, listBirthdays, nameWithAge } from "./birthdays.ts";
import { type CalendarEvent, CalendarNotConnectedError } from "./calendar.ts";
import { describeError } from "./errors.ts";
import { addDaysToDate, madridClock, madridLocalToUtc } from "./madrid-time.ts";
import { buildContext } from "./home.ts";
import { departureLines } from "./day-plan.ts";
import { inventFunnyLine, MORNING_LINE_WORDS } from "./memory.ts";
import { listAllEvents } from "./outlook.ts";
import { loadOwnerId } from "./owner.ts";
import { loadPreferences } from "./preferences.ts";
import { ruleSummaryLines } from "./rule-evaluation.ts";
import { sendTelegramMessage } from "./telegram.ts";
import { describeWeather, fetchTodayWeather, mainPlace } from "./weather.ts";

export const MORNING_SUMMARY_HOUR = 8;

/** «a las 9:30», y «a la 1:15» para la una. */
export function atTime(instant: Date): string {
  const time = madridClock(instant).localDateTime.slice(11).replace(/^0/, "");
  return `${time.startsWith("1:") ? "a la" : "a las"} ${time}`;
}

/** Une con punto y coma porque cada elemento ya lleva una coma: «a las 9:30, Daily; a las 12:30, Comida, y …». */
export function joinItems(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join("; ")}, y ${items[items.length - 1]}`;
}

export function reminderLines(reminders: { text: string; remind_at: string }[]): string[] {
  if (reminders.length === 0) return [];
  return [`⏰ Te recordaré: ${joinItems(reminders.map((r) => `${atTime(new Date(r.remind_at))}, ${r.text}`))}.`];
}

export function eventLines(events: CalendarEvent[]): string[] {
  const items = events.filter((event) => !event.isSpecialDay)
    .map((event) => `${event.start ? atTime(event.start) : "todo el día"}, ${event.title}`);
  return [
    ...events.filter((event) => event.isSpecialDay).map((event) => `🎉 Hoy: ${event.title}.`),
    ...(items.length ? [`📅 Hoy tienes: ${joinItems(items)}.`] : []),
  ];
}

export function birthdayLines(birthdays: Birthday[], today: string): string[] {
  const tomorrow = addDaysToDate(today, 1);
  return [
    ...birthdaysOn(birthdays, today).map((birthday) => `🎂 Hoy es el cumpleaños de ${nameWithAge(birthday, today)}.`),
    ...birthdaysOn(birthdays, tomorrow).map((birthday) =>
      `🎁 Mañana es el cumpleaños de ${nameWithAge(birthday, tomorrow)}.`
    ),
  ];
}

/** Une las partes que tienen algo que decir, separadas por una línea en blanco. */
export function composeSummary(sections: string[][]): string {
  return sections.filter((lines) => lines.length > 0).map((lines) => lines.join("\n")).join("\n\n");
}

/** Si una parte falla, el resumen lo dice en su lugar y se envía igual con el resto. */
async function section(label: string, load: () => Promise<string[]>): Promise<string[]> {
  try {
    return await load();
  } catch (error) {
    console.error(`Resumen de la mañana: no se pudo consultar ${label}`, error);
    return [`(No he podido consultar ${label}: ${describeError(error)})`];
  }
}

async function todayReminders(db: SupabaseClient, today: string) {
  const { data, error } = await db.from("reminders").select("text, remind_at")
    .is("sent_at", null)
    .gte("remind_at", madridLocalToUtc(`${today}T00:00`).toISOString())
    .lt("remind_at", madridLocalToUtc(`${addDaysToDate(today, 1)}T00:00`).toISOString())
    .order("remind_at");
  if (error) throw new Error(error.message);
  return data;
}

/** Sin ningún calendario conectado no hay nada que decir: no es un fallo. */
async function todayEvents(db: SupabaseClient, today: string): Promise<CalendarEvent[]> {
  try {
    return await listAllEvents(db, today, today);
  } catch (error) {
    if (error instanceof CalendarNotConnectedError) return [];
    throw error;
  }
}

/** La frase con gracia es un extra: si Groq falla, el resumen empieza como siempre y no dice nada del fallo. */
async function openingLine(db: SupabaseClient, now: Date): Promise<string> {
  try {
    if (!(await loadPreferences(db, await loadOwnerId(db))).has_humor) return "Resumen de hoy";
    return await inventFunnyLine(db, now, MORNING_LINE_WORDS);
  } catch (error) {
    console.error("Resumen de la mañana: no se pudo inventar la frase", error);
    return "Resumen de hoy";
  }
}

// Primero lo que toca hacer hoy y después el tiempo, una línea por tema: se lee de un vistazo en la notificación.
export async function buildMorningSummary(db: SupabaseClient, now: Date): Promise<string> {
  const today = madridClock(now).localDate;
  return composeSummary([
    [await openingLine(db, now)],
    [
      ...await section("los cumpleaños", async () => birthdayLines(await listBirthdays(db), today)),
      ...await section("el calendario", async () => eventLines(await todayEvents(db, today))),
      ...await section(
        "a qué hora salir",
        async () => await departureLines(buildContext(db, await loadOwnerId(db), now)),
      ),
      ...await section("los recordatorios", async () => reminderLines(await todayReminders(db, today))),
      ...await section("el tiempo", async () => [describeWeather(await fetchTodayWeather(await mainPlace()))]),
    ],
    await section("los avisos de AEMET", async () => morningAlertLines(await loadStoredAlerts(db, now), now)),
    await section(
      "tus automatizaciones",
      async () => await ruleSummaryLines(buildContext(db, await loadOwnerId(db), now)),
    ),
    ["¡Ponte en marcha!"],
  ]);
}

export async function sendMorningSummary(db: SupabaseClient, now: Date): Promise<void> {
  await sendTelegramMessage(await buildMorningSummary(db, now));
}
