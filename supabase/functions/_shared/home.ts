// «Requiere tu atención» del Inicio: como mucho tres asuntos, con lo que se puede hacer con cada uno.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { loadStoredAlerts } from "./aemet.ts";
import { crossedThresholds, loadBudgetStatuses } from "./budgets.ts";
import { type Candidate, check, type Context, type Generator } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { euros } from "./expenses.ts";
import { habitSlot, listHabits, loadChecks, pendingOn } from "./habits.ts";
import { addDaysToDate, describeDate, madridClock, madridLocalToUtc } from "./madrid-time.ts";
import {
  findSuggestion,
  type Resolution,
  RESOLUTIONS,
  resolveSuggestion,
  type Suggestion,
  SUGGESTION_COLUMNS,
  type SuggestionStatus,
  toRow,
} from "./suggestions.ts";

export const MAX_ATTENTION = 3;
const MAX_TASKS = 50;

export interface OpenTask {
  id: number;
  text: string;
  scheduled_on: string;
  due_on: string | null;
  duration_minutes: number | null;
}

export async function loadOpenTasks(db: SupabaseClient, today: string): Promise<OpenTask[]> {
  return check(
    await db.from("tasks").select("id,text,scheduled_on,due_on,duration_minutes").is("completed_at", null).lte(
      "scheduled_on",
      today,
    )
      .order("scheduled_on").order("id").limit(MAX_TASKS),
    "las tareas",
  );
}

/** Lo que dice el plazo de una tarea y cuánto pesa en la lista: vencido > vence hoy > vence mañana > sin urgencia. */
function describeDeadline(dueOn: string, today: string): { reason: string; priority: number } {
  const daysLeft = Math.round((Date.parse(dueOn) - Date.parse(today)) / 86_400_000);
  if (daysLeft < 0) {
    return { reason: `El plazo venció el ${describeDate(dueOn)}.`, priority: 70 + Math.min(-daysLeft, 15) };
  }
  if (daysLeft === 0) return { reason: "El plazo vence hoy.", priority: 55 };
  if (daysLeft === 1) return { reason: "El plazo vence mañana.", priority: 50 };
  return { reason: `Plazo hasta el ${describeDate(dueOn)}.`, priority: 0 };
}

export function taskCandidate(task: OpenTask, today: string): Candidate {
  const isOverdue = task.scheduled_on < today;
  const daysLate = Math.round((Date.parse(today) - Date.parse(task.scheduled_on)) / 86_400_000);
  const deadline = task.due_on ? describeDeadline(task.due_on, today) : null;
  const baseReason = isOverdue ? `Pendiente desde el ${describeDate(task.scheduled_on)}.` : "Tarea para hoy.";
  const basePriority = isOverdue ? 60 + Math.min(daysLate, 15) : 40;
  const duration = task.duration_minutes ? ` Unos ${task.duration_minutes} min.` : "";
  return {
    key: `task:${task.id}`,
    series: "overdue_tasks",
    topic: "home",
    title: task.text,
    reason: `${deadline ? `${deadline.reason} ` : ""}${baseReason}${duration}`,
    sources: ["tus tareas"],
    priority: Math.max(basePriority, deadline?.priority ?? 0),
    section: "reminders",
    action: { type: "complete_task", label: "Hecho", id: task.id },
  };
}

const tasks: Generator = async ({ db, today }) =>
  (await loadOpenTasks(db, today)).map((task) => taskCandidate(task, today));

/** Un hábito requiere atención cuando ya ha pasado su hora; la pregunta de ayer se puede contestar todavía hoy. */
const habits: Generator = async ({ db, now, today }) => {
  const [all, checks] = await Promise.all([listHabits(db), loadChecks(db, today)]);
  const candidates: Candidate[] = [];
  for (const date of [today, addDaysToDate(today, -1)]) {
    for (const habit of pendingOn(all, checks, date)) {
      if (now < madridLocalToUtc(`${date}T${habitSlot(habit)}`)) continue;
      candidates.push({
        key: `habit:${habit.id}:${date}`,
        series: "habit_answers",
        topic: "home",
        title: `¿Has hecho «${habit.name}» ${date === today ? "hoy" : "ayer"}?`,
        reason: `Hábito del ${describeDate(date)} sin contestar.`,
        sources: ["tus hábitos"],
        priority: date === today ? 50 : 45,
        section: "habits",
        action: { type: "answer_habit", label: "Sí", id: habit.id, date },
      });
    }
  }
  return candidates;
};

const budgets: Generator = async ({ db, now, today }) =>
  (await loadBudgetStatuses(db, now)).filter((status) => crossedThresholds(status).includes(100)).map((status) => ({
    key: `budget:${status.budget.id}:${today.slice(0, 7)}:100`,
    series: "budgets",
    topic: "home",
    title: `Presupuesto de ${status.budget.category} superado`,
    reason: `Llevas ${euros.format(status.spent)} de ${euros.format(Number(status.budget.monthly_limit))} este mes.`,
    sources: ["tus gastos", "tus presupuestos"],
    priority: 55,
    section: "finances",
  }));

const ALERT_PRIORITY: Record<string, number> = { rojo: 95, naranja: 80, amarillo: 35 };

const weatherAlerts: Generator = async ({ db, now }) =>
  (await loadStoredAlerts(db, now)).map((alert) => ({
    key: `alert:${alert.id}`.slice(0, 200),
    series: "weather_alerts",
    topic: "home",
    title: `Aviso ${alert.level}: ${alert.event}`,
    reason: alert.zone,
    sources: ["AEMET"],
    priority: ALERT_PRIORITY[alert.level] ?? 35,
    section: "weather",
  }));

