// Un candidato es algo que quizá merezca un aviso. Los generadores los calculan con los datos de ahora mismo; la tabla
// `suggestions` guarda qué se ha hecho con cada uno. La clave es la misma en el Inicio y en Telegram: descartarlo en un
// sitio lo descarta en el otro.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import type { Topic } from "./preferences.ts";

/** A partir de aquí no espera al final del horario de silencio: es para citas a las que se llegaría tarde. */
export const URGENT_PRIORITY = 100;

export type CandidateAction =
  | { type: "complete_task"; label: string; id: number }
  | { type: "answer_habit"; label: string; id: number; date: string }
  | { type: "create_task"; label: string; text: string; scheduled_on: string }
  | { type: "plan_expense"; label: string; text: string; amount: number; planned_on: string }
  | { type: "confirm_pattern"; label: string; kind: "shopping" | "weight"; weekday: number; evidence: string }
  | { type: "add_shopping"; label: string; items: string[] };

export interface Candidate {
  key: string;
  /** Familia: lo que silencia «No volver a sugerir». */
  series: string;
  /** "home": solo se enseña en el Inicio, no se notifica. "explicit": lo ha pedido el usuario. */
  topic: Topic | "home" | "explicit";
  title: string;
  reason: string;
  sources: string[];
  priority: number;
  section: string;
  action?: CandidateAction | null;
  validUntil?: Date | null;
}

export interface Context {
  db: SupabaseClient;
  ownerId: string;
  now: Date;
  today: string;
}
export type Generator = (context: Context) => Promise<Candidate[]>;

export function check<T>(
  { data, error }: { data: T; error: { message: string } | null },
  what: string,
): NonNullable<T> {
  if (error) throw new Error(`No se pudo leer ${what}: ${error.message}`);
  return data ?? [] as unknown as NonNullable<T>;
}
