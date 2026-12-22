// Prueba del panel en un navegador de verdad (Chromium), con el backend simulado y datos inventados.
// Uso: npm run test:visual
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

// Playwright no es dependencia del panel: se usa el que ya trae el entorno (no hay que instalarlo).
const {chromium} = createRequire(import.meta.url)('playwright');

const API_HOST = 'http://supabase.test';
process.env.VITE_SUPABASE_URL = API_HOST;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'clave-de-prueba';

const TODAY = '2026-12-09';
const DATA = {
  expenses: [{id: 1, booking_date: '2026-12-03', amount: '7.40', description: 'EXPENDEDURIA 16', category: 'Otros', currency: 'EUR'}],
  incomes: [], budgets: [], reminders: [], shopping_items: [], habits: [], habit_checks: [], memory: {content: ''},
  birthdays: [{id: 1, name: 'Lucía Prueba', month: 12, day: 11, year: null}],
  weight_entries: [{id: 1, date: '2026-12-03', kg: '80.5'}],
  calendar: {connected: true, events: [{title: 'Reunión inventada', start: `${TODAY}T10:00:00Z`, date: TODAY}]},
  bank_connection: {connected: true}, weather: [{place: 'Madrid', days: [{date: TODAY, code: 1, min: 2, max: 12, description: 'Despejado'}]}],
  weather_alerts: [], debt_settlements: [], bank_balance: null,
};

// Lo que piden las secciones al abrirse, con la forma que espera cada una.
const OTHER_RESOURCES = {
  greeting: {text: 'Hola'}, finance_insights: {expenses: [], truncated: false}, life: {tasks: [], debts: [], goals: []},
  weekly_review: {text: ''},
};

const server = await createServer({root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'error', server: {port: 5199, strictPort: true}});
await server.listen();
const browser = await chromium.launch();
let failed = false;

/** El panel con sesión iniciada; `dashboard` decide cuándo y qué responde la carga inicial. */
async function openPanel(path, dashboard = async () => DATA, responses = {}) {
  const page = await browser.newPage({viewport: {width: 1280, height: 900}, timezoneId: 'Europe/Madrid'});
  await page.clock.install({time: new Date(`${TODAY}T09:00:00Z`)});
  await page.clock.resume();
  await page.addInitScript(() => localStorage.setItem('sb-supabase-auth-token', JSON.stringify({
    access_token: 'token-de-prueba', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800,
    user: {id: 'usuario-de-prueba', aud: 'authenticated', role: 'authenticated', email: 'prueba@example.invalid'},
  })));
  await page.route(`${API_HOST}/**`, async (route) => {
    const url = new URL(route.request().url());
    const resource = url.searchParams.get('resource');
    if (resource === 'dashboard') {
      const data = await dashboard();
      return route.fulfill({json: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, {data: value}]))});
    }
    return route.fulfill({json: responses[resource] ?? OTHER_RESOURCES[resource] ?? []});
  });
  await page.goto(`http://localhost:5199${path}`);
  return page;
}

async function check(name, run) {
  try {
    await run();
    console.log(`PASS: ${name}`);
  } catch (error) {
    failed = true;
    console.log(`FAIL: ${name}\n  ${error.message.split('\n')[0]}`);
  }
}

await check('Tiempo enseña «Cargando…» y no un error mientras llega la previsión', async () => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const page = await openPanel('/?section=tiempo', () => pending.then(() => DATA));
  await page.getByText('Previsión de los próximos 7 días').waitFor();
  await page.waitForTimeout(300);
  const text = await page.locator('main').innerText();
  assert.ok(!text.includes('No he podido consultar'), 'sale el error mientras carga');
  assert.ok(text.includes('Cargando'), 'no dice que está cargando');
  release();
  await page.getByText('Despejado').waitFor();
  await page.close();
});

await check('la fecha de la cabecera solo lleva mayúscula al principio', async () => {
  const page = await openPanel('/?section=tiempo');
  assert.equal(await page.locator('.today').innerText(), 'Miércoles, 9 de diciembre de 2026');
  await page.close();
});

