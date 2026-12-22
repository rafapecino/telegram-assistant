// Sugerencias que cruzan datos: cumpleaños y gastos, compras que se repiten, noticias e intereses, y peso y hábitos. Cada
// una dice en qué se basa y solo sale si hay suficientes datos observados.
import { daysBetween, listBirthdays, nextBirthday } from "./birthdays.ts";
import { type Candidate, check, type Context } from "./candidates.ts";
import { euros } from "./expenses.ts";
import { loadMovementsSince } from "./finance-insights.ts";
import { isScheduled, listHabits, loadChecks } from "./habits.ts";
import { addDaysToDate, describeDate, madridLocalToUtc } from "./madrid-time.ts";
import { isSameMerchant, type Movement } from "./merchants.ts";
import { PLANNED } from "./money-plan.ts";
import { loadNews, NEWS_TOPICS, type NewsItem } from "./news.ts";
import { listOwned } from "./owned.ts";
import { loadPreferences } from "./preferences.ts";
import { listShoppingItems } from "./shopping.ts";
import { addMonths } from "./subscriptions.ts";
import { comparable } from "./text.ts";
import { listWeights } from "./weight.ts";

const BIRTHDAY_DAYS = 14;
const YEAR_DAYS = 365;

/** Lo que se gastó en regalos los días antes del cumpleaños anterior, según el concepto de cada gasto. */
export function giftSpending(name: string, birthday: string, expenses: Movement[]): number {
  const last = addMonths(birthday, -12), from = addDaysToDate(last, -BIRTHDAY_DAYS);
  const gifts = expenses.filter((row) =>
    row.currency === "EUR" && row.booking_date >= from && row.booking_date <= last &&
    (/regalo/i.test(row.description) || isSameMerchant(name, row.description))
  );
  return Math.round(gifts.reduce((sum, row) => sum + Number(row.amount), 0) * 100) / 100;
}

export async function birthdayNotices({ db, ownerId, today }: Context): Promise<Candidate[]> {
  const near = (await listBirthdays(db)).map((row) => ({ id: row.id, name: row.name, date: nextBirthday(row, today) }))
    .filter(({ date }) => date > today && daysBetween(today, date) <= BIRTHDAY_DAYS);
  if (!near.length) return [];
  const [planned, expenses] = await Promise.all([
    listOwned(db, ownerId, PLANNED),
    loadMovementsSince(
      db,
      "expenses",
      "id,booking_date,amount,currency,description",
      addDaysToDate(today, -YEAR_DAYS - BIRTHDAY_DAYS),
    ) as unknown as Promise<Movement[]>,
  ]);
  return near.filter(({ name }) => !planned.some((row) => comparable(row.description).includes(comparable(name))))
    .map(({ id, name, date }) => {
      const spent = giftSpending(name, date, expenses), text = `Regalo para ${name}`;
      return {
        key: `birthday:${id}:${date}`,
        series: "birthday_gifts",
        topic: "birthdays" as const,
        title: `El ${describeDate(date)} es el cumpleaños de ${name}`,
        reason: spent
          ? `El año pasado gastaste ${euros.format(spent)} en regalos en las dos semanas de antes.`
          : "No encuentro lo que gastaste el año pasado, así que no calculo un importe.",
        sources: ["tus cumpleaños", "tus gastos"],
        priority: 30,
        section: "birthdays",
        action: spent
          ? {
            type: "plan_expense" as const,
            label: `Prever ${euros.format(spent)}`,
            text,
            amount: spent,
            planned_on: date,
          }
          : { type: "create_task" as const, label: "Crear tarea", text, scheduled_on: today },
        validUntil: madridLocalToUtc(`${date}T23:59`),
      };
    });
}

const MIN_PURCHASES = 3;
const HISTORY_DAYS = 180;
interface Purchase {
  item: string;
  item_key: string;
  bought_on: string;
}

/** Cada cuántos días se compra: la mediana de los intervalos vistos. null si se ha comprado menos de tres veces. */
export function usualInterval(dates: string[]): number | null {
  if (dates.length < MIN_PURCHASES) return null;
  const sorted = [...dates].sort(), gaps = sorted.slice(1).map((date, index) => daysBetween(sorted[index], date));
  gaps.sort((a, b) => a - b);
  const middle = gaps.length >> 1;
  return Math.max(1, Math.round(gaps.length % 2 ? gaps[middle] : (gaps[middle - 1] + gaps[middle]) / 2));
}

export async function restockNotices({ db, ownerId, today }: Context): Promise<Candidate[]> {
  const [history, list] = await Promise.all([
    db.from("shopping_history").select("item,item_key,bought_on").eq("owner_id", ownerId)
      .gte("bought_on", addDaysToDate(today, -HISTORY_DAYS)).order("bought_on").limit(1000)
      .then((result) => check(result, "las compras hechas") as Purchase[]),
    listShoppingItems(db),
  ]);
  const listed = new Set(list.map((item) => comparable(item.text)));
  return [...Map.groupBy(history, (row) => row.item_key)].flatMap(([key, rows]) => {
    const interval = usualInterval(rows.map((row) => row.bought_on)), last = rows.at(-1)!;
    const elapsed = daysBetween(last.bought_on, today);
    // Pasados tres intervalos sin comprarlo, ya no es una costumbre.
    if (interval === null || listed.has(key) || elapsed < interval || elapsed > interval * 3) return [];
    return [{
      key: `restock:${key}:${last.bought_on}`,
      series: `restock:${key}`.slice(0, 80),
      topic: "restock" as const,
      title: `¿Añado «${last.item}» a la compra?`,
      reason: `Lo has comprado ${rows.length} veces, cada ${interval} días más o menos. La última, el ${
        describeDate(last.bought_on)
      }.`,
      sources: ["tus compras tachadas"],
      priority: 20,
      section: "shopping_items",
      action: { type: "add_shopping" as const, label: "Añadir", items: [last.item] },
    }];
  });
}

