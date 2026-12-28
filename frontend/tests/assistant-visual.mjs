// Historial del chat, Inicio y avisos del asistente en un navegador de verdad, con datos inventados.
// Uso: npm run test:visual
import assert from 'node:assert/strict';
import {API_HOST, check, closeBrowser, DATA, openPanel, settledHeights, TODAY} from './panel-browser.mjs';

await check('el chat pliega los días anteriores y deja a la vista la pregunta que aún se puede contestar', async () => {
  const buttons = (date) => [[{text: '✅ Sí', callback_data: `habit:yes:2:${date}`}, {text: '❌ No', callback_data: `habit:no:2:${date}`}]];
  const page = await openPanel('/', undefined, {chat_messages: [
    {role: 'assistant', text: 'Pregunta vieja sin contestar', created_at: '2026-12-06T18:00:00Z'},
    {role: 'assistant', text: '¿Has hecho «Correr» hoy, martes 8 de diciembre?', buttons: buttons('2026-12-08'), created_at: '2026-12-08T18:00:00Z'},
  ]});
  await page.setViewportSize({width: 360, height: 780});
  await page.getByRole('button', {name: '✅ Sí'}).waitFor();
  assert.equal(await page.getByText('Pregunta vieja sin contestar').isVisible(), false);
  await page.getByText('Días anteriores · 1 mensaje').click();
  assert.equal(await page.getByText('Pregunta vieja sin contestar').isVisible(), true);
  await page.getByText('domingo, 6 de diciembre').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.close();
});

const attentionItem = (key, title, changes = {}) => ({key, title, reason: 'Pendiente desde el domingo 6 de diciembre.', sources: ['tus tareas'], priority: 60,
  section: 'reminders', actionLabel: 'Hecho', canAnswerNo: false, canMute: false, ...changes});
const home = (items, changes = {}) => ({items, hiddenCount: 0, tasks: [], hasFailures: false, ...changes});
const LONG_TITLE = 'Llamar al administrador de la finca para preguntar por la derrama del ascensor';
const postsTo = (page, resource) => {
  const posts = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes(`resource=${resource}`)) posts.push(request.postDataJSON());
  });
  return posts;
};
const fitsWidth = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** El chat simulado: `answers` dice qué responde a cada envío (un código de error o la respuesta) y se apunta cada POST. */
async function openChat(answers, stored = []) {
  let messages = stored;
  const sent = [];
  const page = await openPanel('/');
  await page.route(`${API_HOST}/**`, async (route) => {
    const resource = new URL(route.request().url()).searchParams.get('resource');
    if (resource === 'chat_messages') return route.fulfill({json: messages});
    if (resource !== 'chat') return route.fallback();
    const body = route.request().postDataJSON();
    sent.push(body);
    const answer = answers.shift();
    if (answer === 'network') return route.abort('connectionreset');
    if (typeof answer === 'number') return route.fulfill({status: answer, json: {error: 'No se pudo completar la operación. Inténtalo de nuevo.'}});
    messages = [...messages, {role: 'user', text: body.message, request_id: body.request_id}, {role: 'assistant', text: answer}];
    return route.fulfill({json: {text: answer}});
  });
  return {page, sent, saved: () => messages};
}
const sendChat = async (page, text) => {
  await page.locator('#chat-input').fill(text);
  await page.getByRole('button', {name: 'Enviar mensaje'}).click();
};

await check('un mensaje del chat que falla se queda en pantalla y «Reintentar» lo envía con el mismo identificador', async () => {
  const {page, sent} = await openChat([500, 'Has gastado 7,40 € este mes.']);
  await sendChat(page, '¿Cuánto he gastado este mes?');
  await page.getByText('No se ha podido enviar. No se pudo completar la operación.').waitFor();
  assert.equal(await page.getByText('¿Cuánto he gastado este mes?').isVisible(), true);
  await page.getByRole('button', {name: 'Reintentar'}).click();
  await page.getByText('Has gastado 7,40 € este mes.').waitFor();
  assert.equal(await page.getByText('No se ha podido enviar').count(), 0);
  assert.equal(await page.getByText('¿Cuánto he gastado este mes?').count(), 1);
  assert.equal(sent.length, 2);
  assert.ok(sent[0].request_id);
  assert.deepEqual(sent[1], sent[0]);
  await page.close();
});

