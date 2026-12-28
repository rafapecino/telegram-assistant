// Preferencias del asistente: qué puede sugerir, cuándo callar y en qué modo está. Sin fila guardada valen las de
// DEFAULTS, que no activan ninguna sugerencia.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import type { EmailType } from "./email-extraction.ts";
import { UserFacingError } from "./errors.ts";
import { isCalendarDate } from "./expense-queries.ts";
import { addDaysToDate, madridClock, madridLocalToUtc } from "./madrid-time.ts";

/** Temas de sugerencias opcionales: cada uno se activa por separado. */
export const TOPICS = {
  tasks: "Tareas que se han quedado atrás",
  departures: "Hora de salir a tus citas",
  habit_gaps: "Huecos libres para tus hábitos",
  conflicts: "Citas que se pisan en tu agenda",
  goals: "Objetivos cerca de su plazo o de su límite",
  restock: "Compras que sueles reponer",
  birthdays: "Cumpleaños y lo que sueles gastar",
  orders: "Pedidos y plazos de devolución",
  news: "Noticias de tus intereses",
  weight: "Evolución del peso y tus hábitos",
  patterns: "Costumbres que he aprendido",
} as const;
export type Topic = keyof typeof TOPICS;

export const MODES = {
  normal: "Normal",
  work: "Trabajo",
  weekend: "Fin de semana",
  vacation: "Vacaciones",
} as const;
export type Mode = keyof typeof MODES;

// Qué sugerencias opcionales caben en cada modo y cuántas al día. Lo pedido expresamente (citas, reglas, vencimientos
// y recordatorios) no pasa por aquí: ningún modo lo calla.
const MODE_LIMITS: Record<Mode, { topics: readonly Topic[]; maxDaily: number }> = {
  normal: { topics: Object.keys(TOPICS) as Topic[], maxDaily: Infinity },
  work: { topics: ["tasks", "departures", "conflicts", "orders", "goals"], maxDaily: Infinity },
  weekend: {
    topics: ["departures", "habit_gaps", "conflicts", "restock", "birthdays", "news", "weight", "patterns"],
    maxDaily: 1,
  },
  vacation: { topics: ["departures", "orders"], maxDaily: 1 },
};

export interface Preferences {
  channel: "telegram" | "panel";
  quiet_from: string;
  quiet_to: string;
  max_daily_suggestions: number;
  topics: Topic[];
  muted_series: string[];
  is_paused: boolean;
  mode: Mode;
  mode_until: string | null;
  weekly_review: boolean;
  has_humor: boolean;
  /** Minutos de sobra al calcular a qué hora salir. */
  departure_margin_minutes: number;
  /** Palabras que hacen interesante un titular. */
  interests: string[];
  /** Qué se busca en el correo. Vacío: no se mira. */
  email_types: EmailType[];
}

export const DEFAULTS: Preferences = {
  channel: "telegram",
  quiet_from: "22:00",
  quiet_to: "08:00",
  max_daily_suggestions: 2,
  topics: [],
  muted_series: [],
  is_paused: false,
  mode: "normal",
  mode_until: null,
  weekly_review: true,
  has_humor: true,
  departure_margin_minutes: 10,
  interests: [],
  email_types: [],
};
const COLUMNS = Object.keys(DEFAULTS).join(",");

export async function loadPreferences(db: SupabaseClient, ownerId: string): Promise<Preferences> {
  const { data, error } = await db.from("assistant_preferences").select(COLUMNS).eq("owner_id", ownerId).maybeSingle();
  if (error) throw new Error(`No se pudieron leer las preferencias: ${error.message}`);
  const saved = (data ?? {}) as unknown as Partial<Preferences>;
  const preferences = { ...DEFAULTS, ...saved };
  return {
    ...preferences,
    quiet_from: preferences.quiet_from.slice(0, 5),
    quiet_to: preferences.quiet_to.slice(0, 5),
  };
}

const isTime = (value: unknown) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const isBoolean = (value: unknown) => typeof value === "boolean";