const HOME_GENERATORS: Generator[] = [tasks, habits, budgets, weatherAlerts];

/** Si falla un origen se enseña lo demás y se dice que falta algo. */
export async function gather(
  generators: Generator[],
  context: Context,
): Promise<{ candidates: Candidate[]; hasFailures: boolean }> {
  const results = await Promise.allSettled(generators.map((generator) => generator(context)));
  for (const result of results) if (result.status === "rejected") console.error("Inicio:", result.reason);
  return {
    candidates: results.flatMap((result) => result.status === "fulfilled" ? result.value : []),
    hasFailures: results.some((result) => result.status === "rejected"),
  };
}

export interface AttentionItem {
  key: string;
  title: string;
  reason: string;
  sources: string[];
  priority: number;
  section: string | null;
  actionLabel: string | null;
  canAnswerNo: boolean;
  canMute: boolean;
}

type State = Pick<Suggestion, "key" | "status" | "snoozed_until">;

/** Descartado no vuelve; aplazado, a su hora. «Hecho» no tapa una tarea que se ha reabierto: ahí manda el dato. */
export function isVisible(candidate: Candidate, state: State | undefined, now: Date): boolean {
  if (!state) return true;
  if (state.status === "dismissed") return false;
  if (state.status === "snoozed") return Date.parse(state.snoozed_until!) <= now.getTime();
  const livesInData = candidate.action?.type === "complete_task" || candidate.action?.type === "answer_habit";
  return state.status !== "done" || livesInData;
}

const toItem = (
  source: Pick<Candidate, "key" | "title" | "reason" | "sources" | "priority" | "action"> & { section: string | null },
  canMute: boolean,
): AttentionItem => ({
  key: source.key,
  title: source.title,
  reason: source.reason,
  sources: source.sources,
  priority: source.priority,
  section: source.section,
  actionLabel: source.action?.label ?? null,
  canAnswerNo: source.action?.type === "answer_habit",
  canMute,
});

export async function loadHome(context: Context) {
  const { db, ownerId, now, today } = context;
  const [{ candidates, hasFailures }, rows, openTasks] = await Promise.all([
    gather(HOME_GENERATORS, context),
    db.from("suggestions").select(SUGGESTION_COLUMNS).eq("owner_id", ownerId)
      .gte("created_at", new Date(now.getTime() - 90 * 86_400_000).toISOString()).limit(1000)
      .then((result) => check(result, "las sugerencias") as Suggestion[]),
    loadOpenTasks(db, today),
  ]);
  const states = new Map(rows.map((row) => [row.key, row])), liveKeys = new Set(candidates.map(({ key }) => key));
  const live = candidates.filter((candidate) => isVisible(candidate, states.get(candidate.key), now))
    .map((candidate) => toItem(candidate, false));
  const suggested = rows.filter((row) => row.topic !== "home" && !liveKeys.has(row.key) && isOpen(row, now))
    .map((row) => toItem(row, !row.is_explicit));
  const items = [...live, ...suggested].sort((a, b) => b.priority - a.priority);
  return {
    items: items.slice(0, MAX_ATTENTION),
    hiddenCount: Math.max(0, items.length - MAX_ATTENTION),
    tasks: openTasks,
    hasFailures,
  };
}

function isOpen(row: Suggestion, now: Date): boolean {
  if (row.valid_until && Date.parse(row.valid_until) <= now.getTime()) return false;
  const openStatuses: SuggestionStatus[] = ["pending", "sent"];
  return openStatuses.includes(row.status) ||
    row.status === "snoozed" && Date.parse(row.snoozed_until!) <= now.getTime();
}

/** Lo que solo existía calculado se guarda ahora, para recordar qué se decidió. */
async function materialize(context: Context, key: string, saved: Suggestion | null): Promise<Suggestion> {
  const { db, ownerId, now } = context;
  const { candidates } = await gather(HOME_GENERATORS, context);
  const candidate = candidates.find((item) => item.key === key);
  if (candidate) {
    const row = { ...toRow(ownerId, candidate, now), status: "pending", snoozed_until: null };
    // Condicionado a lo que se leyó: si otra pulsación lo acaba de resolver, no se vuelve a dejar pendiente.
    const { error } = saved
      ? await db.from("suggestions").update({ ...row, resolved_at: null }).eq("id", saved.id).eq("status", "done")
        .eq("resolved_at", saved.resolved_at)
      : await db.from("suggestions").upsert(row, { onConflict: "owner_id,key", ignoreDuplicates: true });
    if (error) throw new Error(`No se pudo guardar el asunto: ${error.message}`);
  }
  const suggestion = await findSuggestion(db, ownerId, { key });
  if (!suggestion) throw new UserFacingError("Este asunto ya no está pendiente. Actualiza el panel.");
  return suggestion;
}

export async function resolveAttention(context: Context, input: Record<string, unknown>): Promise<string> {
  const { key, resolution } = input;
  if (typeof key !== "string" || key.length > 200 || !RESOLUTIONS.includes(resolution as Resolution)) {
    throw new UserFacingError("Acción no válida.");
  }
  const saved = await findSuggestion(context.db, context.ownerId, { key });
  const needsRow = !saved || saved.topic === "home" && saved.status === "done";
  const suggestion = needsRow ? await materialize(context, key, saved) : saved;
  return await resolveSuggestion(context.db, context.ownerId, suggestion, resolution as Resolution, context.now);
}

export function buildContext(db: SupabaseClient, ownerId: string, now: Date): Context {
  return { db, ownerId, now, today: madridClock(now).localDate };
}