await check('un mensaje fallido sobrevive a recargar la página y se puede reintentar o descartar', async () => {
  const {page, sent} = await openChat(['network', 'Tu próximo cumpleaños es el de Lucía.']);
  await sendChat(page, '¿Cuándo es el próximo cumpleaños?');
  await page.getByText('No se ha podido enviar.').waitFor();
  await page.reload();
  await page.getByText('¿Cuándo es el próximo cumpleaños?').waitFor();
  await page.getByRole('button', {name: 'Reintentar'}).click();
  await page.getByText('Tu próximo cumpleaños es el de Lucía.').waitFor();
  assert.equal(sent[1].request_id, sent[0].request_id);
  await page.reload();
  await page.getByText('Tu próximo cumpleaños es el de Lucía.').waitFor();
  assert.equal(await page.getByText('No se ha podido enviar').count(), 0);

  const second = await openChat([500]);
  await sendChat(second.page, 'Otra pregunta');
  await second.page.getByRole('button', {name: 'Descartar'}).click();
  assert.equal(await second.page.getByText('Otra pregunta').count(), 0);
  await second.page.reload();
  assert.equal(await second.page.getByText('Otra pregunta').count(), 0);
  await Promise.all([page.close(), second.page.close()]);
});

await check('si el servidor sí guardó el mensaje aunque la respuesta se perdiera, no queda un duplicado pendiente', async () => {
  const requestId = '3f2b8c1e-5d4a-4c7b-9e1f-0a1b2c3d4e5f';
  const {page} = await openChat([], [{role: 'user', text: 'Apunta leche', request_id: requestId}, {role: 'assistant', text: 'Apuntado.'}]);
  await page.evaluate((id) => sessionStorage.setItem('assistant-chat-outgoing', JSON.stringify([
    {requestId: id, text: 'Apunta leche', status: 'sending', canRetry: true}])), requestId);
  await page.reload();
  await page.getByText('Apuntado.').waitFor();
  assert.equal(await page.getByText('Apunta leche').count(), 1);
  assert.equal(await page.getByText('No se ha podido enviar').count(), 0);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('assistant-chat-outgoing')), null);
  await page.close();
});

await check('un mensaje fallido cabe a 360 px y sus botones se pulsan con el dedo', async () => {
  const {page} = await openChat([500]);
  await page.setViewportSize({width: 360, height: 780});
  await sendChat(page, 'Pregunta de prueba bastante larga para comprobar que el texto se ajusta al ancho del móvil');
  await page.getByRole('button', {name: 'Reintentar'}).waitFor();
  assert.equal(await fitsWidth(page), true);
  const heights = await settledHeights(page.locator('.chat-failed').getByRole('button'));
  assert.ok(heights.every((height) => height >= 44), `botones de ${heights.join(', ')} px`);
  await page.close();
});


await check('sin asuntos, «Requiere tu atención» no ocupa sitio; con un servidor antiguo, el Inicio sale igual', async () => {
  for (const data of [{...DATA, home: home([])}, DATA]) {
    const page = await openPanel('/', async () => data);
    await page.getByRole('heading', {name: 'Tu día de hoy'}).waitFor();
    assert.equal(await page.getByText('Requiere tu atención').count(), 0);
    assert.equal(await page.getByText('No se ha podido cargar todo el panel').count(), 0);
    await page.close();
  }
});

await check('los asuntos salen antes que el chat, caben a 360, 390 y 1280 px y sus botones se pulsan con el dedo', async () => {
  const items = [attentionItem('task:1', LONG_TITLE), attentionItem('habit:2:2026-12-09', '¿Has hecho «Correr» hoy?', {section: 'habits', actionLabel: 'Sí', canAnswerNo: true}),
    attentionItem('order:3', 'Devuelve el pedido antes del viernes', {section: 'deliveries', actionLabel: null, canMute: true})];
  const page = await openPanel('/', async () => ({...DATA, home: home(items, {hiddenCount: 4})}));
  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({width, height: 800});
    await page.getByRole('heading', {name: 'Requiere tu atención'}).waitFor();
    assert.equal(await page.locator('.attention-card li').count(), 3);
    assert.equal(await fitsWidth(page), true, `se sale a ${width} px`);
    const [card, chat] = await Promise.all(['.attention-card', '.chat-card'].map((selector) => page.locator(selector).boundingBox()));
    assert.ok(card.y < chat.y);
    if (width > 850) continue;
    for (const height of await settledHeights(page.locator('.attention-actions button'))) assert.ok(height >= 44, `botón de ${height} px`);
  }
  await page.getByRole('button', {name: 'Devuelve el pedido antes del viernes', exact: true}).click();
  await page.waitForURL(/section=pedidos/);
  await page.close();
});

