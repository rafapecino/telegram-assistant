import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { addDaysToDate } from "./madrid-time.ts";
import { tidyName } from "./text.ts";

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];
const UPCOMING_LISTED = 10;

/** Formato que el modelo debe devolver cuando el mensaje habla de cumpleaños (ver message-intent.ts). */
export const BIRTHDAY_INTENT_FORMAT =
  'Cumpleaños: {"intent": "birthday", "action": "save", "name": "<de quién>", "month": 3, "day": 14, "year": null}. ' +
  'action es "save", "delete" o "list" (los próximos). year es el año de ' +
  "nacimiento si lo dice; si no, null.";

export type BirthdayRequest =
  | { kind: "birthday_save"; name: string; month: number; day: number; year: number | null }
  | { kind: "birthday_delete"; name: string }
  | { kind: "birthday_list" }
  | { kind: "invalid"; message: string };

function daysInMonth(month: number, year: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Por qué no vale una fecha de nacimiento, o null si vale. Sin año se acepta el 29 de febrero (2024 es bisiesto);
 * con año, solo si ese año lo fue. El año no puede ser futuro: salían edades negativas.
 */
export function birthdayDateProblem(
  day: number,
  month: number,
  year: number | null,
  currentYear: number,
): string | null {
  if (
    !Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 ||
    day > daysInMonth(month, 2024)
  ) {
    return "La fecha del cumpleaños no existe.";
  }
  if (year === null) return null;
  if (!Number.isInteger(year) || year < 1900 || year > currentYear) {
    return `El año de nacimiento debe estar entre 1900 y ${currentYear}.`;
  }
  if (day > daysInMonth(month, year)) {
    return `El ${day} de ${MONTHS[month - 1]} de ${year} no existe: ese año no fue bisiesto.`;
  }
  return null;
}

export function parseBirthdayRequest(raw: unknown, currentYear: number): BirthdayRequest {
  const candidate = raw as { action?: unknown; name?: unknown; month?: unknown; day?: unknown; year?: unknown } | null;
  if (candidate?.action === "list") return { kind: "birthday_list" };
  const name = typeof candidate?.name === "string" ? tidyName(candidate.name).slice(0, 100) : "";
  if (!name) return { kind: "invalid", message: "No he entendido de quién es el cumpleaños." };
  if (candidate?.action === "delete") return { kind: "birthday_delete", name };
  if (candidate?.action !== "save") return { kind: "invalid", message: "No he entendido qué hacer con el cumpleaños." };
  const month = Number(candidate.month);
  const day = Number(candidate.day);
  const year = candidate.year === null || candidate.year === undefined ? null : Number(candidate.year);
  const problem = birthdayDateProblem(day, month, year, currentYear);
  if (problem) return { kind: "invalid", message: problem };
  return { kind: "birthday_save", name, month, day, year };
}

export interface Birthday {
  id: number;
  name: string;
  month: number;
  day: number;
  year: number | null;
}

/** El cumpleaños en un año concreto. Quien nació el 29 de febrero lo celebra el 28 en los años no bisiestos. */
function birthdayIn(birthday: Birthday, year: number): string {
  const day = Math.min(birthday.day, daysInMonth(birthday.month, year));
  return `${year}-${String(birthday.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Fecha (YYYY-MM-DD) del próximo cumpleaños a partir de `today`, incluido hoy. */
export function nextBirthday(birthday: Birthday, today: string): string {
  const year = Number(today.slice(0, 4));
  const thisYear = birthdayIn(birthday, year);
  return thisYear >= today ? thisYear : birthdayIn(birthday, year + 1);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Años que cumple en `date`, o null si no se sabe el año de nacimiento. */
export function ageOn(birthday: Birthday, date: string): number | null {
  return birthday.year === null ? null : Number(date.slice(0, 4)) - birthday.year;
}

/** Cumpleaños que caen exactamente en `date`. */
export function birthdaysOn(birthdays: Birthday[], date: string): Birthday[] {
  return birthdays.filter((birthday) => birthdayIn(birthday, Number(date.slice(0, 4))) === date);
}

export function describeBirthdayDate(birthday: Pick<Birthday, "day" | "month">): string {
  return `${birthday.day} de ${MONTHS[birthday.month - 1]}`;
}

/** "Mamá (60)" o "Mamá" si no se sabe el año. */
export function nameWithAge(birthday: Birthday, date: string): string {
  const age = ageOn(birthday, date);
  return age === null ? birthday.name : `${birthday.name} (${age})`;
}

/** Cumpleaños entre dos fechas (incluidas), en orden; "" si no hay ninguno. */
export function formatBirthdaysBetween(birthdays: Birthday[], dateFrom: string, dateTo: string): string {
  const lines: string[] = [];
  for (let date = dateFrom; date <= dateTo; date = addDaysToDate(date, 1)) {
    for (const birthday of birthdaysOn(birthdays, date)) {
      lines.push(`• ${describeBirthdayDate(birthday)}: ${nameWithAge(birthday, date)}`);
    }
  }
  return lines.length ? ["Cumpleaños:", ...lines].join("\n") : "";
}

export function formatUpcomingBirthdays(birthdays: Birthday[], today: string): string {
  if (birthdays.length === 0) return "No tienes cumpleaños guardados. Prueba con «el cumple de mamá es el 3 de marzo».";
  const upcoming = birthdays
    .map((birthday) => ({ birthday, date: nextBirthday(birthday, today) }))
    .sort((first, second) => first.date.localeCompare(second.date))
    .slice(0, UPCOMING_LISTED)
    .map(({ birthday, date }) => {
      const days = daysBetween(today, date);
      const when = days === 0 ? "hoy" : days === 1 ? "mañana" : `en ${days} días`;
      return `• ${nameWithAge(birthday, date)}: ${describeBirthdayDate(birthday)}, ${when}`;
    });
  return ["Próximos cumpleaños:", ...upcoming].join("\n");
}

export async function listBirthdays(db: SupabaseClient): Promise<Birthday[]> {
  const { data, error } = await db.from("birthdays").select("id, name, month, day, year");
  if (error) throw new Error(`No se pudieron leer los cumpleaños: ${error.message}`);
  return data;
}

export async function saveBirthday(
  db: SupabaseClient,
  birthday: Omit<Birthday, "id">,
): Promise<void> {
  const { error } = await db.from("birthdays").upsert(birthday, { onConflict: "name" });
  if (error) throw new Error(`No se pudo guardar el cumpleaños: ${error.message}`);
}

export async function deleteBirthday(db: SupabaseClient, birthdayId: number): Promise<void> {
  const { error } = await db.from("birthdays").delete().eq("id", birthdayId);
  if (error) throw new Error(`No se pudo borrar el cumpleaños: ${error.message}`);
}
