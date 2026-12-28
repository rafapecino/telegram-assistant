import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.19";
import {
  addWatch,
  bestByCondition,
  bestOfEach,
  checkPriceWatches,
  comparePrices,
  extractOffers,
  formatOffers,
  isAlertDue,
  MAX_WATCHES,
  type Offer,
  openOfferLink,
  parsePricesRequest,
  priceAlert,
  type PriceWatch,
  rankOffers,
  refineQuery,
  selectMatching,
  storeLink,
  withoutCheapExtras,
} from "./prices.ts";
import { fakeDb, TELEGRAM_ENV, withFakeFetch } from "./testing.ts";

const NOW = new Date("2026-10-28T09:00:00Z");
const ENV = { SERPAPI_API_KEY: "clave-serp", GROQ_API_KEY: "g", ...TELEGRAM_ENV };
const CONSOLE: Offer = {
  title: "PlayStation 5 Slim Digital",
  price: 399,
  priceText: "399 €",
  source: "PcComponentes",
  url: "https://tienda.es/PcComponentes",
  rating: null,
  delivery: null,
  isSecondHand: false,
  pageToken: null,
};
/** Groq de prueba: la primera llamada precisa la búsqueda y la segunda elige las ofertas. */
const groq = (content: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });
const result = (title: string, price: number, source: string, link = `https://tienda.es/${source}`) => ({
  title,
  price: `${price} €`,
  extracted_price: price,
  source,
  link,
});
const PS5_RESULTS = {
  shopping_results: [
    result("PlayStation 5 Slim", 449, "MediaMarkt"),
    result("Mando DualSense", 59, "Amazon"),
    result("PlayStation 5 Slim Digital", 399, "PcComponentes"),
    result("PlayStation 5 Slim", 459, "MediaMarkt"),
    result("PlayStation 5 Pro", 799, "El Corte Inglés"),
    result("Trampa", 420, "Rara", "javascript:alert(1)"),
    result("PS5 como nueva", 300, "Wallapop"),
  ],
};
const watch = (values: Partial<PriceWatch>): PriceWatch => ({
  id: 1,
  query: "PS5",
  max_price: null,
  best_price: null,
  best_source: null,
  best_title: null,
  best_link: null,
  new_price: null,
  new_source: null,
  new_title: null,
  new_link: null,
  used_price: null,
  used_source: null,
  used_title: null,
  used_link: null,
  notified_price: null,
  checked_at: null,
  ...values,
});

Deno.test("se queda con ofertas con precio y enlace https, y marca las de segunda mano", () => {
  assertEquals(extractOffers(PS5_RESULTS).map((offer) => [offer.title, offer.isSecondHand]), [
    ["PlayStation 5 Slim", false],
    ["Mando DualSense", false],
    ["PlayStation 5 Slim Digital", false],
    ["PlayStation 5 Slim", false],
    ["PlayStation 5 Pro", false],
    ["PS5 como nueva", true],
  ]);
  assertEquals(extractOffers({}), []);
});

Deno.test("ordena de más barato a más caro, una oferta por tienda", () => {
  assertEquals(rankOffers(extractOffers(PS5_RESULTS)).map((offer) => [offer.source, offer.price]), [
    ["Amazon", 59],
    ["Wallapop", 300],
    ["PcComponentes", 399],
    ["MediaMarkt", 449],
    ["El Corte Inglés", 799],
  ]);
});

Deno.test("Groq precisa la búsqueda; si falla, se busca tal cual", async () => {
  await withFakeFetch(ENV, () => groq({ search_query: "consola PlayStation 5" }), async (requests) => {
    assertEquals(await refineQuery("PS5"), "consola PlayStation 5");
    assertEquals((await requests[0].json()).messages[1].content, "PS5");
  });
  await withFakeFetch(ENV, () => new Response("caído", { status: 503 }), async () => {
    assertEquals(await refineQuery("PS5"), "PS5");
  });
});

Deno.test("Groq elige las ofertas que son el producto; si falla, se quitan las muy baratas", async () => {
  const offers = extractOffers(PS5_RESULTS);
  await withFakeFetch(ENV, () => groq({ matches: [0, 2, 99, "x"] }), async (requests) => {
    assertEquals((await selectMatching("PS5", offers)).map((offer) => offer.price), [449, 399]);
    const sent = (await requests[0].json()).messages[1].content as string;
    assertEquals(sent.includes("1. Mando DualSense — 59 € — Amazon"), true);
  });
  await withFakeFetch(ENV, () => new Response("caído", { status: 503 }), async () => {
    assertEquals(
      (await selectMatching("PS5", offers)).map((offer) => offer.price),
      withoutCheapExtras(offers).map((offer) => offer.price),
    );
  });
});

