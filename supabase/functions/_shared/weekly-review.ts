// Repaso semanal: un solo cálculo para el panel, el chat y Telegram. La semana va de lunes a domingo y, si aún no ha
// terminado, se compara con los mismos días de la anterior.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { type Birthday, listBirthdays } from "./birthdays.ts";
import { CalendarNotConnectedError } from "./calendar.ts";
import { check } from "./candidates.ts";
import { deliverOnce, type DeliveryResult } from "./deliveries.ts";
import { euros } from "./expenses.ts";
import { type Habit, habitSlot, isScheduled, listHabits, loadChecks } from "./habits.ts";
import { loadOpenTasks } from "./home.ts";
import { addDaysToDate, describeDate, isoWeekdayOf, madridClock, madridLocalToUtc } from "./madrid-time.ts";
import { listAllEvents } from "./outlook.ts";
import { loadOwnerId } from "./owner.ts";
import { loadPreferences } from "./preferences.ts";
import { sendTelegramMessage } from "./telegram.ts";

export const WEEKLY_REVIEW_HOUR = 19;
const MAX_ACTIONS = 3;
const MAX_LISTED = 5;
const DAYS_AHEAD = 7;
const LOW_HABIT_RATIO = 0.5;
const MAX_TELEGRAM_LENGTH = 4000;

export interface ReviewPeriod {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  isComplete: boolean;
}

export function reviewPeriod(today: string): ReviewPeriod {
  const from = addDaysToDate(today, 1 - isoWeekdayOf(today));
  return {
    from,
    to: today,
    previousFrom: addDaysToDate(from, -7),
    previousTo: addDaysToDate(today, -7),
    isComplete: isoWeekdayOf(today) === 7,
  };
}

interface Expenses {
  total: number;
  previous: number;
  /** null si la semana anterior no tuvo gastos: no hay con qué comparar. */
  percent: number | null;
  categories: { name: string; amount: number }[];
}
interface HabitProgress {
  name: string;
  done: number;
  scheduled: number;
}
interface Debt {
  person: string;
  amount: number;
  direction: "receivable" | "payable";
}
interface Commitment {
  /** Para ordenar y para enseñarlo: instante o fecha sin hora. */
  at: string;
  isAllDay: boolean;
  text: string;
}
export interface ReviewAction {
  text: string;
  section: string;
  /** Clave del asunto en el Inicio, si se puede resolver desde el propio repaso. */
  taskId?: number;
}
export interface WeeklyReview {
  period: ReviewPeriod;
  /** null: no se pudo consultar. Vacío: no hay nada. */
  expenses: Expenses | null;
  habits: HabitProgress[] | null;
  overdueTasks: { id: number; text: string; scheduled_on: string }[] | null;
  debts: Debt[] | null;
  commitments: Commitment[] | null;
  isCalendarConnected: boolean;
  priceDrops: { query: string; oldPrice: number; newPrice: number }[] | null;
  actions: ReviewAction[];
}

const roundCents = (amount: number) => Math.round(amount * 100) / 100;

export function compareExpenses(
  rows: { booking_date: string; amount: number | string; category: string }[],
  period: ReviewPeriod,
): Expenses {
  const within = (from: string, to: string) => rows.filter((row) => row.booking_date >= from && row.booking_date <= to);
  const sum = (items: typeof rows) => roundCents(items.reduce((total, row) => total + Number(row.amount), 0));
  const current = within(period.from, period.to), categories = new Map<string, number>();
  for (const row of current) categories.set(row.category, (categories.get(row.category) ?? 0) + Number(row.amount));
  const total = sum(current), previous = sum(within(period.previousFrom, period.previousTo));
  return {
    total,
    previous,
    percent: previous > 0 ? Math.round((total - previous) / previous * 100) : null,
    categories: [...categories].map(([name, amount]) => ({ name, amount: roundCents(amount) }))
      .sort((a, b) => b.amount - a.amount).slice(0, MAX_LISTED),
  };
}

/** Días cumplidos sobre los que tocaban. Hoy no cuenta en contra hasta que pasa la hora del hábito. */
export function habitProgress(
  habits: Habit[],
  checks: { habit_id: number; date: string; done: boolean }[],
  period: ReviewPeriod,
  now: Date,
): HabitProgress[] {
  return habits.map((habit) => {
    const own = new Map(checks.filter((item) => item.habit_id === habit.id).map((item) => [item.date, item.done]));
    let done = 0, scheduled = 0;
    for (let date = period.from; date <= period.to; date = addDaysToDate(date, 1)) {
      const isStillOpen = !own.has(date) && now < madridLocalToUtc(`${date}T${habitSlot(habit)}`);
      if (!isScheduled(habit, date) || isStillOpen) continue;
      scheduled++;
      if (own.get(date)) done++;
    }
    return { name: habit.name, done, scheduled };
  }).filter((progress) => progress.scheduled > 0);
}

