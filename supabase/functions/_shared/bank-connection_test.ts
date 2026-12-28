import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.19";
import { bankConsentNotices, disconnectBank } from "./bank-connection.ts";
import { EnableBankingError } from "./enable-banking.ts";
import { describeRequests, fakeDb, withEnableBanking } from "./testing.ts";

const NOW = new Date("2026-10-22T10:00:00Z");
const ACTIVE = { session_id: "vigente", valid_until: "2027-04-01T00:00:00+00:00" };
const EXPIRED = { session_id: "caducada", valid_until: "2026-09-01T00:00:00+00:00" };

function savedSessions(rows: typeof ACTIVE[]) {
  return fakeDb((query) => query.includes("delete()") ? { error: null } : { data: rows, error: null });
}

Deno.test("desconectar cierra en Enable Banking las sesiones vigentes y borra todas las guardadas", async () => {
  const { db, queries } = savedSessions([ACTIVE, EXPIRED]);
  await withEnableBanking(() => new Response("{}"), async (requests) => {
    assertEquals(await disconnectBank(db, NOW), 1);
    assertEquals(describeRequests(requests), ["DELETE /sessions/vigente"]);
  });
  assertEquals(queries[1], ['from("bank_sessions")', "delete()", 'in("session_id", ["vigente","caducada"])']);
});

Deno.test("si Enable Banking falla no se borra nada, para poder repetir el comando", async () => {
  const { db, queries } = savedSessions([ACTIVE]);
  await withEnableBanking(() => new Response("{}", { status: 500 }), async () => {
    await assertRejects(() => disconnectBank(db, NOW), EnableBankingError);
  });
  assertEquals(queries.length, 1);
});

Deno.test("sin conexiones guardadas no llama a Enable Banking ni borra nada", async () => {
  const { db, queries } = savedSessions([]);
  await withEnableBanking(() => new Response("{}"), async (requests) => {
    assertEquals(await disconnectBank(db, NOW), 0);
    assertEquals(requests.length, 0);
  });
  assertEquals(queries.length, 1);
});

const consentDb = (rows: { valid_until: string }[]) => fakeDb(() => ({ data: rows[0] ?? null, error: null })).db;
const consentContext = (rows: { valid_until: string }[], now: string) => ({
  db: consentDb(rows),
  ownerId: "dueño",
  now: new Date(now),
  today: now.slice(0, 10),
});

Deno.test("avisa una semana antes de que caduque el permiso del banco", async () => {
  const [notice] = await bankConsentNotices(
    consentContext([{ valid_until: "2027-04-08T10:00:00+00:00" }], "2027-04-01T09:00:00Z"),
  );
  assertEquals(notice.key, "bank-consent:2027-04-08");
  assertEquals(notice.title, "El permiso del banco caduca el jueves 8 de abril");
  assertEquals(notice.topic, "explicit");
});

Deno.test("no avisa si faltan más de siete días", async () => {
  assertEquals(
    await bankConsentNotices(consentContext([{ valid_until: "2027-04-09T10:00:00+00:00" }], "2027-04-01T09:00:00Z")),
    [],
  );
});

Deno.test("el último día dice «hoy» y una conexión ya caducada no avisa", async () => {
  const [notice] = await bankConsentNotices(
    consentContext([{ valid_until: "2027-04-08T20:00:00+00:00" }], "2027-04-08T09:00:00Z"),
  );
  assertEquals(notice.title, "El permiso del banco caduca hoy");
  assertEquals(
    await bankConsentNotices(consentContext([{ valid_until: "2027-04-08T08:00:00+00:00" }], "2027-04-08T09:00:00Z")),
    [],
  );
});

Deno.test("sin conexión guardada no avisa de nada", async () => {
  assertEquals(await bankConsentNotices(consentContext([], "2027-04-01T09:00:00Z")), []);
});
