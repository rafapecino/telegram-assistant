import { LIFE_INTENT_FORMAT } from "./life.ts";
import { BALANCE_QUERY_INTENT_FORMAT, type BalanceRequest, parseBalanceQuery } from "./balance.ts";
import { BIRTHDAY_INTENT_FORMAT, type BirthdayRequest, parseBirthdayRequest } from "./birthdays.ts";
import { BUDGET_INTENT_FORMAT, type BudgetRequest, parseBudgetRequest } from "./budgets.ts";
import { CALENDAR_INTENT_FORMAT, type CalendarRequest, parseCalendarRequest } from "./calendar.ts";
import { CONNECTION_INTENT_FORMAT, type ConnectionRequest, parseConnectionRequest } from "./connections.ts";
import { BUS_INTENT_FORMAT, type BusRequest, parseBusRequest } from "./emt.ts";
import { type ExpenseQueryRequest, EXPENSES_QUERY_INTENT_FORMAT, parseExpenseQuery } from "./expense-queries.ts";
import { GMAIL_INTENT_FORMAT, type GmailRequest, parseGmailRequest } from "./gmail.ts";
import { askGroqForJson } from "./groq.ts";
import { HABIT_INTENT_FORMAT, type HabitRequest, parseHabitRequest } from "./habits.ts";
import { type MadridClock, madridClock } from "./madrid-time.ts";
import { EXPENSE_CATEGORIES } from "./expenses.ts";
import { ENTRY_INTENT_FORMAT } from "./manual-entries.ts";
import { MANUAL_EXPENSE_INTENT_FORMAT, type ManualExpenseRequest, parseManualExpense } from "./manual-expenses.ts";
import { MARKETS_INTENT_FORMAT, type MarketsRequest, parseMarketsRequest } from "./markets.ts";
import { MODE_INTENT_FORMAT, type ModeRequest, parseModeRequest } from "./modes.ts";
import { MONEY_INTENT_FORMAT, type MoneyRequest, parseMoneyRequest } from "./money-plan.ts";
import { parsePricesRequest, PRICES_INTENT_FORMAT, type PricesRequest } from "./prices.ts";
import { NOTE_INTENT_FORMAT, type NoteRequest, parseNoteRequest } from "./notes.ts";
import { COMMITMENT_INTENT_FORMAT } from "./commitments.ts";
import { PATTERN_INTENT_FORMAT, type PatternRequest } from "./pattern-changes.ts";
import { EXPIRY_INTENT_FORMAT, type ExpiryRequest } from "./expiries.ts";
import { VEHICLE_INTENT_FORMAT, type VehicleRequest } from "./vehicle.ts";
import { ORDER_INTENT_FORMAT, type OrderRequest } from "./orders.ts";
import { DAY_PLAN_INTENT_FORMAT, type DayPlanRequest, parseDayPlanRequest } from "./day-plan.ts";
import { parseRuleRequest, RULE_INTENT_FORMAT, type RuleRequest } from "./rules.ts";
import { parseReminderRequest, REMINDER_INTENT_FORMAT, type ReminderRequest } from "./reminders.ts";
import { parseShoppingRequest, SHOPPING_INTENT_FORMAT, type ShoppingRequest } from "./shopping.ts";
import { parseWeatherRequest, WEATHER_INTENT_FORMAT, type WeatherRequest } from "./weather.ts";
import { parseWeightRequest, WEIGHT_INTENT_FORMAT, type WeightRequest } from "./weight.ts";
import { parseWordRequest, WORD_INTENT_FORMAT, type WordRequest } from "./word-of-the-day.ts";