await check('con 90 días, la gráfica, la carga y el filtro «Desde» empiezan el mismo día', async () => {
  const page = await openPanel('/?section=finanzas');
  const request = page.waitForRequest((r) => r.url().includes('resource=dashboard') && r.url().includes('from=2026-09-11'));
  await page.getByRole('button', {name: '90 días'}).click();
  await request;
  assert.match(await page.locator('.bar-slot').first().getAttribute('title'), /^11 de septiembre de 2026 – /);
  assert.equal(await page.getByLabel('Desde').inputValue(), '2026-09-11');
  await page.close();
});

await check('la Agenda enseña los cumpleaños en Semana y en Mes, con su entrada en la leyenda', async () => {
  const page = await openPanel('/?section=agenda');
  await page.locator('.agenda-legend').getByText('Cumpleaños').waitFor();
  await page.locator('.agenda-item.birthday', {hasText: 'Lucía Prueba'}).waitFor();
  await page.getByRole('button', {name: 'Mes', exact: true}).click();
  await page.locator('.agenda-chip.birthday').first().waitFor();
  await page.close();
});

await check('la Agenda distingue los días señalados de los eventos', async () => {
  const withHoliday = {connected: true, events: [
    {title: 'La Inmaculada (festivo)', start: null, date: '2026-12-08', isSpecialDay: true}, ...DATA.calendar.events,
  ]};
  const page = await openPanel('/?section=agenda', async () => DATA, {calendar: withHoliday});
  await page.locator('.agenda-item.special', {hasText: 'La Inmaculada (festivo)'}).waitFor();
  await page.locator('.agenda-item.event', {hasText: 'Reunión inventada'}).waitFor();
  await page.close();
});

await check('el Inicio enseña la noticia principal y, si no hay ninguna, no deja un hueco', async () => {
  const story = {title: 'Acme presenta Zafiro 5', url: 'https://noticias.example/1', source: 'Medio', publishedAt: `${TODAY}T07:00:00Z`, summary: 'Resumen inventado.'};
  const page = await openPanel('/', async () => DATA, {top_story: story});
  const link = page.locator('.top-story a', {hasText: story.title});
  await link.waitFor();
  assert.equal(await link.getAttribute('href'), story.url);
  await page.locator('.top-story').getByRole('button', {name: /Más noticias/}).click();
  await page.getByRole('heading', {level: 1, name: 'Noticias'}).waitFor();
  await page.close();
  const empty = await openPanel('/');
  await empty.getByText('Tu día de hoy').waitFor();
  assert.equal(await empty.locator('.top-story').count(), 0);
  await empty.close();
});

await check('el título del Inicio es la frase del asistente y, si falla, el saludo fijo', async () => {
  const line = 'Petzi, la guitarra no se toca sola, pero el turrón sí se come solo 🎄';
  const page = await openPanel('/', async () => DATA, {greeting: {text: line}});
  await page.getByRole('heading', {level: 1, name: line}).waitFor();
  await page.setViewportSize({width: 390, height: 844});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.close();
  const failing = await openPanel('/', async () => DATA, {greeting: {}});
  await failing.getByText('Tu día de hoy').waitFor();
  assert.match(await failing.getByRole('heading', {level: 1}).innerText(), /\S/);
  await failing.close();
});

await check('en el Inicio, la noticia de IA va antes que la curiosidad del día', async () => {
  const page = await openPanel('/', async () => DATA, {
    top_story: {title: 'Acme presenta Zafiro 5', url: 'https://noticias.example/1', source: 'Medio', publishedAt: `${TODAY}T07:00:00Z`, summary: ''},
    curiosity: {year: 1900, text: 'Hecho inventado.', url: 'https://es.wikipedia.org'},
  });
  const story = await page.locator('.top-story').boundingBox();
  const curiosity = await page.locator('.curiosity-card').boundingBox();
  assert.ok(story.y < curiosity.y);
  await page.close();
});

await check('«Añadir…» ya no tiene la pestaña Nota', async () => {
  const page = await openPanel('/?section=recordatorios');
  await page.getByRole('button', {name: /Añadir/}).first().click();
  const types = page.getByRole('group', {name: 'Qué quieres añadir'});
  await types.getByRole('button', {name: 'Recordatorio'}).waitFor();
  assert.equal(await types.getByRole('button', {name: 'Nota'}).count(), 0);
  await page.close();
});

