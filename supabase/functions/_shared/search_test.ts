import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1.0.19";
import {
  accentInsensitivePattern,
  parseMovementFilters,
  searchEverything,
  searchMovements,
  totalMovements,
} from "./search.ts";
import { fakeDb, withFakeFetch } from "./testing.ts";

const TODAY = "2026-10-28";
const params = (values: Record<string, string>) => new URLSearchParams(values);

Deno.test("el patrón ignora acentos y mayúsculas, y busca tal cual los caracteres especiales", () => {
  assertEquals(accentInsensitivePattern("Camión"), "[cç][aáàâäãå]m[iíìîï][oóòôöõ][nñ]");
  assertEquals(accentInsensitivePattern("camion"), accentInsensitivePattern("CAMIÓN"));
  assertEquals(accentInsensitivePattern("50%_off (1+1)."), "50%_[oóòôöõ]ff \\(1\\+1\\)\\.");
  const matcher = new RegExp(accentInsensitivePattern("camion"), "i");
  assertEquals(matcher.test("Camión de bomberos"), true);
  assertEquals(matcher.test("Camping"), false);
});

Deno.test("valida categoría, fechas y longitud del texto", () => {
  assertEquals(parseMovementFilters(params({ q: " café ", category: "Restaurantes", from: "2026-10-01", to: TODAY })), {
    text: "café",
    category: "Restaurantes",
    from: "2026-10-01",
    to: TODAY,
  });
  assertEquals(parseMovementFilters(params({})), { text: "", category: "", from: null, to: null });
  assertThrows(() => parseMovementFilters(params({ category: "Inventada" })), Error, "Categoría");
  assertThrows(() => parseMovementFilters(params({ from: "28/10/2026" })), Error, "desde");
  assertThrows(() => parseMovementFilters(params({ from: TODAY, to: "2026-10-01" })), Error, "posterior");
  assertThrows(() => parseMovementFilters(params({ from: "2024-01-01", to: TODAY })), Error, "dos años");
  assertThrows(() => parseMovementFilters(params({ q: "x".repeat(101) })), Error, "100");
});

Deno.test("filtra gastos e ingresos en la base de datos y los mezcla por fecha", async () => {
  const { db, queries } = fakeDb((query) =>
    query[0] === 'from("expenses")'
      ? { data: [{ id: 1, booking_date: "2026-10-20", description: "Café", amount: "2.50", category: "Restaurantes" }] }
      : { data: [{ id: 7, booking_date: "2026-10-25", description: "Bizum café", amount: "10" }] }
  );
  const found = await searchMovements(db, { text: "café", category: "", from: "2026-10-01", to: TODAY });
  assertEquals(found.map((movement) => [movement.kind, movement.amount, movement.category]), [
    ["income", 10, "Ingresos"],
    ["expense", 2.5, "Restaurantes"],
  ]);
  assertEquals(queries[0], [
    'from("expenses")',
    'select("id,booking_date,description,amount,category")',
    'filter("description", "imatch", "[cç][aáàâäãå]f[eéèêë]")',
    'is("duplicate_of", null)',
    'gte("booking_date", "2026-10-01")',
    'lte("booking_date", "2026-10-28")',
    'order("booking_date", {"ascending":false})',
    "limit(300)",
  ]);
});

Deno.test("con una categoría de gasto no salen ingresos, y con Ingresos no salen gastos", async () => {
  const { db, queries } = fakeDb(() => ({ data: [] }));
  await searchMovements(db, { text: "", category: "Ocio", from: null, to: null });
  assertEquals(queries.map((query) => query[0]), ['from("expenses")']);
  assertEquals(queries[0].includes('eq("category", "Ocio")'), true);
  const { db: incomesOnly, queries: incomeQueries } = fakeDb(() => ({ data: [] }));
  await searchMovements(incomesOnly, { text: "", category: "Ingresos", from: null, to: null });
  assertEquals(incomeQueries.map((query) => query[0]), ['from("incomes")']);
});

Deno.test("los totales suman todas las páginas del periodo, no solo los 300 más recientes", async () => {
  const expenseRows = Array.from({ length: 700 }, () => ({ amount: "0.10" }));
  const { db, queries } = fakeDb((query) => {
    const range = query.find((step) => step.startsWith("range("));
    const [start, end] = range!.slice(6, -1).split(", ").map(Number);
    return query[0] === 'from("expenses")'
      ? { data: expenseRows.slice(start, end + 1), count: expenseRows.length }
      : { data: [{ amount: "1000.5" }], count: 1 };
  });
  const totals = await totalMovements(db, { text: "", category: "", from: "2026-07-30", to: TODAY });
  assertEquals(totals, { expense_count: 700, income_count: 1, spent: 70, earned: 1000.5 });
  const expensePages = queries.filter((query) => query[0] === 'from("expenses")');
  assertEquals(expensePages.length, 2);
  assertEquals(expensePages[0].includes('gte("booking_date", "2026-07-30")'), true);
});