// Para añadir una funcionalidad: su formato va en buildIntentPrompt y su validación en parseMessageIntent.
export type MessageIntent =
  | { kind: "life"; input: Record<string, unknown> }
  | ReminderRequest
  | ExpenseQueryRequest
  | BudgetRequest
  | BalanceRequest
  | ShoppingRequest
  | NoteRequest
  | BirthdayRequest
  | HabitRequest
  | CalendarRequest
  | WeightRequest
  | ManualExpenseRequest
  | GmailRequest
  | BusRequest
  | ConnectionRequest
  | MarketsRequest
  | PricesRequest
  | WeatherRequest
  | ModeRequest
  | MoneyRequest
  | RuleRequest
  | DayPlanRequest
  | OrderRequest
  | PatternRequest
  | ExpiryRequest
  | VehicleRequest
  | WordRequest
  | { kind: "commitment"; raw: Record<string, unknown> }
  // Se guardan como operaciones que se pueden deshacer (ver operations.ts), así que se conservan sin interpretar.
  | { kind: "entry"; raw: Record<string, unknown> }
  | { kind: "multiple"; operations: Record<string, unknown>[] }
  | { kind: "unknown" };

const MULTIPLE_INTENT_FORMAT =
  'Si el mensaje pide VARIAS cosas distintas: {"intent": "multiple", "operations": [...]}, con un objeto de los formatos ' +
  'anteriores por cada cosa, en el orden en que las dice, y dentro de cada uno "said": "<sus palabras>". Varias cosas ' +
  "para la compra van juntas en un solo objeto. Si falta un dato imprescindible de una, déjalo en null.";

/**
 * Lo fijo va primero y lo que cambia (la hora), al final: Groq reutiliza el principio idéntico de las peticiones
 * anteriores (prompt caching) y esos tokens no cuentan para el límite por minuto. Con la hora delante nunca coincidía.
 */
export function buildIntentPrompt(clock: MadridClock): string {
  return [
    "Interpretas los mensajes en español que recibe un bot personal.",
    // Se dice una sola vez aquí en vez de repetir la lista en cada formato que habla de categorías.
    `Categorías de gasto: ${EXPENSE_CATEGORIES.join(", ")}.`,
    "Responde solo con JSON en uno de estos formatos, según lo que pida el mensaje:",
    `- ${LIFE_INTENT_FORMAT}`,
    `- ${REMINDER_INTENT_FORMAT}`,
    `- ${EXPENSES_QUERY_INTENT_FORMAT}`,
    `- ${BUDGET_INTENT_FORMAT}`,
    `- ${BALANCE_QUERY_INTENT_FORMAT}`,
    `- ${SHOPPING_INTENT_FORMAT}`,
    `- ${NOTE_INTENT_FORMAT}`,
    `- ${BIRTHDAY_INTENT_FORMAT}`,
    `- ${HABIT_INTENT_FORMAT}`,
    `- ${CALENDAR_INTENT_FORMAT}`,
    `- ${WEIGHT_INTENT_FORMAT}`,
    `- ${MANUAL_EXPENSE_INTENT_FORMAT}`,
    `- ${ENTRY_INTENT_FORMAT}`,
    `- ${GMAIL_INTENT_FORMAT}`,
    `- ${BUS_INTENT_FORMAT}`,
    `- ${CONNECTION_INTENT_FORMAT}`,
    `- ${MARKETS_INTENT_FORMAT}`,
    `- ${PRICES_INTENT_FORMAT}`,
    `- ${WEATHER_INTENT_FORMAT}`,
    `- ${MODE_INTENT_FORMAT}`,
    `- ${MONEY_INTENT_FORMAT}`,
    `- ${RULE_INTENT_FORMAT}`,
    `- ${DAY_PLAN_INTENT_FORMAT}`,
    `- ${ORDER_INTENT_FORMAT}`,
    `- ${COMMITMENT_INTENT_FORMAT}`,
    `- ${PATTERN_INTENT_FORMAT}`,
    `- ${EXPIRY_INTENT_FORMAT}`,
    `- ${VEHICLE_INTENT_FORMAT}`,
    `- ${WORD_INTENT_FORMAT}`,
    `- ${MULTIPLE_INTENT_FORMAT}`,
    '- Cualquier otra cosa: {"intent": "unknown"}',
    `Ahora en Madrid es ${clock.weekday} ${clock.localDateTime}.`,
  ].join("\n");
}