await check('«Tareas sin hora» sale una sola vez en Recordatorios', async () => {
  const page = await openPanel('/?section=recordatorios');
  await page.getByRole('group', {name: 'Periodo de tareas'}).waitFor();
  assert.equal(await page.getByText('Tareas sin hora', {exact: true}).count(), 1);
  await page.close();
});

await check('Peso y Finanzas enseñan las fechas en español, no en ISO', async () => {
  for (const [path, text] of [['/?section=peso', '3 de diciembre de 2026'], ['/?section=finanzas', '3 de diciembre de 2026']]) {
    const page = await openPanel(path);
    await page.locator('main').getByText(text).first().waitFor();
    assert.ok(!(await page.locator('main').innerText()).includes('2026-12-03'), `${path} todavía enseña 2026-12-03`);
    await page.close();
  }
});

await check('«Añadir…» no se mueve en vertical al cambiar de pestaña', async () => {
  const page = await openPanel('/?section=recordatorios');
  await page.getByRole('button', {name: /Añadir/}).first().click();
  const dialog = page.locator('dialog[open]');
  const types = page.getByRole('group', {name: 'Qué quieres añadir'});
  const tops = [];
  for (const name of ['Recordatorio', 'Hábito', 'Gasto', 'Evento']) {
    await types.getByRole('button', {name}).click();
    tops.push(Math.round((await dialog.boundingBox()).y));
  }
  assert.deepEqual(new Set(tops).size, 1, `la parte de arriba cambia: ${tops.join(', ')}`);
  // Anclado arriba, no debe salirse por abajo ni en un móvil.
  await page.setViewportSize({width: 390, height: 700});
  const box = await dialog.boundingBox();
  assert.ok(box.y >= 0 && box.y + box.height <= 700, `se sale de la pantalla: ${box.y} + ${box.height}`);
  await page.close();
});

await check('Finanzas y el Inicio enseñan el saldo que da el banco, no la suma de movimientos', async () => {
  const withBalance = async () => ({...DATA, bank_balance: {available: 109, booked: 114.3, fetchedAt: `${TODAY}T13:00:00Z`}});
  const finances = await openPanel('/?section=finanzas', withBalance);
  const tile = finances.locator('.account-balance');
  await tile.waitFor();
  const text = (await tile.innerText()).replaceAll('\u00a0', ' ');
  assert.match(text, /Saldo en cuenta/);
  assert.match(text, /109,00 €/);
  assert.match(text, /Sin retenciones: 114,30 €/);
  assert.match(text, /14:00/);
  await finances.close();
  const home = await openPanel('/', withBalance);
  const card = home.locator('.overview-metrics').getByRole('link', {name: /Finanzas/});
  await card.waitFor();
  assert.match((await card.innerText()).replaceAll('\u00a0', ' '), /109,00 €\s+Saldo en cuenta/);
  await home.close();
});

await check('si el banco solo da el saldo sin retenciones, la tarjeta lo dice', async () => {
  const onlyBooked = async () => ({...DATA, bank_balance: {available: null, booked: 114.3, fetchedAt: `${TODAY}T13:00:00Z`}});
  const finances = await openPanel('/?section=finanzas', onlyBooked);
  const tile = finances.locator('.account-balance');
  await tile.waitFor();
  assert.match((await tile.innerText()).replaceAll('\u00a0', ' '), /^Saldo sin retenciones\s+114,30 €/);
  await finances.close();
  const home = await openPanel('/', onlyBooked);
  const card = home.locator('.overview-metrics').getByRole('link', {name: /Finanzas/});
  await card.waitFor();
  assert.match((await card.innerText()).replaceAll('\u00a0', ' '), /114,30 €\s+Saldo sin retenciones/);
  await home.close();
});

const MEDICAL_NOTES = 'Ir en ayunas de 4 a 6 horas\nLlevar la primera orina de la mañana\nLlevar las gafas';

