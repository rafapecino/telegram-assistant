// Objetivos de ahorro, peso y hábitos. El progreso se calcula con los datos guardados; el ahorro lo apunta el usuario,
// porque el banco no dice qué parte del saldo es ahorro. Los límites de gasto son los presupuestos de siempre.
import type { Candidate, Context } from "./candidates.ts";
import { check } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { euros } from "./expenses.ts";
import { type Input, readAmount, readChoice, readId, readInteger, readOptionalDate, readText } from "./fields.ts";
import { addDaysToDate, describeDate } from "./madrid-time.ts";
import { deleteOwned, findOwned, insertOwned, listOwned, type OwnedTable, updateOwned } from "./owned.ts";
import { listWeights } from "./weight.ts";

export interface Goal {
  id: number;
  kind: "savings" | "weight" | "habit";
  name: string;
  target: number;
  start_value: number | null;
  habit_id: number | null;
  started_on: string;
  due_on: string | null;
  status: "active" | "done";
}
export const GOALS: OwnedTable<Goal> = {
  table: "goals",
  columns: "id,kind,name,target,start_value,habit_id,started_on,due_on,status",
  what: "el objetivo",
};
export interface GoalProgress extends Goal {
  current: number | null;
  /** De 0 a 1. null si aún no hay ningún dato. */
  progress: number | null;
  isReached: boolean;
  summary: string;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const weekStart = (today: string) => {
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay() || 7;
  return addDaysToDate(today, 1 - weekday);
};
const kilos = (value: number) => `${value.toLocaleString("es-ES")} kg`;

export function measureGoal(goal: Goal, current: number | null): GoalProgress {
  const target = Number(goal.target), start = Number(goal.start_value);
  if (current === null) return { ...goal, current, progress: null, isReached: false, summary: "Aún no hay datos." };
  if (goal.kind === "weight") {
    // Sirve igual para bajar que para subir de peso.
    const progress = start === target ? 1 : clamp((start - current) / (start - target));
    return { ...goal, current, progress, isReached: progress >= 1, summary: `${kilos(current)} → ${kilos(target)}` };
  }
  const summary = goal.kind === "savings"
    ? `${euros.format(current)} de ${euros.format(target)}`
    : `${current} de ${target} veces esta semana`;
  return { ...goal, current, progress: clamp(current / target), isReached: current >= target, summary };
}

export async function loadGoals({ db, ownerId, today }: Context): Promise<GoalProgress[]> {
  const goals = await listOwned(db, ownerId, GOALS);
  if (!goals.length) return [];
  const weights = goals.some((goal) => goal.kind === "weight") ? await listWeights(db) : [];
  const habitIds = goals.flatMap((goal) => goal.habit_id ?? []);
  const checks: { habit_id: number }[] = habitIds.length
    ? check(
      await db.from("habit_checks").select("habit_id").eq("done", true).in("habit_id", habitIds)
        .gte("date", weekStart(today)).lte("date", today),
      "los hábitos",
    )
    : [];
  const latest = [...weights].sort((a, b) => b.date.localeCompare(a.date))[0];
  return goals.map((goal) => {
    if (goal.kind === "savings") return measureGoal(goal, Number(goal.start_value));
    if (goal.kind === "weight") return measureGoal(goal, latest ? Number(latest.kg) : null);
    return measureGoal(goal, checks.filter((row) => row.habit_id === goal.habit_id).length);
  });
}

async function readNewGoal({ db, today }: Context, input: Input) {
  const kind = readChoice(input.kind, ["savings", "weight", "habit"] as const, "el tipo de objetivo");
  const common = { kind, started_on: today, due_on: readDueDate(input.due_on, today) };
  if (kind === "habit") {
    const habit_id = readId(input.habit_id);
    const habits: { name: string }[] = check(await db.from("habits").select("name").eq("id", habit_id), "el hábito");
    if (!habits.length) throw new UserFacingError("Ese hábito ya no existe.");
    return {
      ...common,
      habit_id,
      name: habits[0].name,
      target: readInteger(input.target, "las veces por semana", 1, 7),
    };
  }
  if (kind === "savings") {
    const saved = input.saved ? readAmount(input.saved, "lo que ya tienes") : 0;
    return {
      ...common,
      name: readText(input.name, "el nombre", 100),
      target: readAmount(input.target),
      start_value: saved,
    };
  }
  const latest = [...await listWeights(db)].sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!latest) throw new UserFacingError("Apunta primero tu peso de hoy: hace falta para medir el progreso.");
  const target = readAmount(input.target, "el peso");
  if (target < 20 || target > 400) throw new UserFacingError("El peso tiene que estar entre 20 y 400 kg.");
  return { ...common, name: "Peso", target, start_value: latest.kg };
}