const VALIDATORS: Record<string, (value: unknown) => boolean> = {
  channel: (value) => value === "telegram" || value === "panel",
  quiet_from: isTime,
  quiet_to: isTime,
  max_daily_suggestions: (value) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 10,
  topics: (value) => Array.isArray(value) && value.every((topic) => Object.hasOwn(TOPICS, topic)),
  is_paused: isBoolean,
  mode: (value) => typeof value === "string" && Object.hasOwn(MODES, value),
  mode_until: (value) => value === null || isCalendarDate(value),
  weekly_review: isBoolean,
  has_humor: isBoolean,
  departure_margin_minutes: (value) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 120,
  interests: (value) =>
    Array.isArray(value) && value.length <= 10 &&
    value.every((name) => typeof name === "string" && name.trim().length >= 2 && name.length <= 40),
};

/** Solo cambia lo que llega. Lo que no se conoce se rechaza, para no guardar a ciegas lo que mande el navegador. */
export function parsePreferences(input: Record<string, unknown>, today: string): Partial<Preferences> {
  const changes: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(input)) {
    if (!Object.hasOwn(VALIDATORS, name) || !VALIDATORS[name](value)) {
      throw new UserFacingError("Hay un ajuste no válido. Revísalo y vuelve a guardar.");
    }
    changes[name] = Array.isArray(value) ? [...new Set(value)] : value;
  }
  if (!Object.keys(changes).length) throw new UserFacingError("No hay nada que cambiar.");
  if (typeof changes.mode_until === "string" && changes.mode_until < today) {
    throw new UserFacingError("El modo no puede terminar en un día ya pasado.");
  }
  // Cambiar de modo sin decir hasta cuándo no hereda la fecha del anterior.
  if ("mode" in changes && !("mode_until" in changes)) changes.mode_until = null;
  return changes as Partial<Preferences>;
}

export async function savePreferences(
  db: SupabaseClient,
  ownerId: string,
  changes: Partial<Preferences>,
): Promise<Preferences> {
  const { error } = await db.from("assistant_preferences")
    .upsert({ owner_id: ownerId, ...changes, updated_at: new Date().toISOString() }, { onConflict: "owner_id" });
  if (error) throw new Error(`No se pudieron guardar las preferencias: ${error.message}`);
  return await loadPreferences(db, ownerId);
}

/** Pasado su último día, el modo vuelve solo a normal, sin que nadie tenga que cambiarlo. */
export function activeMode(preferences: Preferences, today: string): Mode {
  return preferences.mode_until !== null && preferences.mode_until < today ? "normal" : preferences.mode;
}

export function isTopicAllowed(preferences: Preferences, topic: string, today: string): boolean {
  return !preferences.is_paused && preferences.topics.includes(topic as Topic) &&
    MODE_LIMITS[activeMode(preferences, today)].topics.includes(topic as Topic);
}

export function dailyLimit(preferences: Preferences, today: string): number {
  return Math.min(preferences.max_daily_suggestions, MODE_LIMITS[activeMode(preferences, today)].maxDaily);
}

/** De 22:00 a 8:00 el horario cruza la medianoche; de 13:00 a 15:00, no. Si las dos horas coinciden, no hay silencio. */
export function isQuietTime(preferences: Preferences, now: Date): boolean {
  const time = madridClock(now).localDateTime.slice(11), { quiet_from: from, quiet_to: to } = preferences;
  return from <= to ? time >= from && time < to : time >= from || time < to;
}

/** El primer momento, a partir de `instant`, en el que se puede avisar. */
export function nextAudibleTime(preferences: Preferences, instant: Date): Date {
  if (!isQuietTime(preferences, instant)) return instant;
  const { localDate, localDateTime } = madridClock(instant);
  const isNextDay = localDateTime.slice(11) >= preferences.quiet_to;
  return madridLocalToUtc(`${isNextDay ? addDaysToDate(localDate, 1) : localDate}T${preferences.quiet_to}`);
}