await check('un asunto se completa con el teclado, el foco no se pierde y lo repetido no sale dos veces', async () => {
  let items = [attentionItem('task:1', 'Devolver el paquete')];
  const habits = [{id: 2, name: 'Correr', scheduled_days: [1, 2, 3, 4, 5, 6, 7]}];
  const page = await openPanel('/', async () => ({...DATA, habits, home: home(items, {tasks: items.length ? [{id: 1, text: 'Devolver el paquete', scheduled_on: '2026-12-06'}, {id: 5, text: 'Comprar pilas', scheduled_on: TODAY}] : []})}),
    {attention: {ok: true, message: 'Tarea completada.'}});
  const posts = postsTo(page, 'attention');
  const button = page.getByRole('button', {name: 'Hecho: Devolver el paquete'});
  await button.waitFor();
  assert.equal(await page.getByText('Devolver el paquete', {exact: true}).count(), 1);
  assert.equal(await page.locator('.today-card').getByText('Comprar pilas').count(), 1);
  await button.focus();
  items = [attentionItem('task:9', 'Otra cosa')];
  await page.keyboard.press('Enter');
  await page.getByText('Tarea completada.').waitFor();
  assert.deepEqual(posts, [{key: 'task:1', resolution: 'done'}]);
  await page.waitForFunction(() => document.activeElement?.id === 'attention-title');
  await page.close();
});

await check('si falla la conexión al resolver un asunto, se dice y el asunto sigue ahí', async () => {
  const page = await openPanel('/', async () => ({...DATA, home: home([attentionItem('task:1', 'Devolver el paquete')], {hasFailures: true})}));
  await page.route(/resource=attention/, (route) => route.fulfill({status: 500, json: {error: 'No se ha podido completar. Inténtalo de nuevo.'}}));
  await page.getByText('puede faltar algún asunto').waitFor();
  await page.getByRole('button', {name: 'Más tarde: Devolver el paquete'}).click();
  await page.getByRole('alert').getByText(/No se ha podido completar/).waitFor();
  assert.equal(await page.getByRole('button', {name: 'Más tarde: Devolver el paquete'}).isEnabled(), true);
  await page.close();
});

const AUTOMATIONS = {
  preferences: {channel: 'telegram', quiet_from: '22:00', quiet_to: '08:00', max_daily_suggestions: 2, topics: ['tasks'], muted_series: [], is_paused: false, mode: 'normal', mode_until: null, weekly_review: true, has_humor: true},
  topics: [{id: 'tasks', label: 'Tareas que se han quedado atrás'}, {id: 'orders', label: 'Pedidos y plazos de devolución'}],
  modes: [{id: 'normal', label: 'Normal'}, {id: 'vacation', label: 'Vacaciones'}], activeMode: 'normal', dailyLimit: 2, isQuietNow: false, suggestions: [],
  metrics: {days: 30, accepted: 3, dismissed: 1, expired: 0, deliveriesSent: 12, deliveriesFailed: 0, deliveriesUncertain: 0, medianMinutesToComplete: 25},
};

await check('Automatizaciones: elegir temas y modo vacaciones hasta un día, y ver el repaso sin enviarlo', async () => {
  const page = await openPanel('/?section=automatizaciones', undefined, {automations: AUTOMATIONS, weekly_review: {text: '📋 Tu semana inventada'}});
  const posts = postsTo(page, 'preferences');
  await page.setViewportSize({width: 360, height: 780});
  await page.getByLabel('Pedidos y plazos de devolución').check();
  await page.getByRole('combobox', {name: 'Modo', exact: true}).selectOption('vacation');
  await page.getByLabel('Último día (opcional)').fill('2026-12-20');
  await page.getByRole('button', {name: 'Guardar ajustes'}).click();
  await page.getByText('Ajustes guardados.').waitFor();
  assert.deepEqual([posts[0].topics, posts[0].mode, posts[0].mode_until], [['tasks', 'orders'], 'vacation', '2026-12-20']);
  await page.getByRole('button', {name: 'Ver el repaso de esta semana'}).click();
  await page.getByText('Tu semana inventada').waitFor();
  assert.equal(await fitsWidth(page), true);
  await page.close();
});

await closeBrowser();
