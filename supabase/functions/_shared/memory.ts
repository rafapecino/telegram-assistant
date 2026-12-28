// Memoria: lo que el asistente sabe de Rafa (trabajo, aficiones, manías…). Es un solo documento que se edita en el panel.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";
import { UserFacingError } from "./errors.ts";
import { askGroqForJson } from "./groq.ts";
import { addDaysToDate, madridClock } from "./madrid-time.ts";
import type { ButtonResult } from "./personal-replies.ts";
import { specialDayEvents } from "./special-days.ts";
import type { BotReply } from "./telegram.ts";
import { comparable } from "./text.ts";

export const MAX_MEMORY_LENGTH = 4000;
const MAX_SUGGESTION_LENGTH = 300;
// Alta para que cada frase salga distinta aunque la memoria sea la misma.
const FUNNY_LINE_TEMPERATURE = 1;
// En el Inicio la frase es el título: en el móvil, más larga empujaría el chat hacia abajo.
export const HOME_LINE_WORDS = 14;
export const MORNING_LINE_WORDS = 25;
const SPECIAL_DAYS_AHEAD = 7;
const FUNNY_LINE_ATTEMPTS = 2;
// La tesis ya la terminó y el café no le gusta: no quiere verlos en las frases.
const BANNED_TOPICS = /\b(tesis|tesina|doctorad|doctorand|cafe|cafetera|cafeina)/;
// El modelo no recuerda las frases anteriores: sin un enfoque elegido aquí, repetiría siempre lo más llamativo.
const FUNNY_LINE_ANGLES = [
  "pícale con una afición o un gusto suyo",
  "pícale con una manía o costumbre suya",
  "pícale con su trabajo",
  "juega con el día de la semana que es y cómo se suele llevar",
  "juega con la hora a la que aparece",
  "recíbele con una grandilocuencia absurda, como si llegara alguien importantísimo",
  "hazte el asistente explotado y mal pagado que lo ve entrar",
  "suéltale un piropo que acabe en pulla",
];

const momentFormat = new Intl.DateTimeFormat("es-ES", {
  dateStyle: "full",
  timeStyle: "short",
  timeZone: "Europe/Madrid",
});
const dayFormat = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** Motes cariñosos para vacilar a Rafa. Nunca «Rafita»: no le gusta. */
export const NICKNAMES = [
  "Petzi",
  "máquina",
  "fiera",
  "crack",
  "figura",
  "campeón",
  "artista",
  "jefe",
  "maestro",
  "tronco",
  "chaval",
  "colega",
  "pájaro",
  "elemento",
  "fenómeno",
  "bribón",
  "golfo",
  "sinvergüenza",
  "canalla",
  "truhán",
  "mamón",
  "cabrón",
  "pringao",
  "melón",
  "cenutrio",
  "zoquete",
  "mendrugo",
  "gañán",
  "listillo",
  "zángano",
  "piltrafilla",
  "tolai",
  "ceporro",
  "cansino",
  "petardo",
  "mastodonte",
  "señor ingeniero",
  "becario de lujo",
  "tigre",
  "bestia",
  "minion",
  "pisha",
  "tete",
  "acho",
  "nano",
  "parce",
  "causa",
  "compa",
  "manín",
  "homie",
  "big dog",
  "rookie",
  "goofy",
  "estratégico",
  "señor de los prompts",
  "alucinación con patas",
  "junior con ínfulas",
  "bronce IV",
  "manco",
  "rey del mambo",
  "lumbrera",
  "capitán obvio",
  "titán",
  "terremoto",
  "peluche",
  "capo",
  "hacker de barrio",
  "NPC",
  "bicho",
];
const NICKNAMES_PER_MESSAGE = 4;

/** Unos cuantos motes al azar: así el modelo no repite siempre los mismos aunque responda sin aleatoriedad. */
export function pickNicknames(count = NICKNAMES_PER_MESSAGE, random = Math.random): string[] {
  const shuffled = [...NICKNAMES].sort(() => random() - 0.5);
  return shuffled.slice(0, count);
}

/** Cómo llamarle, para los prompts. */
export function nicknameGuide(): string {
  return `Le llamas Rafa o Petzi (nunca Rafita) y, de vez en cuando y en plan cariñoso, con motes como: ${
    pickNicknames().join(", ")
  }. Varía; no uses siempre el mismo.`;
}