function readDueDate(value: unknown, today: string): string | null {
  const date = readOptionalDate(value, "la fecha límite");
  if (date && date < today) throw new UserFacingError("La fecha límite ya ha pasado.");
  return date;
}

function readTarget(goal: Goal, value: unknown): number {
  return goal.kind === "habit"
    ? readInteger(value, "las veces por semana", 1, 7)
    : readAmount(value, goal.kind === "weight" ? "el peso" : "el importe");
}

export async function writeGoal(context: Context, input: Input): Promise<void> {
  const { db, ownerId, today } = context;
  if (input.action === "create") {
    await insertOwned(db, ownerId, GOALS, await readNewGoal(context, input));
    return;
  }
  const goal = await findOwned(db, ownerId, GOALS, readId(input.id));
  if (input.action === "delete") return await deleteOwned(db, ownerId, GOALS, goal.id);
  if (input.action === "finish" || input.action === "reopen") {
    await updateOwned(db, ownerId, GOALS, goal.id, { status: input.action === "finish" ? "done" : "active" });
    return;
  }
  if (input.action === "saved" && goal.kind === "savings") {
    const saved = Number(input.saved) === 0 ? 0 : readAmount(input.saved, "lo ahorrado");
    await updateOwned(db, ownerId, GOALS, goal.id, { start_value: saved });
    return;
  }
  if (input.action !== "edit") throw new UserFacingError("No sé qué hacer con ese objetivo.");
  // Una fecha límite que ya había pasado se puede conservar al cambiar solo la meta.
  const due_on = input.due_on === goal.due_on ? goal.due_on : readDueDate(input.due_on, today);
  await updateOwned(db, ownerId, GOALS, goal.id, { target: readTarget(goal, input.target), due_on });
}

const DAYS_BEFORE_DUE = 30;
const MAX_DELAY = 0.2;

/** Un aviso al mes por objetivo con fecha que va claramente por detrás del ritmo que necesita. */
export async function lateGoals(context: Context): Promise<Candidate[]> {
  const { today } = context;
  return (await loadGoals(context)).flatMap((goal) => {
    if (goal.status !== "active" || goal.kind === "habit" || !goal.due_on || goal.isReached) return [];
    if (goal.progress === null || goal.due_on < today || addDaysToDate(goal.due_on, -DAYS_BEFORE_DUE) > today) {
      return [];
    }
    const whole = Date.parse(goal.due_on) - Date.parse(goal.started_on);
    const expected = whole ? (Date.parse(today) - Date.parse(goal.started_on)) / whole : 1;
    if (expected - goal.progress < MAX_DELAY) return [];
    return [{
      key: `goal:${goal.id}:${today.slice(0, 7)}`,
      series: "goal_late",
      topic: "goals" as const,
      title: `Vas justo con «${goal.name}»: ${goal.summary}`,
      reason: `El plazo acaba el ${describeDate(goal.due_on)} y llevas el ${Math.round(goal.progress * 100)} %.`,
      sources: ["tus objetivos"],
      priority: 30,
      section: "goals",
    }];
  });
}

export function formatGoals(goals: GoalProgress[]): string {
  const active = goals.filter((goal) => goal.status === "active");
  if (!active.length) return "No tienes objetivos en marcha. Puedes crear uno en el panel, en Objetivos.";
  return [
    "Tus objetivos:",
    ...active.map((goal) => {
      const due = goal.due_on ? `, hasta el ${describeDate(goal.due_on)}` : "";
      return `${goal.isReached ? "✅" : "•"} ${goal.name}: ${goal.summary}${due}`;
    }),
  ].join("\n");
}