await check('los recordatorios con hora van antes que las tareas sin hora y enseñan sus indicaciones', async () => {
  const withReminder = async () => ({...DATA, reminders: [{id: 1, text: 'Cita médica', notes: MEDICAL_NOTES,
    remind_at: '2026-12-15T07:30:00Z', repeat: null, sent_at: null, advance_minutes: 1440}]});
  const page = await openPanel('/?section=recordatorios', withReminder);
  const reminders = page.getByRole('heading', {name: 'Tus recordatorios'});
  const tasks = page.getByRole('heading', {name: 'Tareas sin hora'});
  await reminders.waitFor();
  await tasks.waitFor();
  assert.ok((await reminders.boundingBox()).y < (await tasks.boundingBox()).y, 'las tareas sin hora siguen encima');
  await page.getByText('Llevar la primera orina de la mañana', {exact: false}).waitFor();
  await page.close();
});

await check('la propuesta del chat enseña las indicaciones del recordatorio y se pueden corregir', async () => {
  const proposal = {resource: 'reminders', values: {text: 'Cita médica', notes: MEDICAL_NOTES, local_datetime: '2026-12-15T08:30'}};
  const page = await openPanel('/', undefined, {chat_draft: {proposal}});
  const input = page.getByPlaceholder('Escribe un mensaje…');
  await input.fill('Recuérdame la cita médica del martes a las 8:30, en ayunas y con gafas');
  await input.press('Enter');
  const confirm = page.getByRole('group', {name: '¿Guardo este recordatorio?'});
  await confirm.getByText('Llevar las gafas', {exact: false}).waitFor();
  await confirm.getByRole('button', {name: 'Corregir'}).click();
  assert.equal(await page.locator('dialog[open] textarea[name="notes"]').inputValue(), MEDICAL_NOTES);
  await page.close();
});

await check('en el móvil, dentro de una sección, el botón de arriba abre el menú y no hay barra abajo', async () => {
  const page = await openPanel('/?section=compra');
  await page.setViewportSize({width: 390, height: 844});
  await page.getByRole('button', {name: 'Abrir menú'}).click();
  assert.equal((await page.locator('aside.sidebar.open [aria-current="page"]').innerText()).trim(), 'Lista de la compra');
  assert.equal(await page.getByRole('navigation', {name: 'Accesos rápidos'}).count(), 0);
  await page.close();
});

await check('cada semana pide los días en vez de la fecha y la lista lo dice en español', async () => {
  const sent = [];
  const reminder = {id: 7, text: 'Cerrar el TR', notes: null, remind_at: '2026-12-11T11:00:00Z', repeat: 'weekly',
    repeat_weekdays: [5], sent_at: null, advance_minutes: 30};
  const page = await openPanel('/?section=recordatorios', async () => ({...DATA, reminders: sent.length ? [reminder] : []}));
  await page.route(`${API_HOST}/**`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    sent.push(route.request().postDataJSON());
    return route.fulfill({json: {ok: true}});
  });
  await page.getByLabel('Texto del recordatorio').fill('Cerrar el TR');
  await page.getByLabel('Repetición').selectOption('weekly');
  assert.equal(await page.getByLabel('Fecha', {exact: true}).count(), 0);
  // Por defecto marca el día de la fecha propuesta (miércoles 9); se cambia a solo el viernes.
  const days = page.getByRole('group', {name: 'Días de la semana en que avisa'});
  await days.getByRole('button', {name: 'miércoles'}).click();
  await days.getByRole('button', {name: 'viernes'}).click();
  await page.getByRole('button', {name: 'Crear recordatorio'}).click();
  await page.getByText('cada viernes').waitFor();
  assert.equal(sent[0].repeat, 'weekly');
  assert.deepEqual(sent[0].repeat_weekdays, [5]);
  assert.equal(sent[0].local_datetime.slice(0, 10), TODAY);
  await page.close();
});

