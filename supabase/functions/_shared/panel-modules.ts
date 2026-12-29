// Recursos del panel de las funciones con dueño. panel-api comprueba la sesión y el acceso antes de llegar aquí, y cada
// función recibe el contexto con la cuenta: ninguna lee ni escribe sin él.
import type { Context } from "./candidates.ts";
import { resolveCapture } from "./captures.ts";
import { loadDayPlan, writeTravelPlace } from "./day-plan.ts";
import { loadDuplicateReview, writeDuplicateDecision } from "./duplicate-expenses.ts";
import { loadEmailImport, writeEmailImport } from "./email-import.ts";
import { EXPENSE_CATEGORIES } from "./expenses.ts";
import { loadExpiries, writeExpiry } from "./expiries.ts";
import { type Input, readChoice, readId } from "./fields.ts";
import { loadGoals, writeGoal } from "./goals.ts";
import { changeExpenseCategory } from "./merchant-categories.ts";
import {
  listPlannedOccurrenceDecisions,
  loadMoneyPlan,
  writePlanned,
  writePlannedOccurrenceDecision,
  writeReserve,
} from "./money-plan.ts";
import { loadOrders, writeOrder } from "./orders.ts";
import { loadFavorites, writeFavorite } from "./quick-favorites.ts";
import { changePattern, loadLearning } from "./pattern-changes.ts";
import { draftRule } from "./rule-drafts.ts";
import { loadRules, writeRule } from "./rule-evaluation.ts";
import { loadSubscriptions, writeSubscription } from "./subscriptions.ts";

import { loadVehicle, writeVehicle } from "./vehicle.ts";
import { fetchCurrentWeather } from "./weather.ts";

type Read = (context: Context, params: URLSearchParams) => Promise<unknown>;
/** Lo que devuelve se une a `{ok: true}`. */
type Write = (context: Context, input: Input) => Promise<object | void>;

export const MODULE_READS: Record<string, Read> = {
  money_plan: (context, params) =>
    loadMoneyPlan(context, { until: params.get("until"), purchase: params.get("purchase") }),
  planned_occurrence_decisions: listPlannedOccurrenceDecisions,
  subscriptions: (context) => loadSubscriptions(context),
  goals: (context) => loadGoals(context),
  rules: (context) => loadRules(context),
  orders: (context) => loadOrders(context),
  email_import: (context) => loadEmailImport(context),
  learning: (context) => loadLearning(context),
  documents: (context) => loadExpiries(context),
  vehicle: (context) => loadVehicle(context),
  expense_duplicates: (context) => loadDuplicateReview(context),
  quick_favorites: (context) => loadFavorites(context),
  current_weather: ({ now }) => fetchCurrentWeather(now),
  day_plan: (context, params) => loadDayPlan(context, params.get("date")),
};

export const MODULE_WRITES: Record<string, Write> = {
  planned_movements: writePlanned,
  planned_occurrence_decisions: writePlannedOccurrenceDecision,
  reserves: writeReserve,
  subscriptions: writeSubscription,
  goals: writeGoal,
  rules: writeRule,
  rule_draft: draftRule,
  travel_places: writeTravelPlace,
  orders: writeOrder,
  documents: writeExpiry,
  vehicle: writeVehicle,
  email_import: writeEmailImport,
  learning: async (context, input) => ({ message: await changePattern(context, input) }),
  capture_result: resolveCapture,
  expense_duplicate: writeDuplicateDecision,
  quick_favorite: writeFavorite,
  expense_category: async ({ db, ownerId }, input) => {
    await changeExpenseCategory(
      db,
      ownerId,
      readId(input.id),
      readChoice(input.category, EXPENSE_CATEGORIES, "una categoría de la lista"),
    );
  },
};