const NEWS_FROM_HOUR = 9;
const NEWS_PER_TOPIC = 30;
const words = (text: string) => ` ${comparable(text).replace(/[^\p{L}\p{N}]+/gu, " ")} `;

/** La más reciente de hoy cuyo titular nombra un interés, palabra por palabra. El titular solo se enseña. */
export function findInteresting(items: NewsItem[], interests: string[], since: string) {
  const recent = items.filter((item) => item.publishedAt !== null && item.publishedAt >= since)
    .sort((a, b) => b.publishedAt!.localeCompare(a.publishedAt!));
  for (const item of recent) {
    const interest = interests.find((name) => words(item.title).includes(words(name)));
    if (interest) return { item, interest };
  }
  return null;
}

/** Una al día. La elegida se guarda: no se cambia por otra ni se vuelven a leer los medios. */
export async function newsNotices({ db, ownerId, now, today }: Context): Promise<Candidate[]> {
  const common = {
    series: "news_interests",
    topic: "news" as const,
    sources: ["titulares de prensa", "tus intereses"],
    priority: 10,
    section: "news",
    validUntil: madridLocalToUtc(`${addDaysToDate(today, 1)}T00:00`),
  };
  const key = `news:${today}`;
  const [saved] = check(
    await db.from("suggestions").select("title,reason").eq("owner_id", ownerId).eq("key", key),
    "la noticia de hoy",
  ) as { title: string; reason: string }[];
  if (saved) return [{ ...common, key, ...saved }];
  const { interests } = await loadPreferences(db, ownerId);
  // Los medios se miran una vez por hora: el motor pasa cada diez minutos.
  if (!interests.length || now.getUTCMinutes() >= 10 || now < madridLocalToUtc(`${today}T0${NEWS_FROM_HOUR}:00`)) {
    return [];
  }
  const lists = await Promise.allSettled(Object.keys(NEWS_TOPICS).map((topic) => loadNews(topic, NEWS_PER_TOPIC, now)));
  const items = lists.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  const found = findInteresting(items, interests, new Date(now.getTime() - 86_400_000).toISOString());
  if (!found) return [];
  const { item, interest } = found;
  const link = ` ${item.url}`, title = `${item.title} (${item.source})`.slice(0, Math.max(0, 300 - link.length));
  return [{ ...common, key, title: title + link, reason: `El titular nombra «${interest}», uno de tus intereses.` }];
}

const MIN_WEIGHT_DAYS = 14;
const kilos = (value: number) => `${value.toLocaleString("es-ES", { maximumFractionDigits: 1 })} kg`;

const LAST_WEIGHT_DAY = 28;

/** Una vez al mes, lo que pasó el mes anterior con el peso y los hábitos. Describe; no dice que una cosa cause la otra. */
export async function weightNotices({ db, today }: Context): Promise<Candidate[]> {
  // A fin de mes ya es viejo, y el historial de hábitos (60 días) dejaría de cubrir el mes anterior entero.
  if (Number(today.slice(8)) > LAST_WEIGHT_DAY) return [];
  const thisMonth = `${today.slice(0, 7)}-01`, from = addMonths(thisMonth, -1), to = addDaysToDate(thisMonth, -1);
  const weights = (await listWeights(db)).filter((row) => row.date >= from && row.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date));
  const first = weights[0], last = weights.at(-1);
  if (!first || !last || daysBetween(first.date, last.date) < MIN_WEIGHT_DAYS) return [];
  const [habits, checks] = await Promise.all([listHabits(db), loadChecks(db, today)]);
  const done = habits.flatMap((habit) => {
    const own = checks.filter((row) =>
      row.habit_id === habit.id && row.date >= from && row.date <= to && isScheduled(habit, row.date)
    );
    return own.length ? [`${habit.name}, ${own.filter((row) => row.done).length} de ${own.length} días apuntados`] : [];
  });
  if (!done.length) return [];
  return [{
    key: `weight:${from.slice(0, 7)}`,
    series: "weight_habits",
    topic: "weight",
    title: `El mes pasado pasaste de ${kilos(Number(first.kg))} a ${kilos(Number(last.kg))}. Hábitos: ${
      done.join("; ")
    }.`,
    reason: `Con ${weights.length} pesos entre el ${describeDate(first.date)} y el ${
      describeDate(last.date)
    }. Son dos datos juntos: no digo que uno cause el otro.`,
    sources: ["tu peso", "tus hábitos"],
    priority: 10,
    section: "weight",
  }];
}