async function loadCommitments(
  db: SupabaseClient,
  today: string,
): Promise<{ list: Commitment[]; isConnected: boolean }> {
  const from = addDaysToDate(today, 1), to = addDaysToDate(today, DAYS_AHEAD);
  const [reminders, birthdays, calendar] = await Promise.all([
    db.from("reminders").select("text,remind_at").is("sent_at", null)
      .gte("remind_at", madridLocalToUtc(`${from}T00:00`).toISOString())
      .lt("remind_at", madridLocalToUtc(`${addDaysToDate(to, 1)}T00:00`).toISOString()).order("remind_at").limit(20)
      .then((result) => check(result, "los recordatorios")),
    listBirthdays(db),
    listAllEvents(db, from, to).then((events) => ({ events, isConnected: true })).catch((error) => {
      if (error instanceof CalendarNotConnectedError) return { events: [], isConnected: false };
      throw error;
    }),
  ]);
  const list = [
    ...reminders.map((reminder) => ({ at: reminder.remind_at, isAllDay: false, text: reminder.text })),
    ...birthdaysBetween(birthdays, from, to),
    ...calendar.events.map((event) => ({
      at: event.start?.toISOString() ?? event.date!,
      isAllDay: !event.start,
      text: event.title,
    })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { list, isConnected: calendar.isConnected };
}

function birthdaysBetween(birthdays: Birthday[], from: string, to: string): Commitment[] {
  const list: Commitment[] = [];
  for (let date = from; date <= to; date = addDaysToDate(date, 1)) {
    for (const { name, month, day } of birthdays) {
      if (Number(date.slice(5, 7)) !== month || Number(date.slice(8, 10)) !== day) continue;
      list.push({ at: date, isAllDay: true, text: `Cumpleaños de ${name}` });
    }
  }
  return list;
}

/** Como mucho tres cosas que se pueden hacer ya, de más a menos concretas. Sin datos no se propone nada. */
export function reviewActions(review: Omit<WeeklyReview, "actions">): ReviewAction[] {
  const actions: ReviewAction[] = [];
  const [oldest] = review.overdueTasks ?? [];
  if (oldest) {
    const text = `Cierra «${oldest.text}», pendiente desde el ${describeDate(oldest.scheduled_on)}`;
    actions.push({ text, section: "reminders", taskId: oldest.id });
  }
  const owed = (review.debts ?? []).filter((debt) => debt.direction === "payable").sort((a, b) => b.amount - a.amount);
  if (owed[0]) {
    actions.push({ text: `Paga ${euros.format(owed[0].amount)} a ${owed[0].person}`, section: "finances" });
  }
  const weakest = (review.habits ?? []).filter((habit) => habit.scheduled >= 2)
    .filter((habit) => habit.done / habit.scheduled < LOW_HABIT_RATIO)
    .sort((a, b) => a.done / a.scheduled - b.done / b.scheduled)[0];
  if (weakest) {
    actions.push({
      text: `Revisa «${weakest.name}»: ${weakest.done} de ${weakest.scheduled} días. ¿Le cambias la hora o los días?`,
      section: "habits",
    });
  }
  return actions.slice(0, MAX_ACTIONS);
}

export async function buildWeeklyReview(db: SupabaseClient, now: Date): Promise<WeeklyReview> {
  const today = madridClock(now).localDate, period = reviewPeriod(today);
  const results = await Promise.allSettled([
    db.from("expenses").select("booking_date,amount,category").is("duplicate_of", null).gte(
      "booking_date",
      period.previousFrom,
    )
      .lte("booking_date", today).limit(1000).then((result) => compareExpenses(check(result, "los gastos"), period)),
    Promise.all([listHabits(db), loadChecks(db, today)])
      .then(([habits, checks]) => habitProgress(habits, checks, period, now)),
    loadOpenTasks(db, addDaysToDate(today, -1)),
    db.from("debts").select("person,amount,direction").eq("status", "open").limit(100)
      .then((result) => check(result, "las deudas").map((debt) => ({ ...debt, amount: Number(debt.amount) }) as Debt)),
    loadCommitments(db, today),
    db.from("price_drops").select("query,old_price,new_price")
      .gte("observed_at", madridLocalToUtc(`${period.from}T00:00`).toISOString())
      .order("observed_at", { ascending: false }).limit(MAX_LISTED)
      .then((result) =>
        check(result, "las bajadas de precio").map((drop) => ({
          query: drop.query as string,
          oldPrice: Number(drop.old_price),
          newPrice: Number(drop.new_price),
        }))
      ),
  ]);
  for (const result of results) if (result.status === "rejected") console.error("Repaso semanal:", result.reason);
  const [expenses, habits, overdueTasks, debts, commitments, priceDrops] = results;
  const facts = {
    period,
    expenses: valueOf(expenses),
    habits: valueOf(habits),
    overdueTasks: valueOf(overdueTasks),
    debts: valueOf(debts),
    commitments: valueOf(commitments)?.list ?? null,
    isCalendarConnected: valueOf(commitments)?.isConnected ?? true,
    priceDrops: valueOf(priceDrops),
  };
  return { ...facts, actions: reviewActions(facts) };
}

function valueOf<T>(result: PromiseSettledResult<T>): T | null {
  return result.status === "fulfilled" ? result.value : null;
}

// --- Texto para Telegram ---

const shortTime = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "numeric", minute: "2-digit" });

