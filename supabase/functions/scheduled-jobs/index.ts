import { reconcileDebts } from "../_shared/life.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { refreshWeatherAlerts, sendMiddayAlerts } from "../_shared/aemet.ts";
import { BALANCE_HOURS, refreshBankBalances } from "../_shared/bank-balance.ts";
import { checkBudgetAlerts } from "../_shared/budgets.ts";
import { createAdminClient, functionUrl, getInternalSecret } from "../_shared/database.ts";
import { errorMessage } from "../_shared/env.ts";
import { describeError } from "../_shared/errors.ts";
import { forgetEngineRounds } from "../_shared/deliveries.ts";
import { importRecentExpenses } from "../_shared/expenses.ts";
import { askHabits, closeExpiredQuestions, sendDueHabitMessages } from "../_shared/habits.ts";
import { madridClock } from "../_shared/madrid-time.ts";
import { MORNING_SUMMARY_HOUR, sendMorningSummary } from "../_shared/morning.ts";
import { sendMeetingAlerts } from "../_shared/outlook.ts";
import { checkPriceWatches, PRICE_CHECK_HOUR } from "../_shared/prices.ts";
import { sendDueReminders } from "../_shared/reminders.ts";
import { ENGINE_EVERY_MINUTES, runSuggestions } from "../_shared/suggestion-engine.ts";
import { SUGGESTION_SOURCES } from "../_shared/suggestion-sources.ts";
import { sendTelegramMessage, setTelegramWebhook } from "../_shared/telegram.ts";
import { forgetOldUpdates } from "../_shared/telegram-updates.ts";
import { sendWeeklyReview, WEEKLY_REVIEW_HOUR } from "../_shared/weekly-review.ts";

const DAILY_IMPORT_HOUR = 8;
// AEMET se consulta solo dos veces al día (a las 8:00, para el resumen, y a mediodía): cada hora agotaba la clave.
const MIDDAY_ALERTS_HOUR = 14;

/** Tras cada importación se revisan los presupuestos, porque es cuando cambia lo gastado. */
async function importAndCheckBudgets(db: SupabaseClient, now: Date): Promise<string> {
  const importedCount = await importRecentExpenses(db, now);
  await reconcileDebts(db);
  const alertCount = await checkBudgetAlerts(db, now);
  return `Importados ${importedCount} gastos y enviados ${alertCount} avisos de presupuesto`;
}

async function importAndSummarize(db: SupabaseClient, now: Date): Promise<string> {
  let result = "Banco no actualizado";
  try { result = await importAndCheckBudgets(db, now); } catch (error) { console.error("Importación para repaso", error); }
  const delivery = await sendWeeklyReview(db, now);
  if (delivery === "failed") throw new Error("Telegram no ha aceptado el repaso semanal.");
  return `${result}. Repaso semanal: ${delivery ?? "desactivado"}`;
}

async function bankBalances(db: SupabaseClient, now: Date): Promise<string> {
  return `Actualizado el saldo de ${await refreshBankBalances(db, now)} cuentas`;
}

async function morningSummary(db: SupabaseClient, now: Date): Promise<string> {
  await sendMorningSummary(db, now);
  return "Enviado el resumen de la mañana";
}

async function refreshAlerts(db: SupabaseClient, now: Date): Promise<string> {
  return `Guardados ${(await refreshWeatherAlerts(db, now)).length} avisos de AEMET`;
}

async function middayAlerts(db: SupabaseClient, now: Date): Promise<string> {
  return `Enviados ${await sendMiddayAlerts(db, now)} avisos de AEMET`;
}

async function priceWatches(db: SupabaseClient, now: Date): Promise<string> {
  return `Enviados ${await checkPriceWatches(db, now)} avisos de precios`;
}

async function dueReminders(db: SupabaseClient, now: Date): Promise<string> {
  return `Enviados ${await sendDueReminders(db, now)} recordatorios`;
}

async function meetingAlerts(db: SupabaseClient, now: Date): Promise<string> {
  return `Enviados ${await sendMeetingAlerts(db, now)} avisos de reuniones`;
}

async function habitQuestions(db: SupabaseClient, now: Date): Promise<string> {
  return `Preguntados ${await askHabits(db, now)} hábitos`;
}

async function dueHabits(db: SupabaseClient, now: Date): Promise<string> {
  return `Enviados ${await sendDueHabitMessages(db, now)} mensajes de hábitos`;
}

async function suggestions(db: SupabaseClient, now: Date): Promise<string> {
  return `Enviadas ${await runSuggestions(db, now, SUGGESTION_SOURCES)} sugerencias`;
}

async function tidyUp(db: SupabaseClient, now: Date): Promise<string> {
  const closedCount = await closeExpiredQuestions(db, now);
  await forgetOldUpdates(db, now);
  await forgetEngineRounds(db, now);
  return `Cerradas ${closedCount} preguntas caducadas`;
}

