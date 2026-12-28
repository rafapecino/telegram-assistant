import { errorMessage, requireEnv } from "./env.ts";

const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
// Modelo open source. Groq usa el formato de la API de OpenAI: cambiar de proveedor es cambiar URL y modelo.
const GROQ_MODEL = "openai/gpt-oss-120b";
const GROQ_TRANSCRIPTION_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
// Whisper turbo: solo transcribe (no traduce), que es lo único que hace falta, y es el más barato de Groq.
const GROQ_TRANSCRIPTION_MODEL = "whisper-large-v3-turbo";

/** Pasa a texto un audio en español. `fileName` debe llevar una extensión que Groq acepte (por ejemplo .ogg). */
export async function transcribeAudio(audio: Blob, fileName: string): Promise<string> {
  const form = new FormData();
  form.append("file", audio, fileName);
  form.append("model", GROQ_TRANSCRIPTION_MODEL);
  form.append("language", "es");
  form.append("response_format", "json");
  const response = await fetch(GROQ_TRANSCRIPTION_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${requireEnv("GROQ_API_KEY")}` },
    body: form,
  });
  if (!response.ok) throw new Error(`Groq respondió ${response.status} al transcribir: ${await response.text()}`);
  const { text } = await response.json();
  return typeof text === "string" ? text.trim() : "";
}

// Respaldo si Groq cae o se satura: OpenRouter, con el mismo modelo para que los prompts sirvan tal cual. URL y modelo se
// pueden cambiar por secreto (por ejemplo, a un OmniRoute propio) sin tocar el código.
const FALLBACK_DEFAULT_URL = "https://openrouter.ai/api/v1/chat/completions";
const REQUEST_TIMEOUT_MS = 15_000;

interface ChatProvider {
  name: string;
  url: string;
  apiKey: string;
  model: string;
  extraBody?: Record<string, unknown>;
}

function groqProvider(): ChatProvider {
  return { name: "Groq", url: GROQ_CHAT_URL, apiKey: requireEnv("GROQ_API_KEY"), model: GROQ_MODEL };
}

/** Sin FALLBACK_LLM_API_KEY no hay respaldo y todo funciona como antes. */
function fallbackProvider(): ChatProvider | null {
  const apiKey = Deno.env.get("FALLBACK_LLM_API_KEY");
  if (!apiKey) return null;
  return {
    name: "El modelo de respaldo",
    url: Deno.env.get("FALLBACK_LLM_URL") || FALLBACK_DEFAULT_URL,
    apiKey,
    model: Deno.env.get("FALLBACK_LLM_MODEL") || GROQ_MODEL,
    // En OpenRouter: solo proveedores que no guardan ni entrenan con los mensajes y que admiten pedir JSON.
    extraBody: { provider: { data_collection: "deny", require_parameters: true } },
  };
}

/** Caído, sin cuota o sin respuesta a tiempo: merece probar otro. Otro 400 o un 401 fallarían igual. */
class ProviderUnavailableError extends Error {}

/**
 * El modelo contestó, pero con nada utilizable (vacío, JSON roto o rechazado por Groq al validarlo). Es un fallo del
 * momento: volver a preguntar suele bastar, y si no, se prueba el respaldo.
 */
class ProviderBadOutputError extends ProviderUnavailableError {}

/** 413: la petición no cabe en la cuota por minuto. Al llegar al límite de gasto, Groq da un 400 con ese código. */
function isUnavailable(status: number, body: string): boolean {
  return status === 429 || status >= 500 || status === 413 || body.includes("blocked_api_access");
}

/** Devuelve el JSON que contesta el modelo, sin validar su contenido. */
async function requestCompletion(
  provider: ChatProvider,
  messages: { role: string; content: string }[],
  temperature: number,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(provider.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${provider.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        ...provider.extraBody,
        model: provider.model,
        messages,
        response_format: { type: "json_object" },
        temperature,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new ProviderUnavailableError(`${provider.name} no respondió: ${errorMessage(error)}`);
  }
  if (!response.ok) {
    const body = await response.text();
    const failure = `${provider.name} respondió ${response.status}: ${body}`;
    if (body.includes("json_validate_failed")) throw new ProviderBadOutputError(failure);
    throw isUnavailable(response.status, body) ? new ProviderUnavailableError(failure) : new Error(failure);
  }
  const completion = await response.json();
  const content = completion.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new ProviderBadOutputError(`${provider.name} devolvió una respuesta vacía`);
  }
  try {
    return JSON.parse(content);
  } catch {
    throw new ProviderBadOutputError(`${provider.name} no devolvió un JSON válido: ${content}`);
  }
}

/** Una respuesta inservible de Groq se pide una segunda vez antes de darlo por caído. */
async function requestCompletionRetryingBadOutput(
  provider: ChatProvider,
  messages: { role: string; content: string }[],
  temperature: number,
): Promise<unknown> {
  try {
    return await requestCompletion(provider, messages, temperature);
  } catch (error) {
    if (!(error instanceof ProviderBadOutputError)) throw error;
    console.warn(`${provider.name} dio una respuesta inservible, se repite la petición (${errorMessage(error)})`);
    return await requestCompletion(provider, messages, temperature);
  }
}

/** Groq primero; si no está disponible y hay respaldo, el respaldo. */
async function completeWithFallback(
  messages: { role: string; content: string }[],
  temperature: number,
): Promise<unknown> {
  const groq = groqProvider();
  try {
    return await requestCompletionRetryingBadOutput(groq, messages, temperature);
  } catch (error) {
    const fallback = fallbackProvider();
    if (!(error instanceof ProviderUnavailableError) || !fallback) throw error;
    console.warn(`Groq no disponible, se usa el respaldo (${errorMessage(error)})`);
    try {
      // Sin segundo intento: el respaldo es de pago, y con Groq ya repetido una vez cada mensaje costaría una llamada más.
      return await requestCompletion(fallback, messages, temperature);
    } catch (fallbackError) {
      throw new Error(`${error.message} | ${errorMessage(fallbackError)}`);
    }
  }
}

/**
 * Pide al modelo una respuesta en JSON y la devuelve ya parseada (sin validar: eso lo hace quien llama).
 * Con temperatura 0 responde siempre igual, que es lo que se quiere al interpretar; para inventar, más alta.
 */
export async function askGroqForJson(systemPrompt: string, userMessage: string, temperature = 0): Promise<unknown> {
  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userMessage },
  ];
  return await completeWithFallback(messages, temperature);
}