/** Con el año si la semana cruza de uno a otro. */
export function describePeriod({ from, to, isComplete }: ReviewPeriod): string {
  const needsYear = from.slice(0, 4) !== to.slice(0, 4);
  const day = (date: string) => describeDate(date) + (needsYear ? ` de ${date.slice(0, 4)}` : "");
  const range = from === to ? day(from) : `Del ${day(from)} al ${day(to)}`;
  return isComplete ? range : `${range} (semana sin terminar)`;
}

export function describeComparison(expenses: Expenses, period: ReviewPeriod): string {
  const reference = period.isComplete ? "la semana anterior" : "los mismos días de la semana anterior";
  if (expenses.percent === null) return `sin gastos en ${reference} para comparar`;
  if (expenses.percent === 0) return `igual que ${reference}`;
  const direction = expenses.percent > 0 ? "más" : "menos";
  return `${Math.abs(expenses.percent)} % ${direction} que ${reference} (${euros.format(expenses.previous)})`;
}

/** Un bloque sin nada que contar no se muestra: "ninguna" no aporta. Si falló la consulta sí se avisa. */
function block(title: string, lines: string[] | null): string {
  if (lines === null) return `${title}: no se ha podido consultar.`;
  return lines.length ? [`${title}:`, ...lines.map((line) => `• ${line}`)].join("\n") : "";
}

function describeCommitment({ at, isAllDay, text }: Commitment): string {
  if (isAllDay) return `${describeDate(at.slice(0, 10))}: ${text}`;
  const instant = new Date(at);
  return `${describeDate(madridClock(instant).localDate)}, ${shortTime.format(instant)}: ${text}`;
}

export function formatWeeklyReview(review: WeeklyReview): string {
  const { expenses, period } = review;
  const spending = expenses
    ? expenses.total === 0 && expenses.previous === 0 ? "" : [
      `💶 Gastos: ${euros.format(expenses.total)}, ${describeComparison(expenses, period)}.`,
      ...expenses.categories.map((category) => `• ${category.name}: ${euros.format(category.amount)}`),
    ].join("\n")
    : "💶 Gastos: no se han podido consultar.";
  const first = <T>(list: T[] | null, describe: (item: T) => string) =>
    list &&
    [
      ...list.slice(0, MAX_LISTED).map(describe),
      ...(list.length > MAX_LISTED ? [`y ${list.length - MAX_LISTED} más`] : []),
    ];
  return [
    `📋 Tu semana\n${describePeriod(period)}`,
    review.actions.length ? ["👉 Para hacer:", ...review.actions.map((action) => `• ${action.text}`)].join("\n") : "",
    spending,
    block(
      "🔥 Hábitos",
      first(review.habits, (habit) => `${habit.name}: ${habit.done} de ${habit.scheduled} días`),
    ),
    block(
      "📌 Tareas vencidas",
      first(review.overdueTasks, (task) => `${task.text} (${describeDate(task.scheduled_on)})`),
    ),
    block(
      "🤝 Deudas pendientes",
      first(
        review.debts,
        (debt) =>
          `${debt.person}: ${debt.direction === "receivable" ? "te debe" : "le debes"} ${euros.format(debt.amount)}`,
      ),
    ),
    [
      block("🗓️ Próximos 7 días", first(review.commitments, describeCommitment)),
      review.isCalendarConnected ? "" : "El calendario está sin conectar.",
    ].filter(Boolean).join("\n"),
    review.priceDrops?.length
      ? block(
        "🏷️ Bajadas de precio",
        first(review.priceDrops, (drop) =>
          `${drop.query}: ${euros.format(drop.oldPrice)} → ${euros.format(drop.newPrice)}`),
      )
      : "",
  ].filter(Boolean).join("\n\n").slice(0, MAX_TELEGRAM_LENGTH);
}

/** Una vez por semana aunque la tarea se repita. null: el usuario lo ha quitado. */
export async function sendWeeklyReview(db: SupabaseClient, now: Date): Promise<DeliveryResult | null> {
  const ownerId = await loadOwnerId(db);
  if (!(await loadPreferences(db, ownerId)).weekly_review) return null;
  const key = `weekly:${reviewPeriod(madridClock(now).localDate).from}`;
  return await deliverOnce(
    db,
    { ownerId, key, kind: "weekly_review" },
    now,
    async () => await sendTelegramMessage(formatWeeklyReview(await buildWeeklyReview(db, now))),
  );
}