await check('en el móvil, los resúmenes rápidos son botones táctiles que se deslizan y el resumen se lee desde arriba', async () => {
  const summary = ['🗓️ Próxima semana: del lunes, 14 de diciembre al domingo, 20 de diciembre', '',
    ...Array.from({length: 30}, (_, i) => `• Evento inventado ${i + 1}`)].join('\n');
  let messages = [];
  const sent = [];
  const page = await openPanel('/');
  await page.setViewportSize({width: 390, height: 844});
  await page.route(`${API_HOST}/**`, async (route) => {
    const resource = new URL(route.request().url()).searchParams.get('resource');
    if (resource === 'chat_messages') return route.fulfill({json: messages});
    if (resource !== 'chat') return route.fallback();
    sent.push(route.request().postDataJSON());
    messages = [{role: 'user', text: 'Resumen de la próxima semana'}, {role: 'assistant', text: summary}];
    return route.fulfill({json: {text: summary}});
  });
  const shortcuts = page.getByRole('group', {name: 'Resúmenes rápidos'});
  const sizes = await shortcuts.getByRole('button').evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().height));
  assert.equal(sizes.length, 5);
  assert.ok(sizes.every((height) => height >= 44), `botones de ${sizes.join(', ')} px`);
  // No caben todos: la fila se desliza en vez de romper la página en horizontal.
  assert.ok(await shortcuts.evaluate((row) => row.scrollWidth > row.clientWidth));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await shortcuts.getByRole('button', {name: 'Próxima semana'}).click();
  const title = page.getByText('🗓️ Próxima semana', {exact: false});
  await title.waitFor();
  assert.deepEqual(sent, [{shortcut: 'next_week'}]);
  // El historial crece y enseña el principio del resumen, no su última línea.
  const isTitleVisible = await page.locator('.chat-log').evaluate((log) => {
    const bubble = log.lastElementChild.getBoundingClientRect(), box = log.getBoundingClientRect();
    return bubble.top >= box.top - 1 && bubble.top < box.bottom && box.height > 300;
  });
  assert.equal(isTitleVisible, true);
  await page.close();
});

await check('el scroll del chat pasa a la página al llegar a su final o a su principio, con el dedo y con la rueda', async () => {
  const messages = Array.from({length: 12}, (_, i) => ({role: i % 2 ? 'assistant' : 'user', text: `Mensaje inventado ${i + 1}`}));
  const page = await openPanel('/', async () => DATA, {chat_messages: messages});
  await page.setViewportSize({width: 390, height: 700});
  await page.getByText('Mensaje inventado 12').waitFor();
  const log = page.locator('.chat-log');
  const cdp = await page.context().newCDPSession(page);
  const pageTop = () => page.evaluate(() => window.scrollY);
  const box = async () => {
    const {x, y, width, height} = await log.boundingBox();
    return {x: Math.round(x + width / 2), y: Math.round(y + height / 2)};
  };
  // `distance` positiva baja por el contenido, como la rueda.
  const gestures = {
    dedo: async (distance) => {
      const {x, y} = await box();
      const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints});
      await touch('touchStart', [{x, y}]);
      for (let step = 1; step <= 10; step++) await touch('touchMove', [{x, y: y - distance * step / 10}]);
      await touch('touchEnd', []);
      await page.waitForTimeout(400);
    },
    rueda: async (distance) => { const {x, y} = await box(); await page.mouse.move(x, y); await page.mouse.wheel(0, distance); await page.waitForTimeout(400); },
  };
  for (const [name, scroll] of Object.entries(gestures)) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await log.evaluate((element) => { element.scrollTop = 100; });
    await scroll(40);
    assert.equal(await pageTop(), 0, `${name}: a mitad del chat, la página no se mueve`);
    assert.ok(await log.evaluate((element) => element.scrollTop) > 100, `${name}: a mitad del chat se mueve el chat`);
    await log.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await page.waitForTimeout(400);
    await scroll(100);
    const lowered = await pageTop();
    assert.ok(lowered > 50, `${name}: al final del chat, la página baja (${lowered} px)`);
    await log.evaluate((element) => { element.scrollTop = 0; });
    await page.waitForTimeout(400);
    await scroll(-60);
    assert.ok(await pageTop() < lowered, `${name}: al principio del chat, la página sube`);
  }
  await page.close();
});

await browser.close();
await server.close();
if (failed) process.exit(1);
