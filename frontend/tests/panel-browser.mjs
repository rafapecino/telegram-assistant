// El panel en Chromium con sesión iniciada, el backend simulado y datos inventados. Lo usan las pruebas *-visual.mjs, que
// pueden ejecutarse a la vez: cada una levanta su propio servidor.
import {rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

// Playwright no es dependencia del panel: se usa el que ya trae el entorno (no hay que instalarlo).
const {chromium} = createRequire(import.meta.url)('playwright');

export const API_HOST = 'http://supabase.test';
process.env.VITE_SUPABASE_URL = API_HOST;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'clave-de-prueba';

export const TODAY = '2026-12-09';
export const DATA = {
  expenses: [{id: 1, booking_date: '2026-12-03', amount: '7.40', description: 'EXPENDEDURIA 16', category: 'Otros', currency: 'EUR'}],
  incomes: [], budgets: [], reminders: [], shopping_items: [], habits: [], habit_checks: [], memory: {content: ''},
  birthdays: [{id: 1, name: 'Lucía Prueba', month: 12, day: 11, year: null}],
  weight_entries: [{id: 1, date: '2026-12-03', kg: '80.5'}],
  calendar: {connected: true, events: [{title: 'Reunión inventada', start: `${TODAY}T10:00:00Z`, date: TODAY}]},
  bank_connection: {connected: true}, weather: [{place: 'Madrid', days: [{date: TODAY, code: 1, min: 2, max: 12, description: 'Despejado'}]}],
  weather_alerts: [], debt_settlements: [], bank_balance: null, features: {shared_spaces: false},
};

// Lo que piden las secciones al abrirse, con la forma que espera cada una.
const OTHER_RESOURCES = {
  greeting: {text: 'Hola'}, finance_insights: {expenses: [], truncated: false}, life: {tasks: [], debts: [], goals: []},
  weekly_review: {text: ''}, word_of_day: {word: 'palabra', meaning: 'Significado de prueba.', example: 'Ejemplo de prueba.'},
  money_plan: {plan: {until: '2026-12-31', balance: null, items: [], income: 0, payments: 0, variable: null, reserves: 0, forecast: null, available: null, budgetLeft: null, purchase: null, notes: []}, planned: [], reserves: []},
  subscriptions: {active: [], cancelled: [], candidates: [], monthlyTotal: 0},
  documents: [], vehicle: {entries: [], months: [], consumption: null, odometer: null},
  expense_duplicates: {pairs: [], linked: [], days: 60}, quick_favorites: [],
  orders: [], deliveries: {notices: []}, email_import: {types: [], selected: [], candidates: []}, learning: {isLearning: false, kinds: [], patterns: []},
  day_plan: {date: TODAY, events: [], gaps: [], weather: null, sources: [{name: 'tu calendario', status: 'consultado a las 10:00', isAvailable: true}], places: [], margin: 10},
  movements: {items: [], totals: {expense_count: 0, income_count: 0, spent: 0, earned: 0}},
  rules: {rules: [], options: {categories: [], habits: [], stops: [], watches: []}},
};

const server = await createServer({root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'error', server: {port: 5199}, cacheDir: `node_modules/.vite-${process.pid}`});
await server.listen();
const {port} = server.httpServer.address();
// Sin WebGL: el cielo de fondo se dibujaría por software y las pruebas tardarían varias veces más.
const browser = await chromium.launch({args: ['--disable-3d-apis']});
let failed = false;

/** Para que `dashboard` responda con un error en vez de datos, desde la primera petición y sin carreras con la carga. */
export class RejectedDashboard {
  constructor(status, message) {
    this.status = status;
    this.message = message;
  }
}

/** El panel con sesión iniciada; `dashboard` decide cuándo y qué responde la carga inicial (datos o `RejectedDashboard`). */
export async function openPanel(path, dashboard = async () => DATA, responses = {}, storedSession = {}) {
  const page = await browser.newPage({viewport: {width: 1280, height: 900}, timezoneId: 'Europe/Madrid'});
  // Todo es local: si algo no sale en 10 segundos, no va a salir.
  page.setDefaultTimeout(10_000);
  await page.clock.install({time: new Date(`${TODAY}T09:00:00Z`)});
  await page.clock.resume();
  await page.addInitScript((changes) => localStorage.setItem('sb-supabase-auth-token', JSON.stringify({
    access_token: 'token-de-prueba', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800,
    user: {id: 'usuario-de-prueba', aud: 'authenticated', role: 'authenticated', email: 'prueba@example.invalid'},
    ...changes,
  })), storedSession);
  // Nada sale a internet: ni las fuentes, que además tardaban varios segundos por página.
  await page.route((url) => url.hostname !== 'localhost' && url.origin !== API_HOST, (route) => route.abort());
  await page.route(`${API_HOST}/**`, async (route) => {
    const url = new URL(route.request().url());
    const resource = url.searchParams.get('resource');
    if (resource === 'dashboard') {
      const data = await dashboard();
      if (data instanceof RejectedDashboard) return route.fulfill({status: data.status, json: {error: data.message}});
      return route.fulfill({json: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, {data: value}]))});
    }
    // Una respuesta puede ser una función (con retraso, por ejemplo) para probar lo que pasa mientras el servidor tarda.
    const answer = responses[resource] ?? OTHER_RESOURCES[resource] ?? [];
    return route.fulfill({json: typeof answer === 'function' ? await answer() : answer});
  });
  await page.goto(`http://localhost:${port}${path}`);
  return page;
}

/**
 * Alto de cada elemento una vez acabadas las animaciones de entrada de sus ancestros. Mientras `rise-in` mueve la tarjeta,
 * Chromium calcula el rectángulo con la matriz de la transformación en coma flotante y un botón de 44 px sale con 43,99997:
 * no es que mida menos, es redondeo de la medida. Sin la animación el valor es exacto y el mínimo de 44 px se sigue exigiendo entero.
 */
export const settledHeights = (locator) => locator.evaluateAll(async (elements) => {
  const animations = new Set(elements.flatMap((element) => {
    const ancestors = [];
    for (let node = element; node; node = node.parentElement) ancestors.push(node);
    return ancestors.flatMap((node) => node.getAnimations());
  }));
  // Las infinitas (adornos) nunca terminan; una cancelada ya no mueve nada, así que su rechazo no importa.
  await Promise.all([...animations].filter((animation) => animation.effect.getComputedTiming().iterations !== Infinity)
    .map((animation) => animation.finished.catch(() => {})));
  return elements.map((element) => element.getBoundingClientRect().height);
});

// VISUAL_SHARD=2/3 ejecuta solo una de cada tres pruebas: para repartirlas entre procesos.
const [shard, shardCount] = (process.env.VISUAL_SHARD ?? '1/1').split('/').map(Number);
let position = 0;

export async function check(name, run) {
  if (position++ % shardCount !== shard - 1) return;
  try {
    await run();
    console.log(`PASS: ${name}`);
  } catch (error) {
    failed = true;
    console.log(`FAIL: ${name}\n  ${error.message.split('\n')[0]}`);
  }
}

export async function closeBrowser() {
  await browser.close();
  await server.close();
  rmSync(new URL(`../node_modules/.vite-${process.pid}`, import.meta.url), {recursive: true, force: true});
  if (failed) process.exit(1);
}
