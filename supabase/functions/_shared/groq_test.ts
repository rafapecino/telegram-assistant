import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.19";
import { askGroqForJson } from "./groq.ts";
import { withFakeFetch } from "./testing.ts";

const GROQ_ENV = { GROQ_API_KEY: "clave-groq" };
const BOTH_ENV = { ...GROQ_ENV, FALLBACK_LLM_API_KEY: "clave-respaldo" };

function completion(content: string): Response {
  return Response.json({ choices: [{ message: { content } }] });
}

/** Groq responde con `groqStatus` (o se cuelga si es null) y el respaldo contesta bien. */
function groqFailsWith(groqStatus: number | null) {
  return (request: Request) => {
    if (new URL(request.url).hostname !== "api.groq.com") return completion('{"de":"respaldo"}');
    if (groqStatus === null) throw new TypeError("connection reset");
    return new Response("caído", { status: groqStatus });
  };
}

Deno.test("con Groq bien no se toca el respaldo", async () => {
  await withFakeFetch(BOTH_ENV, () => completion('{"de":"groq"}'), async (requests) => {
    assertEquals(await askGroqForJson("sistema", "hola"), { de: "groq" });
    assertEquals(requests.length, 1);
  });
});

for (const status of [413, 429, 500, 503, null]) {
  Deno.test(`si Groq ${status === null ? "no responde" : `da ${status}`}, contesta el respaldo`, async () => {
    await withFakeFetch(BOTH_ENV, groqFailsWith(status), async (requests) => {
      assertEquals(await askGroqForJson("sistema", "hola"), { de: "respaldo" });
      const fallback = requests[1];
      assertEquals(fallback.url, "https://openrouter.ai/api/v1/chat/completions");
      assertEquals(fallback.headers.get("Authorization"), "Bearer clave-respaldo");
      const body = await fallback.json();
      assertEquals(body.model, "openai/gpt-oss-120b");
      assertEquals(body.provider, { data_collection: "deny", require_parameters: true });
      assertEquals(body.messages[1], { role: "user", content: "hola" });
    });
  });
}

Deno.test("si Groq corta por el límite de gasto, contesta el respaldo", async () => {
  const respond = (request: Request) =>
    new URL(request.url).hostname === "api.groq.com"
      ? Response.json({ error: { code: "blocked_api_access" } }, { status: 400 })
      : completion('{"de":"respaldo"}');
  await withFakeFetch(BOTH_ENV, respond, async () => {
    assertEquals(await askGroqForJson("sistema", "hola"), { de: "respaldo" });
  });
});

Deno.test("un error que no es de disponibilidad (400, 401) no salta al respaldo", async () => {
  await withFakeFetch(BOTH_ENV, groqFailsWith(401), async (requests) => {
    await assertRejects(() => askGroqForJson("sistema", "hola"), Error, "Groq respondió 401");
    assertEquals(requests.length, 1);
  });
});

Deno.test("sin clave de respaldo, Groq caído falla como antes", async () => {
  await withFakeFetch(GROQ_ENV, groqFailsWith(503), async (requests) => {
    await assertRejects(() => askGroqForJson("sistema", "hola"), Error, "Groq respondió 503");
    assertEquals(requests.length, 1);
  });
});

Deno.test("si fallan los dos, el error cuenta los dos", async () => {
  await withFakeFetch(BOTH_ENV, () => new Response("caído", { status: 503 }), async () => {
    await assertRejects(
      () => askGroqForJson("sistema", "hola"),
      Error,
      "Groq respondió 503: caído | El modelo de respaldo respondió 503",
    );
  });
});

Deno.test("la URL y el modelo del respaldo se pueden cambiar, por ejemplo a un OmniRoute propio", async () => {
  const env = {
    ...BOTH_ENV,
    FALLBACK_LLM_URL: "https://ia.example.com/v1/chat/completions",
    FALLBACK_LLM_MODEL: "otro",
  };
  await withFakeFetch(env, groqFailsWith(503), async (requests) => {
    await askGroqForJson("sistema", "hola");
    assertEquals(requests[1].url, "https://ia.example.com/v1/chat/completions");
    assertEquals((await requests[1].json()).model, "otro");
  });
});

const SYSTEM_AND_USER = ["sistema", "hola"] as const;

Deno.test("una respuesta vacía de Groq se repite a Groq antes de molestar al respaldo", async () => {
  let groqCalls = 0;
  const respond = (request: Request) => {
    if (new URL(request.url).hostname !== "api.groq.com") return completion('{"de":"respaldo"}');
    return groqCalls++ === 0 ? Response.json({ choices: [{ message: { content: "" } }] }) : completion('{"de":"groq"}');
  };
  await withFakeFetch(BOTH_ENV, respond, async (requests) => {
    assertEquals(await askGroqForJson(...SYSTEM_AND_USER), { de: "groq" });
    assertEquals(requests.length, 2);
  });
});

Deno.test("un JSON roto o que Groq no valida también se repite una vez", async () => {
  const brokenAnswers = [
    () => completion('{"de": "gro'),
    () => Response.json({ error: { code: "json_validate_failed" } }, { status: 400 }),
  ];
  for (const broken of brokenAnswers) {
    let calls = 0;
    await withFakeFetch(GROQ_ENV, () => calls++ === 0 ? broken() : completion('{"de":"groq"}'), async (requests) => {
      assertEquals(await askGroqForJson(...SYSTEM_AND_USER), { de: "groq" });
      assertEquals(requests.length, 2);
    });
  }
});

Deno.test("si Groq da dos respuestas inservibles, contesta el respaldo", async () => {
  const respond = (request: Request) =>
    new URL(request.url).hostname === "api.groq.com" ? completion("no es json") : completion('{"de":"respaldo"}');
  await withFakeFetch(BOTH_ENV, respond, async (requests) => {
    assertEquals(await askGroqForJson(...SYSTEM_AND_USER), { de: "respaldo" });
    assertEquals(requests.length, 3);
  });
});

Deno.test("sin respaldo, dos respuestas inservibles fallan con un mensaje que lo explica", async () => {
  await withFakeFetch(GROQ_ENV, () => completion("no es json"), async (requests) => {
    await assertRejects(() => askGroqForJson(...SYSTEM_AND_USER), Error, "Groq no devolvió un JSON válido");
    assertEquals(requests.length, 2);
  });
});

Deno.test("el respaldo, que es de pago, no se repite: una respuesta inservible suya falla sin más llamadas", async () => {
  await withFakeFetch(BOTH_ENV, () => completion("no es json"), async (requests) => {
    await assertRejects(() => askGroqForJson(...SYSTEM_AND_USER), Error, "El modelo de respaldo no devolvió un JSON");
    // Groq dos veces y el respaldo una: nunca más de tres llamadas por petición.
    assertEquals(requests.length, 3);
  });
});