/** Los que se validan al atenderlos: su módulo recibe lo que ha devuelto el modelo tal cual. */
const OWNED_INTENTS = ["order", "commitment", "pattern", "expiry", "vehicle"] as const;
const isOwnedIntent = (intent: unknown): intent is typeof OWNED_INTENTS[number] =>
  OWNED_INTENTS.some((name) => name === intent);

export function parseMessageIntent(raw: unknown, now: Date): MessageIntent {
  const intent = (raw as { intent?: unknown } | null)?.intent;
  if (intent === "life" && raw && typeof raw === "object") return { kind: "life", input: raw as Record<string, unknown> };
  if (intent === "reminder") return parseReminderRequest(raw, now);
  if (intent === "expenses_query") return parseExpenseQuery(raw);
  if (intent === "budget") return parseBudgetRequest(raw);
  if (intent === "balance_query") return parseBalanceQuery(raw);
  if (intent === "shopping") return parseShoppingRequest(raw);
  if (intent === "note") return parseNoteRequest(raw);
  if (intent === "birthday") return parseBirthdayRequest(raw, Number(madridClock(now).localDate.slice(0, 4)));
  if (intent === "habit") return parseHabitRequest(raw);
  if (intent === "calendar") return parseCalendarRequest(raw);
  if (intent === "weight") return parseWeightRequest(raw, madridClock(now).localDate);
  if (intent === "manual_expense") return parseManualExpense(raw, madridClock(now).localDate);
  if (intent === "entry") return { kind: "entry", raw: raw as Record<string, unknown> };
  if (intent === "multiple") return parseMultiple(raw, now);
  if (intent === "gmail") return parseGmailRequest(raw);
  if (intent === "bus") return parseBusRequest(raw);
  if (intent === "connection") return parseConnectionRequest(raw);
  if (intent === "markets") return parseMarketsRequest(raw);
  if (intent === "prices") return parsePricesRequest(raw);
  if (intent === "weather") return parseWeatherRequest(raw, madridClock(now).localDate);
  if (intent === "mode") return parseModeRequest(raw, madridClock(now).localDate);
  if (intent === "money") return parseMoneyRequest(raw as Record<string, unknown>);
  if (isOwnedIntent(intent)) return { kind: intent, raw: raw as Record<string, unknown> };
  if (intent === "day_plan") return parseDayPlanRequest(raw as Record<string, unknown>);
  if (intent === "rule") return parseRuleRequest(raw as Record<string, unknown>);
  if (intent === "word_of_day") return parseWordRequest();
  return { kind: "unknown" };
}

/** Con una sola cosa dentro, es como si se hubiera pedido suelta. */
function parseMultiple(raw: unknown, now: Date): MessageIntent {
  const listed = (raw as { operations?: unknown }).operations;
  const operations = (Array.isArray(listed) ? listed : [])
    .filter((operation): operation is Record<string, unknown> => operation !== null && typeof operation === "object");
  if (operations.length === 0) return { kind: "unknown" };
  return operations.length === 1 && operations[0].intent !== "multiple"
    ? parseMessageIntent(operations[0], now)
    : { kind: "multiple", operations };
}

/** Un mensaje anterior de la conversación (solo el chat del panel guarda historial). */
export interface ConversationTurn {
  role: "user" | "assistant";
  text: string;
}

/** El mensaje que se envía al modelo: con historial, entiende continuaciones como "¿y el mes pasado?". */
export function withConversation(message: string, history: ConversationTurn[]): string {
  if (history.length === 0) return message;
  const previous = history.map((turn) => `${turn.role === "user" ? "Persona" : "Asistente"}: ${turn.text}`);
  return `Conversación anterior, solo como contexto:\n${previous.join("\n")}\n\nMensaje actual: ${message}`;
}

export async function interpretMessage(
  message: string,
  now: Date,
  history: ConversationTurn[] = [],
): Promise<MessageIntent> {
  const raw = await askGroqForJson(buildIntentPrompt(madridClock(now)), withConversation(message, history));
  return parseMessageIntent(raw, now);
}