Deno.test("los totales respetan la categoría: Ingresos no suma gastos y una de gasto no suma ingresos", async () => {
  const { db, queries } = fakeDb(() => ({ data: [{ amount: 5 }], count: 1 }));
  assertEquals(await totalMovements(db, { text: "", category: "Ocio", from: null, to: null }), {
    expense_count: 1,
    income_count: 0,
    spent: 5,
    earned: 0,
  });
  assertEquals(queries.map((query) => query[0]), ['from("expenses")']);
  const { db: incomesOnly, queries: incomeQueries } = fakeDb(() => ({ data: [{ amount: 7 }], count: 1 }));
  assertEquals(await totalMovements(incomesOnly, { text: "", category: "Ingresos", from: null, to: null }), {
    expense_count: 0,
    income_count: 1,
    spent: 0,
    earned: 7,
  });
  assertEquals(incomeQueries.map((query) => query[0]), ['from("incomes")']);
});

Deno.test("la búsqueda global mira en todo y sin Google conectado no falla", async () => {
  const { db, queries } = fakeDb((query) =>
    query[0] === 'from("google_connections")'
      ? { data: null }
      : { data: query[0] === 'from("shopping_items")' ? [{ id: 1, text: "Leche" }] : [] }
  );
  const results = await searchEverything(db, "lec", TODAY);
  assertEquals(results.shopping, [{ id: 1, text: "Leche" }]);
  assertEquals(results.events, []);
  assertEquals(results.eventsProblem, undefined);
  const tables = queries.map((query) => query[0]);
  for (const table of ["reminders", "birthdays", "habits", "shopping_items", "notes", "expenses", "incomes"]) {
    assertEquals(tables.includes(`from("${table}")`), true, table);
  }
  await assertRejects(() => searchEverything(db, "a", TODAY), Error, "dos letras");
});

Deno.test("la búsqueda global solo ofrece recordatorios pendientes, los que muestra su sección", async () => {
  const { db, queries } = fakeDb((query) => query[0] === 'from("google_connections")' ? { data: null } : { data: [] });
  await searchEverything(db, "prueba", TODAY);
  const reminderQuery = queries.find((query) => query[0] === 'from("reminders")')!;
  assertEquals(reminderQuery.includes('is("sent_at", null)'), true);
  const shoppingQuery = queries.find((query) => query[0] === 'from("shopping_items")')!;
  assertEquals(shoppingQuery.some((step) => step.startsWith("is(")), false);
});

Deno.test("si Google falla, enseña lo demás y avisa", async () => {
  const { db } = fakeDb((query) =>
    query[0] === 'from("google_connections")' ? { data: { refresh_token: "r" } } : { data: [] }
  );
  const googleDown = () => new Response("caído", { status: 500 });
  await withFakeFetch({ GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "s" }, googleDown, async () => {
    const results = await searchEverything(db, "cena", TODAY);
    assertEquals(results.eventsProblem, "No he podido buscar en Google Calendar ahora mismo.");
    assertEquals(results.reminders, []);
  });
});

Deno.test("los eventos se buscan en Google con el texto", async () => {
  const { db } = fakeDb((query) =>
    query[0] === 'from("google_connections")' ? { data: { refresh_token: "r" } } : { data: [] }
  );
  const google = (request: Request) =>
    request.url.includes("oauth2") ? Response.json({ access_token: "a" }) : Response.json({ items: [] });
  await withFakeFetch({ GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "s" }, google, async (requests) => {
    await searchEverything(db, "dentista", TODAY);
    const calendar = new URL(requests.find((request) => request.url.includes("/events"))!.url);
    assertEquals(calendar.searchParams.get("q"), "dentista");
  });
});

Deno.test("buscar «pablo» encuentra su cumpleaños y no un evento que solo lo nombra en la descripción", async () => {
  const { db } = fakeDb((query) => {
    if (query[0] === 'from("google_connections")') return { data: { refresh_token: "r" } };
    if (query[0] === 'from("birthdays")') return { data: [{ id: 3, name: "Pablo Ruiz", month: 3, day: 12 }] };
    return { data: [] };
  });
  const google = (request: Request) =>
    request.url.includes("oauth2") ? Response.json({ access_token: "a" }) : Response.json({
      items: [
        { summary: "Formación con la agencia", description: "Con Pablo", start: { date: "2026-01-22" } },
        { summary: "Cena con Pablo", start: { date: "2026-01-23" } },
      ],
    });
  await withFakeFetch({ GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "s" }, google, async () => {
    const results = await searchEverything(db, "pablo", TODAY);
    assertEquals(results.birthdays, [{ id: 3, name: "Pablo Ruiz", month: 3, day: 12 }]);
    assertEquals(results.events.map((event) => event.title), ["Cena con Pablo"]);
  });
});