export async function loadMemory(db: SupabaseClient): Promise<string> {
  const { data, error } = await db.from("memory").select("content").eq("id", 1).maybeSingle();
  if (error) throw new Error(`No se pudo leer la memoria: ${error.message}`);
  return data?.content ?? "";
}

export async function saveMemory(db: SupabaseClient, content: unknown): Promise<void> {
  if (typeof content !== "string" || content.length > MAX_MEMORY_LENGTH) {
    throw new UserFacingError(`La memoria puede tener como mucho ${MAX_MEMORY_LENGTH} caracteres.`);
  }
  const { error } = await db.from("memory").upsert({
    id: 1,
    content: content.trim(),
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`No se pudo guardar la memoria: ${error.message}`);
}

/** Para el prompt del chat: lo que sabe de Rafa, o nada si la memoria está vacía. */
export function memoryContext(memory: string): string {
  return memory
    ? `Lo que sabes de Rafa (úsalo para vacilarle cuando venga a cuento, sin repetirlo todo):\n${memory}`
    : "";
}

function mentionsBannedTopic(text: string): boolean {
  return BANNED_TOPICS.test(comparable(text));
}

function pickAngle(): string {
  return FUNNY_LINE_ANGLES[Math.floor(Math.random() * FUNNY_LINE_ANGLES.length)];
}

export function parseFunnyLine(raw: unknown): string {
  const line = (raw as { line?: unknown } | null)?.line;
  if (typeof line !== "string" || !line.trim()) throw new Error("Groq no devolvió ninguna frase.");
  return line.trim();
}

/** El día, la hora y los días señalados cercanos, para que la frase venga a cuento. No lleva nada de la agenda. */
export function dayContext(now: Date): string {
  const today = madridClock(now).localDate;
  const specialDays = specialDayEvents(today, addDaysToDate(today, SPECIAL_DAYS_AHEAD))
    .map(({ title, date }) => `${title}: ${date === today ? "hoy" : dayFormat.format(new Date(`${date}T12:00:00Z`))}`);
  return [
    `Ahora es ${momentFormat.format(now)}.`,
    specialDays.length ? `Días señalados cercanos: ${specialDays.join("; ")}.` : "",
  ].filter(Boolean).join("\n");
}

/** La memoria sin las frases que hablan de temas vetados: lo que el modelo no lee, no lo saca. */
export function withoutBannedTopics(memory: string): string {
  return memory.split(/\n+|(?<=[.!?])\s+/).filter((sentence) => sentence.trim() && !mentionsBannedTopic(sentence))
    .join("\n");
}

/** Una frase corta con guasa sobre Rafa y el día que es, inventada por Groq a partir de la memoria. */
export async function inventFunnyLine(db: SupabaseClient, now: Date, maxWords: number): Promise<string> {
  const memory = withoutBannedTopics(await loadMemory(db));
  const instructions = [
    "Eres el asistente personal de Rafa, un colega pícaro, rápido y con mucha retranca.",
    nicknameGuide(),
    `Escribe UNA frase (máximo ${maxWords} palabras) en español de España para recibirle con gracia.`,
    `Enfoque de hoy: ${pickAngle()}. Si hoy mismo es un día señalado, la frase va de eso.`,
    "Que haga gracia de verdad: una sola idea, concreta y con remate, como la diría un amigo por WhatsApp. Nada de " +
    "frases motivacionales, rimas, refranes gastados, juegos de palabras forzados ni preguntas de cortesía. Como " +
    "mucho un mote y un emoji. Nada ofensivo de verdad.",
    "Debe entenderse a la primera, sin saber nada más. Si tienes que explicarla, no vale.",
    "Usa como mucho UN dato de lo que sabes de Rafa, tal cual está escrito. No mezcles dos datos ni los fuerces a " +
    "encajar: si ninguno viene a cuento, haz la gracia con el día que es y no con su vida.",
    "Temas prohibidos: la tesis y el doctorado (ya la terminó) y el café (no le gusta).",
    "No te inventes datos suyos, familiares, planes, citas ni el tiempo que hace, ni le mandes hacer cosas ni le " +
    "montes escenas absurdas: la gracia sale de lo que sabes de verdad o del día, nunca de algo que te sacas de la " +
    "manga. No recites la fecha ni la hora.",
    "Ejemplos del tono, inventados y sin relación con hoy; no los copies: «Petzi, otro lunes y tú tan fresco.» · " +
    "«Ya era hora, fiera: el sofá empezaba a pensar que te habías mudado.»",
    'Responde solo con JSON {"line": "<la frase>"}.',
  ].join("\n");
  const context = [
    dayContext(now),
    memory ? `Lo que sabes de Rafa:\n${memory}` : "Aún no sabes nada de Rafa: vacílale por no contarte nada.",
  ].join("\n\n");
  for (let attempt = 1; attempt <= FUNNY_LINE_ATTEMPTS; attempt++) {
    const line = parseFunnyLine(await askGroqForJson(instructions, context, FUNNY_LINE_TEMPERATURE));
    if (!mentionsBannedTopic(line)) return line;
  }
  throw new Error("Groq insistió en un tema vetado para la frase.");
}

/** El dato nuevo que el modelo propone apuntar, o null si no hay ninguno o ya está en la memoria. */
export function parseMemorySuggestion(raw: unknown, memory: string): string | null {
  const remember = (raw as { remember?: unknown } | null)?.remember;
  if (typeof remember !== "string") return null;
  const text = remember.trim().replace(/\s+/g, " ").replace(/\.$/, "");
  if (!text || text.length > MAX_SUGGESTION_LENGTH) return null;
  // El modelo a veces propone lo que ya sabe: si está tal cual en la memoria, no se pregunta.
  return comparable(memory).includes(comparable(text)) ? null : text;
}

/** Guarda la propuesta y añade a la respuesta la pregunta con sus botones. */
export async function suggestMemory(db: SupabaseClient, answer: string, text: string): Promise<BotReply> {
  const { data, error } = await db.from("memory_suggestions").insert({ text, answer }).select("id").single();
  if (error) throw new Error(`No se pudo guardar la propuesta para la memoria: ${error.message}`);
  return {
    text: `${answer}\n\n🧠 ¿Lo apunto en tu memoria? «${text}»`,
    buttons: [[
      { text: "🧠 Guárdalo", callback_data: `memory:yes:${data.id}` },
      { text: "No", callback_data: `memory:no:${data.id}` },
    ]],
  };
}

export function parseMemoryButton(data: string): { suggestionId: number; accept: boolean } | null {
  const match = data.match(/^memory:(yes|no):(\d+)$/);
  return match ? { suggestionId: Number(match[2]), accept: match[1] === "yes" } : null;
}

/** El dato va como una línea más al final. Devuelve null si ya no cabe. */
export function appendToMemory(memory: string, text: string): string | null {
  const updated = memory.trim() ? `${memory.trim()}\n- ${text}` : `- ${text}`;
  return updated.length <= MAX_MEMORY_LENGTH ? updated : null;
}

interface MemorySuggestion {
  text: string;
  answer: string;
}

async function acceptSuggestion(db: SupabaseClient, suggestion: MemorySuggestion): Promise<ButtonResult> {
  const updated = appendToMemory(await loadMemory(db), suggestion.text);
  if (!updated) {
    return {
      message: {
        text: `${suggestion.answer}\n\n🧠 No cabe en la memoria (máximo ${MAX_MEMORY_LENGTH} caracteres). ` +
          `Haz hueco en el panel y añádelo a mano: «${suggestion.text}»`,
      },
      toast: "Memoria llena",
    };
  }
  await saveMemory(db, updated);
  return {
    message: { text: `${suggestion.answer}\n\n🧠 Apuntado en tu memoria: «${suggestion.text}»` },
    toast: "Guardado",
  };
}

/** «Guárdalo» o «No»: en los dos casos la propuesta se borra y el mensaje se queda con la respuesta. */
export async function applyMemoryButton(
  db: SupabaseClient,
  button: { suggestionId: number; accept: boolean },
): Promise<ButtonResult> {
  const { data: suggestion, error } = await db.from("memory_suggestions").select("text,answer")
    .eq("id", button.suggestionId).maybeSingle();
  if (error) throw new Error(`No se pudo leer la propuesta para la memoria: ${error.message}`);
  if (!suggestion) return { message: { text: "Esta propuesta ya está respondida." }, toast: "Ya respondida" };
  const result = button.accept
    ? await acceptSuggestion(db, suggestion)
    : { message: { text: suggestion.answer }, toast: "Vale, no lo apunto" };
  const { error: deleteError } = await db.from("memory_suggestions").delete().eq("id", button.suggestionId);
  if (deleteError) throw new Error(`No se pudo borrar la propuesta para la memoria: ${deleteError.message}`);
  return result;
}
