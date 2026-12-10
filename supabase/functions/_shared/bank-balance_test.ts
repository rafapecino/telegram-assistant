import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1.0.19";
import { loadBankBalance, pickAccountBalance, refreshBankBalances } from "./bank-balance.ts";
import type { BankBalance } from "./enable-banking.ts";
import { describeRequests, fakeDb, withEnableBanking } from "./testing.ts";

function balance(type: string, amount: string, currency = "EUR"): BankBalance {
  return { balance_type: type, balance_amount: { amount, currency } };
}

Deno.test("el saldo disponible descuenta las retenciones y el contable no", () => {
  assertEquals(
    pickAccountBalance([balance("CLBD", "120.00"), balance("ITBD", "114.30"), balance("ITAV", "109.00")]),
    { available: 109, booked: 114.3 },
  );
});

Deno.test("si el banco solo da el saldo del cierre, se usa ese", () => {
  assertEquals(pickAccountBalance([balance("CLAV", "50.10")]), { available: 50.1, booked: null });
});

Deno.test("sin ningún saldo conocido falla diciendo qué tipos llegaron", () => {
  assertThrows(() => pickAccountBalance([balance("PRCD", "1.00")]), Error, "tipos recibidos: PRCD");
});

Deno.test("un saldo en otra divisa falla en vez de enseñarse como euros", () => {
  assertThrows(() => pickAccountBalance([balance("ITAV", "1.00", "USD")]), Error, "USD");
});

const ACTIVE_SESSION = { session_id: "s", account_uids: ["account-1"], valid_until: "2027-01-01T00:00:00+00:00" };

Deno.test("guarda el saldo de cada cuenta conectada", async () => {
  const { db, queries } = fakeDb((query) =>
    query[0] === 'from("bank_sessions")' ? { data: ACTIVE_SESSION, error: null } : { error: null }
  );
  const now = new Date("2026-12-10T13:00:00Z");
  await withEnableBanking(
    () => Response.json({ balances: [balance("ITAV", "109.00"), balance("ITBD", "114.30")] }),
    async (requests) => {
      assertEquals(await refreshBankBalances(db, now), 1);
      assertEquals(describeRequests(requests), ["GET /accounts/account-1/balances"]);
    },
  );
  const insert = queries.find((query) => query[0] === 'from("bank_balances")' && query[1].startsWith("insert("));
  assertEquals(
    insert?.[1],
    'insert([{"account_uid":"account-1","available":109,"booked":114.3,"fetched_at":"2026-12-10T13:00:00.000Z"}])',
  );
});

Deno.test("apunta en el registro qué tipos de saldo da el banco, sin los importes", async () => {
  const { db } = fakeDb((query) =>
    query[0] === 'from("bank_sessions")' ? { data: ACTIVE_SESSION, error: null } : { error: null }
  );
  const logged: string[] = [];
  const originalLog = console.log;
  console.log = (message: string) => logged.push(message);
  try {
    await withEnableBanking(
      () => Response.json({ balances: [balance("ITBD", "114.30"), balance("FWAV", "109.00")] }),
      async () => {
        await refreshBankBalances(db, new Date("2026-12-10T13:00:00Z"));
      },
    );
  } finally {
    console.log = originalLog;
  }
  assertEquals(logged, ["Tipos de saldo del banco: ITBD, FWAV"]);
});

Deno.test("sin conexión vigente no pide nada al banco", async () => {
  const { db } = fakeDb(() => ({ data: null, error: null }));
  await withEnableBanking(() => Response.json({}), async (requests) => {
    assertEquals(await refreshBankBalances(db, new Date("2026-12-10T13:00:00Z")), 0);
    assertEquals(requests.length, 0);
  });
});

Deno.test("si el banco falla, no borra el saldo guardado", async () => {
  const { db, queries } = fakeDb((query) =>
    query[0] === 'from("bank_sessions")' ? { data: ACTIVE_SESSION, error: null } : { error: null }
  );
  await withEnableBanking(() => Response.json({ error: "X", message: "caído" }, { status: 500 }), async () => {
    await assertRejects(() => refreshBankBalances(db, new Date("2026-12-10T13:00:00Z")), Error, "500");
  });
  assertEquals(queries.some((query) => query[0] === 'from("bank_balances")'), false);
});

Deno.test("el panel recibe la suma de las cuentas y la hora de la consulta más antigua", async () => {
  const { db } = fakeDb(() => ({
    data: [
      { available: "100.00", booked: "104.30", fetched_at: "2026-12-10T13:00:00+00:00" },
      { available: "9.00", booked: "10.00", fetched_at: "2026-12-10T13:00:01+00:00" },
    ],
    error: null,
  }));
  assertEquals(await loadBankBalance(db), {
    available: 109,
    booked: 114.3,
    fetchedAt: "2026-12-10T13:00:00+00:00",
  });
});

Deno.test("sin consultas guardadas el panel no recibe saldo", async () => {
  assertEquals(await loadBankBalance(fakeDb(() => ({ data: [], error: null })).db), null);
});
