// Prueba del panel en un navegador de verdad (Chromium), con el backend simulado y datos inventados.
// Uso: npm run test:visual
import assert from 'node:assert/strict';
import {API_HOST, check, closeBrowser, DATA, openPanel, settledHeights, TODAY} from './panel-browser.mjs';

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

await check('la Agenda en Mes pinta un punto de color para los cumpleaños', async () => {
  const page = await openPanel('/?section=agenda');
  await page.getByRole('button', {name: 'Mes', exact: true}).click();
  const dot = page.locator('.agenda-dots i.birthday').first();
  await dot.waitFor({state: 'attached'});
  assert.notEqual(await dot.evaluate((element) => getComputedStyle(element).backgroundColor), 'rgba(0, 0, 0, 0)');
  await page.close();
});

await check('la Agenda en Semana ajusta el texto a su columna y titula la semana que cruza de año', async () => {
  const page = await openPanel('/?section=agenda', async () => ({
    ...DATA,
    birthdays: [{id: 1, name: 'Alejandro Fernández-Prueba', month: 12, day: 9, year: null}],
    habits: [{id: 1, name: 'Estudiar inglés avanzado', scheduled_days: [1, 2, 3, 4, 5, 6, 7], ask_time: '20:00:00', created_at: '2026-11-01T10:00:00Z'}],
  }));
  for (const width of [1280, 390]) {
    await page.setViewportSize({width, height: 900});
    await page.locator('.agenda-day.is-today').waitFor();
    // Un elemento que se sale de su día queda cortado: ninguno debe pasar del borde derecho de su columna.
    const spilled = await page.locator('.agenda-day').evaluateAll((days) => days.flatMap((day) => {
      const right = day.getBoundingClientRect().right;
      return [...day.querySelectorAll('.agenda-item, .agenda-item *')].filter((element) => element.getBoundingClientRect().right > right + 0.5).map((element) => element.textContent);
    }));
    assert.deepEqual(spilled, [], `${width} px`);
  }
  const next = page.getByRole('button', {name: 'Semana siguiente'});
  for (let week = 0; week < 3; week++) await next.click();
  assert.equal(await page.locator('.agenda-toolbar h3').textContent(), '28 dic – 3 ene');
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

/** Todos los textos distintos que tiene el título del Inicio desde que se llama hasta que se para (`stop`). */
const watchHeading = (page) => page.evaluate(() => {
  const seen = [];
  const note = () => { const text = document.querySelector('h1')?.innerText.trim() ?? ''; if (text && seen.at(-1) !== text) seen.push(text); };
  note();
  const timer = setInterval(note, 25);
  window.stopWatchingHeading = () => { clearInterval(timer); note(); return seen; };
});
const PLACEHOLDER_TEXT = 'Preparando tu saludo…';

await check('el título del Inicio espera a la frase y no cambia después de salir', async () => {
  const line = 'Petzi, otro lunes y tú tan fresco 😎';
  const page = await openPanel('/', async () => DATA, {greeting: () => new Promise((resolve) => setTimeout(() => resolve({text: line}), 1500))});
  await watchHeading(page);
  await page.getByRole('heading', {level: 1, name: line}).waitFor();
  await page.waitForTimeout(500);
  const texts = (await page.evaluate(() => window.stopWatchingHeading())).filter((text) => text !== PLACEHOLDER_TEXT);
  assert.deepEqual(texts, [line]);
  await page.close();
});

await check('si la frase tarda demasiado sale el saludo fijo y una respuesta tardía no lo cambia', async () => {
  const line = 'Petzi, esta llega tarde y no debe verse 🐢';
  const page = await openPanel('/', async () => DATA, {greeting: () => new Promise((resolve) => setTimeout(() => resolve({text: line}), 6000))});
  await watchHeading(page);
  await page.getByText('Tu día de hoy').waitFor();
  await page.waitForFunction((placeholder) => { const text = document.querySelector('h1')?.innerText.trim(); return text && text !== placeholder; }, PLACEHOLDER_TEXT, {timeout: 8000});
  await page.waitForTimeout(3000);
  const texts = (await page.evaluate(() => window.stopWatchingHeading())).filter((text) => text !== PLACEHOLDER_TEXT);
  assert.equal(texts.length, 1);
  assert.ok(!texts.includes(line));
  await page.close();
});

await check('mientras llega la frase hay un cursor parpadeando y no una página en blanco', async () => {
  const page = await openPanel('/', () => new Promise((resolve) => setTimeout(() => resolve(DATA), 1500)));
  assert.equal(await page.locator('.greeting-placeholder .typed-cursor.is-waiting').count(), 1);
  await page.locator('.greeting-placeholder').waitFor({state: 'detached'});
  assert.match(await page.getByRole('heading', {level: 1}).innerText(), /\S/);
  await page.close();
});

await check('la frase se escribe letra a letra sin mover nada y solo la primera vez', async () => {
  const line = 'Petzi, otro lunes y tú tan fresco, con la lista de cosas a medias y la cara de quien no tiene prisa 😎';
  const page = await openPanel('/', async () => DATA, {greeting: {text: line}});
  const title = page.getByRole('heading', {level: 1, name: line});
  await title.waitFor();
  // Con la frase entera en la página desde el principio (lo no escrito, transparente), escribir no cambia el alto ni empuja nada.
  // Se mide pasado un momento, cuando las tarjetas ya han acabado su animación de entrada (`rise-in`).
  await page.locator('.typed-cursor:not(.is-waiting)').waitFor({state: 'attached'});
  assert.ok((await page.locator('.typed-rest').innerText()).length > 0, 'al empezar queda texto sin escribir');
  await page.waitForTimeout(300);
  const midHeight = (await title.boundingBox()).height;
  const midCardTop = (await page.locator('.today-card').boundingBox()).y;
  assert.ok((await page.locator('.typed-rest').innerText()).length > 0, 'a mitad queda texto sin escribir');
  await page.locator('.typed-rest:empty').waitFor({state: 'attached'});
  assert.equal(await page.locator('.typed-cursor').count(), 0);
  assert.ok(Math.abs((await title.boundingBox()).height - midHeight) < 0.5);
  assert.ok(Math.abs((await page.locator('.today-card').boundingBox()).y - midCardTop) < 0.5);
  // Al volver a Inicio desde otra sección ya sale entera.
  await page.getByRole('link', {name: 'Agenda'}).first().click();
  await page.getByRole('heading', {level: 1, name: /Agenda/}).waitFor();
  await page.getByRole('link', {name: 'Inicio'}).first().click();
  await title.waitFor();
  assert.equal(await page.locator('.typed-cursor').count(), 0);
  assert.equal(await page.locator('.typed-rest').innerText(), '');
  await page.close();
});

await check('con «reducir movimiento» la frase sale entera, sin escribirse', async () => {
  const line = 'Petzi, la prisa es mala consejera y tú ya lo sabes 🐢';
  const page = await openPanel('/', async () => DATA, {greeting: {text: line}});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.reload();
  await page.getByRole('heading', {level: 1, name: line}).waitFor();
  assert.equal(await page.locator('.typed-cursor').count(), 0);
  assert.equal(await page.locator('.typed-rest').innerText(), '');
  await page.close();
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

await check('la palabra del día tiene su sección en Información y no sale en el Inicio', async () => {
  const word = {word: 'zascandil', meaning: 'Significado inventado para la prueba.', example: 'Frase inventada.'};
  const home = await openPanel('/', async () => DATA, {word_of_day: word});
  await home.locator('.nav-more summary', {hasText: 'Información'}).click();
  await home.getByRole('link', {name: 'Palabra del día'}).waitFor();
  assert.equal(await home.getByText('zascandil').count(), 0);
  await home.close();
  const page = await openPanel('/?section=palabra', async () => DATA, {word_of_day: word});
  await page.getByText('zascandil').waitFor();
  assert.ok((await page.locator('main').innerText()).includes('Significado inventado para la prueba.'));
  await page.setViewportSize({width: 390, height: 844});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.close();
});

await check('al volver tras 30 minutos fuera se abre Inicio', async () => {
  const setVisibility = (page, state) => page.evaluate((visibility) => {
    Object.defineProperty(document, 'visibilityState', {value: visibility, configurable: true});
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  const leaveFor = async (page, minutes) => {
    await setVisibility(page, 'hidden');
    await page.evaluate((ms) => localStorage.setItem('assistant.panel.last-seen.v1', String(Date.now() - ms)), minutes * 60_000);
    await setVisibility(page, 'visible');
  };
  const page = await openPanel('/?section=agenda');
  await page.getByRole('heading', {name: 'Agenda', level: 1}).waitFor();
  await leaveFor(page, 5);
  await page.waitForTimeout(200);
  assert.ok(page.url().includes('section=agenda'), 'tras 5 minutos no debe moverse');
  await leaveFor(page, 31);
  await page.waitForFunction(() => location.search.includes('section=inicio'));
  await page.getByRole('heading', {name: 'Agenda', level: 1}).waitFor({state: 'detached'});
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
  // Al abrirse, el diálogo sube 14 px en 0,3 s: medir dentro de ese rato daba un «cambio» que era solo la animación (107, 96…).
  await dialog.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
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
  await card.getByText('Saldo en cuenta').waitFor();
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
  await card.getByText('Saldo sin retenciones').waitFor();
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
  const sizes = await settledHeights(shortcuts.getByRole('button'));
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
      for (let step = 1; step <= 10; step++) { await touch('touchMove', [{x, y: y - distance * step / 10}]); await page.waitForTimeout(16); }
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
    // Hasta el final se llega con el mismo gesto: colocarlo desde JavaScript no equivale a que lo mueva una persona.
    const remaining = () => log.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop);
    for (let tries = 0; tries < 12 && await remaining() > 1; tries++) await scroll(60);
    const before = await pageTop();
    await scroll(100);
    const lowered = await pageTop();
    assert.ok(lowered > before + 50, `${name}: al final del chat, la página baja (de ${before} a ${lowered} px)`);
    for (let tries = 0; tries < 12 && await log.evaluate((element) => element.scrollTop) > 1; tries++) await scroll(-60);
    await scroll(-60);
    assert.ok(await pageTop() < lowered, `${name}: al principio del chat, la página sube`);
  }
  await page.close();
});

await check('Ajustes explica qué datos salen a Groq, SerpApi y Google, sin desbordar en el móvil', async () => {
  const page = await openPanel('/?section=ajustes', undefined, {connected_accounts: {google: {connected: false}, bank: []}, data_summary: []});
  await page.setViewportSize({width: 390, height: 800});
  const card = page.locator('section.card', {has: page.getByRole('heading', {name: 'Qué datos salen a servicios externos'})});
  await card.waitFor();
  for (const service of ['Groq', 'SerpApi', 'Google']) await card.locator('strong', {hasText: service}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.close();
});

await check('el selector «Hoy / Esta semana» de las tareas marca cuál está activo', async () => {
  const page = await openPanel('/?section=recordatorios');
  const background = (name) => page.getByRole('button', {name, exact: true}).evaluate((element) => getComputedStyle(element).backgroundColor);
  await page.getByRole('button', {name: 'Hoy', exact: true}).waitFor();
  const [today, week] = [await background('Hoy'), await background('Esta semana')];
  assert.notEqual(today, week, 'activo e inactivo se ven igual');
  await page.getByRole('button', {name: 'Esta semana', exact: true}).click();
  // Los botones funden el fondo: se espera a que termine para leer el color final.
  await page.waitForTimeout(600);
  assert.equal(await background('Esta semana'), today);
  assert.equal(await background('Hoy'), week);
  await page.close();
});

await check('un dato roto deja un aviso con «Reintentar» solo en su sección: el menú sigue y el error queda en la consola', async () => {
  // Una fecha que no lo es hace lanzar a Intl al pintar el recordatorio.
  let brokenData = {...DATA, reminders: [{id: 1, text: 'Recordatorio inventado', remind_at: 'no-es-una-fecha', repeat: null, advance_minutes: 0}]};
  const page = await openPanel('/?section=recordatorios', async () => brokenData);
  const consoleErrors = [];
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  const warning = page.getByRole('alert').filter({hasText: 'Algo ha fallado al mostrar'});
  await warning.waitFor();
  await page.getByRole('navigation', {name: 'Navegación principal'}).waitFor();
  // El título y el menú siguen en pie, y otra sección carga sin recargar la página.
  await page.getByRole('heading', {level: 1}).waitFor();
  await page.getByRole('link', {name: 'Finanzas'}).click();
  await page.getByText('Saldo en cuenta').or(page.getByText('Análisis de gastos')).first().waitFor();
  assert.equal(await warning.count(), 0, 'el aviso se queda al cambiar de sección');
  await page.getByRole('link', {name: 'Inicio'}).waitFor();
  // Con datos buenos, «Reintentar» vuelve a pedir y pinta la sección.
  await page.evaluate(() => { window.history.pushState({}, '', '/?section=recordatorios'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await warning.waitFor();
  brokenData = {...DATA, reminders: [{id: 1, text: 'Recordatorio inventado', remind_at: `${TODAY}T10:00:00Z`, repeat: null, advance_minutes: 0}]};
  await warning.getByRole('button', {name: 'Reintentar'}).click();
  await page.getByText('Recordatorio inventado').first().waitFor();
  assert.equal(await warning.count(), 0, 'el aviso sigue tras reintentar con datos buenos');
  assert.ok(consoleErrors.some((text) => text.includes('Error al pintar la sección')), 'el error no queda en la consola');
  await page.close();
});

await check('un error al guardar sale a la vista aunque se haya bajado en la página, no se vacía el formulario y se quita al cambiar de sección', async () => {
  const birthdays = Array.from({length: 25}, (_, index) => ({id: index + 1, name: `Persona ${index + 1}`, month: 6, day: 1 + index, year: null}));
  const page = await openPanel('/?section=cumpleanos', async () => ({...DATA, birthdays}));
  await page.route(/resource=birthdays/, (route) => route.request().method() === 'POST'
    ? route.fulfill({status: 400, json: {error: 'El 29 de febrero de 2023 no existe: ese año no fue bisiesto.'}})
    : route.fallback());
  await page.getByLabel('Nombre').fill('Alguien inventado');
  await page.getByLabel('Día').fill('29');
  await page.getByLabel('Mes').selectOption('2');
  await page.getByLabel('Año opcional').fill('2023');
  await page.evaluate(() => window.scrollTo(0, 220));
  await page.locator('form.stack-form button[type=submit]').click();
  const alert = page.getByRole('alert').filter({hasText: 'no fue bisiesto'});
  await alert.waitFor();
  const box = await alert.boundingBox();
  assert.ok(box.y >= 0 && box.y + box.height <= 900, `el aviso está fuera de la pantalla (y=${box.y})`);
  assert.equal(await page.getByLabel('Nombre').inputValue(), 'Alguien inventado', 'un guardado fallido no vacía el formulario');
  await page.locator('a.nav-item', {hasText: 'Agenda'}).click();
  await page.locator('.agenda-legend').waitFor();
  assert.equal(await page.getByRole('alert').filter({hasText: 'no fue bisiesto'}).count(), 0, 'el error sigue al cambiar de sección');
  await page.close();
});

await check('el botón de la cabecera oculta el menú lateral, se recuerda al recargar y Ctrl+B lo devuelve', async () => {
  const page = await openPanel('/');
  const sidebar = page.locator('aside.sidebar');
  await sidebar.waitFor();
  const widthWithMenu = await page.locator('.workspace').evaluate((element) => element.getBoundingClientRect().width);
  await page.getByRole('button', {name: 'Ocultar menú lateral'}).click();
  await sidebar.waitFor({state: 'hidden'});
  await page.waitForTimeout(500);
  assert.ok(await page.locator('.workspace').evaluate((element) => element.getBoundingClientRect().width) > widthWithMenu + 200, 'el contenido no gana el ancho del menú');
  assert.equal(await page.locator('.sky-background').evaluate((element) => getComputedStyle(element).left), '0px');
  await page.reload();
  await page.getByRole('button', {name: 'Mostrar menú lateral'}).waitFor();
  assert.equal(await sidebar.isVisible(), false, 'al recargar vuelve el menú');
  await page.keyboard.press('Control+b');
  await sidebar.waitFor({state: 'visible'});
  await page.getByRole('button', {name: 'Ocultar menú lateral'}).waitFor();
  await page.close();
});

await check('con Ctrl+B escribiendo en un campo no se oculta el menú', async () => {
  const page = await openPanel('/');
  await page.getByRole('button', {name: 'Escribe un mensaje…'}).or(page.getByPlaceholder('Escribe un mensaje…')).first().click();
  await page.keyboard.press('Control+b');
  assert.equal(await page.locator('aside.sidebar').isVisible(), true);
  await page.close();
});

await check('en un portátil bajo, desplegar un grupo no hace saltar el menú ni deja cortada la cabecera', async () => {
  const page = await openPanel('/');
  await page.setViewportSize({width: 1280, height: 720});
  const nav = page.locator('.sidebar nav');
  for (const group of ['Personal', 'Información']) {
    await nav.locator('summary', {hasText: group}).click();
    await page.waitForTimeout(600);
    const {scrollTop, summaryTop, summaryBottom, navTop, navBottom} = await nav.evaluate((element, name) => {
      const summary = [...element.querySelectorAll('summary')].find((candidate) => candidate.textContent === name).getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return {scrollTop: element.scrollTop, summaryTop: summary.top, summaryBottom: summary.bottom, navTop: box.top, navBottom: box.bottom};
    }, group);
    assert.ok(summaryTop >= navTop && summaryBottom <= navBottom, `${group}: la cabecera queda fuera del menú`);
    assert.ok(scrollTop < 5, `${group}: el menú se desplazó ${scrollTop}px aunque el grupo cabía`);
  }
  await page.close();
});

await closeBrowser();
