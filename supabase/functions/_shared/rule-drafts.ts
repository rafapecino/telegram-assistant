// De una frase escrita en el panel a los campos del formulario. No guarda nada: lo que falte se completa allí.
import type { Context } from "./candidates.ts";
import { UserFacingError } from "./errors.ts";
import { type Input, readText } from "./fields.ts";
import { interpretMessage } from "./message-intent.ts";
import { readRule } from "./rules.ts";

const FIELDS = ["trigger", "category", "amount", "at", "payer", "times", "line", "weekdays", "action_type", "message"];

export async function draftRule(context: Context, input: Input): Promise<{ draft: Input; question: string | null }> {
  const intent = await interpretMessage(readText(input.text, "la frase", 500), context.now);
  if (intent.kind !== "rule_create") {
    throw new UserFacingError("No he visto ninguna condición que sepa vigilar. Elige una abajo y rellénala.");
  }
  try {
    const { config, action, message } = await readRule(context, intent.raw);
    return { draft: { ...config, action_type: action, message }, question: null };
  } catch (error) {
    if (!(error instanceof UserFacingError)) throw error;
    const known = FIELDS.filter((field) => intent.raw[field] != null).map((field) => [field, intent.raw[field]]);
    return { draft: Object.fromEntries(known), question: error.message };
  }
}