Deno.test("busca en Google Shopping de España con la búsqueda precisada y mira antes cuántas quedan", async () => {
  const groqAnswers = [{ search_query: "consola PlayStation 5" }, { matches: [0, 2, 3, 4] }];
  const respond = (request: Request) => {
    if (request.url.includes("/account.json")) return Response.json({ total_searches_left: 120 });
    if (request.url.includes("groq")) return groq(groqAnswers.shift());
    return Response.json(PS5_RESULTS);
  };
  await withFakeFetch(ENV, respond, async (requests) => {
    const { offers, left, searchQuery } = await comparePrices(" PS5 ");
    assertEquals([offers.map((offer) => offer.source), left, searchQuery], [
      ["PcComponentes", "MediaMarkt", "El Corte Inglés"],
      119,
      "consola PlayStation 5",
    ]);
    const search = new URL(requests.find((request) => request.url.includes("search.json"))!.url);
    assertEquals(
      ["engine", "q", "gl", "hl", "google_domain"].map((name) => search.searchParams.get(name)),
      ["google_shopping", "consola PlayStation 5", "es", "es", "google.es"],
    );
  });
});

Deno.test("avisa al bajar del precio objetivo, y no repite hasta que baje más", () => {
  assertEquals(isAlertDue(watch({ max_price: 400 }), 399), true);
  assertEquals(isAlertDue(watch({ max_price: 400, notified_price: 399 }), 399), false);
  assertEquals(isAlertDue(watch({ max_price: 350 }), 399), false);
  assertEquals(priceAlert(watch({ max_price: 400 }), [CONSOLE]).startsWith("🏷️ «PS5» está a 399,00\u00a0€"), true);
});

Deno.test("sin precio objetivo, avisa si baja un 5 % o más", () => {
  assertEquals(isAlertDue(watch({ best_price: 449 }), 399), true);
  assertEquals(isAlertDue(watch({ best_price: 410 }), 399), false);
  assertEquals(isAlertDue(watch({}), 399), false);
  assertEquals(
    priceAlert(watch({ best_price: 449 }), [CONSOLE]).includes("ha bajado de 449,00\u00a0€ a 399,00\u00a0€"),
    true,
  );
});

Deno.test("la revisión diaria avisa por Telegram y guarda el mejor precio", async () => {
  const { db, queries } = fakeDb((query) =>
    query[1].startsWith("select(") ? { data: [watch({ max_price: 400 })] } : {}
  );
  const groqAnswers = [{ search_query: "consola PlayStation 5" }, { matches: [2, 4] }];
  const respond = (request: Request) => {
    if (request.url.includes("api.telegram.org")) return Response.json({ ok: true, result: { message_id: 1 } });
    if (request.url.includes("groq")) return groq(groqAnswers.shift());
    return Response.json(PS5_RESULTS);
  };
  await withFakeFetch(ENV, respond, async (requests) => {
    assertEquals(await checkPriceWatches(db, NOW), 1);
    assertEquals(requests.filter((request) => request.url.includes("api.telegram.org")).length, 1);
  });
  const update = queries.at(-1)!;
  assertEquals(update[1].includes('"best_price":399') && update[1].includes('"notified_price":399'), true);
});

Deno.test("como mucho vigila cinco productos", async () => {
  const full = Array.from({ length: MAX_WATCHES }, (_, index) => watch({ id: index, query: `Producto ${index}` }));
  const { db } = fakeDb(() => ({ data: full }));
  await assertRejects(() => addWatch(db, "PS5", 400), Error, "Ya vigilo 5 productos");
  await assertRejects(() => addWatch(db, "PS5", "gratis"), Error, "no es válido");
});

