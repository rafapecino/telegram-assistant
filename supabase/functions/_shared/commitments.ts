// Compromisos que el usuario cuenta de pasada («le he dicho a Ana que el viernes le mando el informe»). Se propone
// seguirlos y solo se convierten en tarea si dice que sí.
import { check, type Context } from "./candidates.ts";
import { type Input, readOptionalDate, readText } from "./fields.ts";
import { describeDate } from "./madrid-time.ts";
import { comparable } from "./text.ts";

const REJECTED_DAYS = 90;

export const COMMITMENT_INTENT_FORMAT =
  "Compromiso que el usuario cuenta que ha adquirido con alguien, sin pedir que lo apuntes («le he dicho a Ana que el " +
  'viernes le mando el informe»): {"intent": "commitment", "text": "Mandar el informe a Ana", "date": "YYYY-MM-DD" o ' +
  "null si no dice cuándo}. Si pide un recordatorio, una tarea o un evento, usa su formato y no este";

export interface Commitment {
  text: string;
  date: string;
  description: string;
}

/** Sin día, queda para hoy: una tarea sigue en el Inicio hasta completarla. */
export function readCommitment(input: Input, today: string): Commitment {
  const text = readText(input.text, "el compromiso", 300), given = readOptionalDate(input.date, "la fecha");
  const date = given && given > today ? given : today;
  const when = given ? describeDate(date) : "sin día: la dejaría para hoy";
  return { text, date, description: `«${text}», ${when}.` };
}

/** Lo que ya se rechazó no se vuelve a proponer. */
export async function wasRejected({ db, ownerId, now }: Context, text: unknown): Promise<boolean> {
  const since = new Date(now.getTime() - REJECTED_DAYS * 86_400_000).toISOString();
  const rejected = check(
    await db.from("operations").select("text:payload->>text").eq("owner_id", ownerId).eq("status", "discarded")
      .eq("payload->>intent", "commitment").gte("updated_at", since).limit(500),
    "los compromisos",
  ) as { text: string }[];
  return typeof text === "string" && rejected.some((row) => comparable(row.text) === comparable(text));
}