type Task = (db: SupabaseClient, now: Date) => Promise<string>;

// Nombre de cada parte en el aviso de fallo: «reminders» u «hourly» no decían qué había fallado.
const TASK_LABELS = new Map<Task, string>([
  [dueReminders, "Recordatorios"],
  [meetingAlerts, "Avisos de reuniones de Outlook"],
  [dueHabits, "Pregunta de hábitos"],
  [suggestions, "Sugerencias"],
  [tidyUp, "Limpieza de preguntas antiguas"],
  [refreshAlerts, "Avisos de AEMET"],
  [morningSummary, "Resumen de la mañana"],
  [middayAlerts, "Avisos de AEMET de mediodía"],
  [importAndCheckBudgets, "Importación de gastos del banco"],
  [importAndSummarize, "Repaso semanal"],
  [bankBalances, "Saldo del banco"],
  [habitQuestions, "Pregunta de hábitos a mano"],
  [priceWatches, "Vigilancia de precios"],
]);

/** Hace todas las tareas aunque alguna falle (el resumen no depende del banco) y luego cuenta las que fallaron. */
async function runAll(db: SupabaseClient, now: Date, tasks: Task[]) {
  const results: string[] = [];
  const failures: string[] = [];
  for (const task of tasks) {
    try {
      results.push(await task(db, now));
    } catch (error) {
      console.error(task.name, error);
      failures.push(`• ${TASK_LABELS.get(task) ?? task.name}: ${describeError(error)}`);
    }
  }
  if (failures.length > 0) throw new Error(failures.join("\n"));
  return results.join("; ");
}

// pg_cron funciona en UTC: la hora de Madrid se comprueba aquí para no desfasarse con el cambio de horario.
async function runHourlyJobs(db: SupabaseClient, now: Date): Promise<string> {
  const clock = madridClock(now);
  const tasks: Task[] = [];
  // Primero se guardan los avisos: el resumen de la mañana los lee de la tabla.
  if (clock.hour === MORNING_SUMMARY_HOUR) tasks.push(refreshAlerts, morningSummary);
  if (clock.hour === MIDDAY_ALERTS_HOUR) tasks.push(middayAlerts);
  if (clock.hour === DAILY_IMPORT_HOUR) tasks.push(importAndCheckBudgets);
  if (clock.isSunday && clock.hour === WEEKLY_REVIEW_HOUR) tasks.push(importAndSummarize);
  if (BALANCE_HOURS.includes(clock.hour)) tasks.push(bankBalances);
  tasks.push(tidyUp);
  if (clock.hour === PRICE_CHECK_HOUR) tasks.push(priceWatches);
  return await runAll(db, now, tasks);
}

async function runMinuteJobs(db: SupabaseClient, now: Date): Promise<string> {
  // Por separado: si Outlook falla, los recordatorios se mandan igual.
  const tasks: Task[] = [dueReminders, meetingAlerts, dueHabits];
  if (now.getUTCMinutes() % ENGINE_EVERY_MINUTES === 0) tasks.push(suggestions);
  return await runAll(db, now, tasks);
}

async function runJob(db: SupabaseClient, job: string, now: Date): Promise<string> {
  switch (job) {
    case "reminders":
      return runMinuteJobs(db, now);
    case "hourly":
      return runHourlyJobs(db, now);
    case "import-expenses":
      return importAndCheckBudgets(db, now);
    case "bank-balance":
      return bankBalances(db, now);
    case "weekly-summary":
      return importAndSummarize(db, now);
    case "morning-summary":
      return morningSummary(db, now);
    case "habits":
      return habitQuestions(db, now);
    case "price-watches":
      return priceWatches(db, now);
    case "weather-alerts":
      return middayAlerts(db, now);
    case "setup-telegram-webhook":
      await setTelegramWebhook(functionUrl("telegram-webhook"), await getInternalSecret(db, "telegram_webhook_secret"));
      return "Webhook de Telegram configurado";
    default:
      throw new Error(`Tarea desconocida: ${job}`);
  }
}

Deno.serve(async (request) => {
  const db = createAdminClient();
  if (request.headers.get("x-internal-secret") !== await getInternalSecret(db, "internal_jobs_secret")) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { job } = await request.json();
  try {
    return Response.json({ job, result: await runJob(db, job, new Date()) });
  } catch (error) {
    console.error(job, error);
    await sendTelegramMessage(`⚠️ Ha fallado una tarea automática:\n${describeError(error)}`)
      .catch((sendError) => console.error("No se pudo avisar por Telegram", sendError));
    return Response.json({ job, error: errorMessage(error) }, { status: 500 });
  }
});