Deno.test("entiende buscar, vigilar con o sin precio, dejar de vigilar y ver la lista", () => {
  assertEquals(parsePricesRequest({ action: "search", query: "PS5" }), { kind: "prices_search", query: "PS5" });
  assertEquals(parsePricesRequest({ action: "watch", query: "PS5", max_price: 400 }), {
    kind: "prices_watch",
    query: "PS5",
    maxPrice: 400,
  });
  assertEquals(parsePricesRequest({ action: "watch", query: "PS5", max_price: null }), {
    kind: "prices_watch",
    query: "PS5",
    maxPrice: null,
  });
  assertEquals(parsePricesRequest({ action: "unwatch", query: "PS5" }), { kind: "prices_unwatch", query: "PS5" });
  assertEquals(parsePricesRequest({ action: "list" }), { kind: "prices_list" });
  assertEquals(parsePricesRequest({ action: "search", query: "" }).kind, "invalid");
});

Deno.test("sin resultados lo dice", () => {
  assertEquals(formatOffers("PS7", []), "No he encontrado precios de «PS7» en tiendas españolas.");
});

Deno.test("la respuesta de Telegram da la mejor nueva y la mejor de segunda mano, con su enlace", () => {
  const used = { ...CONSOLE, title: "PS5 usada", source: "Back Market", price: 300, url: "https://backmarket.es/ps5" };
  const text = formatOffers("PS5", [{ ...used, isSecondHand: true }, CONSOLE]);
  assertEquals(text.includes("Nueva: 399,00\u00a0€ en PcComponentes, PlayStation 5 Slim Digital"), true);
  assertEquals(text.includes("2ª mano: 300,00\u00a0€ en Back Market, PS5 usada\n  https://backmarket.es/ps5"), true);
  assertEquals(formatOffers("PS5", [CONSOLE]).includes("2ª mano: no he visto ninguna"), true);
});

Deno.test("Google Shopping marca la condición de lo usado o reacondicionado", () => {
  const [offer] = extractOffers({
    shopping_results: [{ ...result("PlayStation 5 Slim", 350, "eBay"), second_hand_condition: "refurbished" }],
  });
  assertEquals(offer.isSecondHand, true);
});

Deno.test("separa la mejor oferta nueva de la mejor de segunda mano", () => {
  const used = { ...CONSOLE, source: "Wallapop", price: 300, isSecondHand: true };
  assertEquals(bestByCondition([used, CONSOLE]), { fresh: CONSOLE, used });
  assertEquals(bestByCondition([CONSOLE]), { fresh: CONSOLE, used: null });
});

Deno.test("descarta los alquileres: su precio es la cuota de un mes", () => {
  const offers = extractOffers({
    shopping_results: [
      result("PlayStation 5 Slim Digital", 28.9, "Rentik"),
      result("Alquiler PS5 Slim", 19.9, "Consolas Ya"),
      result("PlayStation 5 Slim Digital", 399, "PcComponentes"),
    ],
  });
  assertEquals(offers.map((offer) => offer.source), ["PcComponentes"]);
});

Deno.test("sin enlace directo, enlaza a la búsqueda del producto en Google Shopping", () => {
  const [offer] = extractOffers({
    shopping_results: [{
      title: "PlayStation 5 Slim",
      extracted_price: 449,
      source: "MediaMarkt",
      product_link: "https://www.google.es/search?ibp=oshop&prds=productid:1",
      immersive_product_page_token: "token-1",
    }],
  });
  assertEquals(offer.url, "https://www.google.es/search?tbm=shop&q=PlayStation+5+Slim");
  assertEquals(offer.pageToken, "token-1");
});

Deno.test("el aviso da la mejor opción nueva y la mejor de segunda mano", () => {
  const used = { ...CONSOLE, title: "PS5 usada", source: "Wallapop", price: 300, isSecondHand: true };
  const pricier = { ...CONSOLE, source: "MediaMarkt", price: 449 };
  const choices = bestOfEach([used, CONSOLE, pricier]);
  assertEquals(choices.map((offer) => offer.source), ["Wallapop", "PcComponentes"]);
  const alert = priceAlert(watch({ max_price: 400 }), choices);
  assertEquals(alert.includes("2ª mano: 300,00\u00a0€ en Wallapop, PS5 usada"), true);
  assertEquals(alert.includes("Nueva: 399,00\u00a0€ en PcComponentes, PlayStation 5 Slim Digital"), true);
});

