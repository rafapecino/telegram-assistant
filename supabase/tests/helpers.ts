// Pruebas contra Postgres y PostgREST locales (supabase/tests/local-db.sh start). Datos ficticios y proveedores
// simulados: la única dirección a la que se deja llamar de verdad es la de la base local.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.117.3";

const REST_URL = Deno.env.get("LOCAL_REST_URL") ?? "http://127.0.0.1:54330";
const realFetch = globalThis.fetch;

/** supabase-js añade /rest/v1 y una clave que PostgREST en local no entiende: se quitan. */
export const db: SupabaseClient = createClient("http://local.invalid", "clave-ficticia", {
  auth: { persistSession: false, autoRefreshToken: false },
  global: {
    fetch: (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const headers = new Headers(init?.headers);
      headers.delete("authorization");
      return realFetch(`${REST_URL}${url.pathname.replace("/rest/v1", "")}${url.search}`, { ...init, headers });
    },
  },
});

export function check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

const DOMAIN_TABLES = [
  "habits",
  "chat_messages",
  "reminders",
  "telegram_updates",
  "tasks",
  "expenses",
  "incomes",
  "debts",
  "budgets",
  "birthdays",
  "shopping_items",
  "notes",
  "weight_entries",
  "bank_balances",
  "price_watches",
  "bus_stops",
];

/** Vacía las tablas y crea la cuenta del panel. Las tablas con dueño se vacían al borrar las cuentas. */
export async function resetDatabase(): Promise<string> {
  for (const table of DOMAIN_TABLES) {
    const key = table === "telegram_updates" ? "update_id" : table === "bank_balances" ? "account_uid" : "id";
    check(await db.from(table).delete().not(key, "is", null));
  }
  await psql("delete from auth.users");
  const ownerId = await createAccount();
  check(await db.from("panel_users").insert({ user_id: ownerId }));
  return ownerId;
}

/** Una cuenta ficticia sin acceso al panel. */
export async function createAccount(): Promise<string> {
  return (await psql("insert into auth.users default values returning id")).trim();
}

/** El esquema auth no sale por PostgREST: se toca con psql, igual que se comprueban los permisos de cada rol. */
export async function psql(sql: string): Promise<string> {
  const script = new URL("./local-db.sh", import.meta.url).pathname;
  const { success, stdout, stderr } = await new Deno.Command(script, { args: ["psql", "-tA", "-c", sql] }).output();
  if (!success) throw new Error(new TextDecoder().decode(stderr).trim());
  return new TextDecoder().decode(stdout);
}

export interface SentMessage {
  method: string;
  text: string;
  buttons: { text: string; callback_data: string }[][];
  messageId: number;
}

/**
 * Durante `test`, Telegram es de mentira: apunta lo que se envía y responde con `respond` (por defecto, bien). Todo lo
 * demás que intente salir a la red falla.
 */
export async function withLocalTelegram(
  test: (sent: SentMessage[]) => Promise<void>,
  respond?: (attempt: number) => Response | Promise<Response>,
): Promise<void> {
  Deno.env.set("TELEGRAM_BOT_TOKEN", "token-de-prueba");
  Deno.env.set("TELEGRAM_USER_ID", "42");
  const sent: SentMessage[] = [];
  let attempt = 0;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (!request.url.startsWith("https://api.telegram.org/")) {
      throw new TypeError(`Llamada no simulada: ${request.url}`);
    }
    const response = await respond?.(++attempt);
    if (response && !response.ok) return response;
    const body = await request.json(), messageId = body.message_id ?? 1000 + sent.length;
    const method = new URL(request.url).pathname.split("/").at(-1)!;
    sent.push({ method, text: body.text, buttons: body.reply_markup?.inline_keyboard ?? [], messageId });
    return Response.json({ ok: true, result: { message_id: messageId } });
  };
  try {
    await test(sent);
  } finally {
    globalThis.fetch = realFetch;
  }
}

/** Prueba con cierre de recursos relajado: supabase-js deja conexiones abiertas con keep-alive. */
export function dbTest(name: string, run: (ownerId: string) => Promise<void>): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => run(await resetDatabase()),
  });
}