Deno.test("pide a SerpApi el enlace directo de la tienda; si falla, deja el de la búsqueda", async () => {
  const offer = { ...CONSOLE, pageToken: "token-1", url: "https://www.google.es/search?tbm=shop&q=PS5" };
  const stores = {
    product_results: {
      stores: [{ name: "Amazon", link: "https://amazon.es/ps5" }, {
        name: "PcComponentes",
        link: "https://pccomponentes.com/ps5",
      }],
    },
  };
  await withFakeFetch(ENV, () => Response.json(stores), async (requests) => {
    assertEquals(await storeLink(offer), "https://pccomponentes.com/ps5");
    assertEquals(new URL(requests[0].url).searchParams.get("engine"), "google_immersive_product");
  });
  await withFakeFetch(ENV, () => new Response("", { status: 500 }), async () => {
    assertEquals(await storeLink(offer), offer.url);
  });
  assertEquals(await storeLink(CONSOLE), CONSOLE.url);
});

Deno.test("el panel pide el enlace directo al pulsar «Ver tienda» y falla si no lo hay", async () => {
  const stores = { product_results: { stores: [{ name: "Otra", link: "https://otra.es/ps5", extracted_price: 399 }] } };
  await withFakeFetch(ENV, () => Response.json(stores), async (requests) => {
    // El nombre no coincide, pero el precio sí: es la tienda de la oferta.
    assertEquals(await openOfferLink("token-largo-1", "PcComponentes", "399"), { url: "https://otra.es/ps5" });
    assertEquals(requests.length, 1);
  });
  await withFakeFetch(ENV, () => Response.json({ product_results: { stores: [] } }), async () => {
    await assertRejects(() => openOfferLink("token-largo-1", "PcComponentes", 399), Error, "enlace directo");
  });
  await assertRejects(() => openOfferLink("x", "PcComponentes", 399), Error, "No tengo el enlace");
});

Deno.test("la revisión diaria guarda la mejor nueva y la mejor de segunda mano con su enlace directo", async () => {
  const { db, queries } = fakeDb((query) => query[1].startsWith("select(") ? { data: [watch({})] } : {});
  const results = {
    shopping_results: [
      { ...result("PlayStation 5 Slim", 449, "MediaMarkt"), immersive_product_page_token: "token-nueva" },
      {
        ...result("PlayStation 5 Slim", 380, "Back Market"),
        second_hand_condition: "refurbished",
        immersive_product_page_token: "token-usada",
      },
    ],
  };
  const groqAnswers = [{ search_query: "consola PlayStation 5" }, { matches: [0, 1] }];
  const respond = (request: Request) => {
    if (request.url.includes("groq")) return groq(groqAnswers.shift());
    const token = new URL(request.url).searchParams.get("page_token");
    if (token === "token-nueva") {
      return Response.json({
        product_results: { stores: [{ name: "MediaMarkt", link: "https://mediamarkt.es/ps5" }] },
      });
    }
    if (token === "token-usada") {
      return Response.json({
        product_results: { stores: [{ name: "Back Market", link: "https://backmarket.es/ps5" }] },
      });
    }
    return Response.json(results);
  };
  await withFakeFetch(ENV, respond, async () => {
    assertEquals(await checkPriceWatches(db, NOW), 0);
  });
  const update = queries.at(-1)![1];
  assertEquals(update.includes('"new_link":"https://mediamarkt.es/ps5"'), true);
  assertEquals(update.includes('"used_link":"https://backmarket.es/ps5"'), true);
  assertEquals(update.includes('"best_link":"https://backmarket.es/ps5"'), true);
});

Deno.test("si la mejor oferta sigue siendo la de ayer, reutiliza su enlace sin gastar otra búsqueda", async () => {
  const stored = watch({ new_source: "PcComponentes", new_link: "https://pccomponentes.com/ps5", new_price: 399 });
  const { db } = fakeDb((query) => query[1].startsWith("select(") ? { data: [stored] } : {});
  const groqAnswers = [{ search_query: "consola PlayStation 5" }, { matches: [2] }];
  const respond = (request: Request) =>
    request.url.includes("groq") ? groq(groqAnswers.shift()) : Response.json({
      shopping_results: [result("a", 1000, "x"), result("b", 1000, "y"), {
        ...result("PlayStation 5 Slim Digital", 399, "PcComponentes"),
        immersive_product_page_token: "token-1",
      }],
    });
  await withFakeFetch(ENV, respond, async (requests) => {
    await checkPriceWatches(db, NOW);
    assertEquals(requests.some((request) => request.url.includes("google_immersive_product")), false);
  });
});
