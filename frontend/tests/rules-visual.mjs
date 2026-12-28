// Automatizaciones en Chromium, con el backend simulado y datos inventados.
import assert from 'node:assert/strict';
import {check, closeBrowser, openPanel} from './panel-browser.mjs';

const RULE = {id: 7, config: {trigger: 'spending', category: 'Restaurantes', amount: 100}, action: 'notify', message: null, status: 'active', interpretation: 'Cuando lo gastado en Restaurantes pase de 100 €, te aviso.', nextCheckAt: '2026-12-09T09:10:00Z', last_checked_at: '2026-12-09T09:00:00Z', last_reason: 'Este mes llevas 80 €.', runs: [{id: 1, title: 'Has gastado 101 €.', reason: 'Eran 5 gastos.', fired_at: '2026-11-22T17:10:00Z'}]};
const RULES = {rules: [RULE], options: {categories: ['Restaurantes', 'Hogar'], habits: [{id: 1, name: 'Gimnasio'}], stops: [{id: 2, name: 'Trabajo'}], watches: []}};
const PREVIEW = {interpretation: 'Los jueves a las 17:45, te aviso.', nextCheckAt: '2026-12-10T16:45:00Z', simulation: 'Con los datos de ahora avisaría: 627 a las 18:05'};
const AUTOMATIONS = {preferences: {channel: 'telegram', quiet_from: '22:00', quiet_to: '08:00', max_daily_suggestions: 2, topics: [], muted_series: [], is_paused: false, mode: 'normal', mode_until: null, weekly_review: true, has_humor: true}, topics: [], modes: [{id: 'normal', label: 'Normal'}], activeMode: 'normal', dailyLimit: 2, isQuietNow: false, suggestions: [], metrics: {days: 30, accepted: 0, dismissed: 0, expired: 0, deliveriesSent: 0, deliveriesFailed: 0, deliveriesUncertain: 0, medianMinutesToComplete: null}};
const fitsWidth = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function openRules(responses = {}) {
  const page = await openPanel('/?section=automatizaciones', undefined, {rules: RULES, automations: AUTOMATIONS, ...responses});
  await page.setViewportSize({width: 360, height: 780});
  const posts = [];
  await page.route(/resource=rules/, (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({json: RULES});
    posts.push(route.request().postDataJSON());
    return route.fulfill({json: posts.at(-1).action === 'preview' ? {ok: true, preview: PREVIEW} : {ok: true}});
  });
  return {page, posts};
}

await check('una frase rellena el formulario, dice lo que falta y solo se activa tras ver la simulación', async () => {
  const {page, posts} = await openRules({rule_draft: {ok: true, draft: {trigger: 'transit', weekdays: [4], line: '627'}, question: '¿A qué hora lo miro?'}});
  await page.getByLabel('Dímela con tus palabras').fill('Los jueves revisa el 627');
  await page.getByRole('button', {name: 'Interpretar'}).click();
  await page.getByText('Me falta un dato: ¿A qué hora lo miro?').waitFor();
  assert.deepEqual([await page.getByLabel('jueves').isChecked(), await page.getByLabel('viernes').isChecked()], [true, false]);
  assert.equal(await page.getByRole('button', {name: 'Activar'}).count(), 0);
  await page.getByLabel('Hora', {exact: true}).fill('17:45');
  await page.getByLabel('Parada').selectOption('2');
  await page.getByRole('button', {name: 'Ver qué haría'}).click();
  await page.getByText(PREVIEW.simulation).waitFor();
  // Cambiar algo después de verlo obliga a volver a verlo.
  await page.getByLabel('viernes').check();
  assert.equal(await page.getByRole('button', {name: 'Activar'}).count(), 0);
  await page.getByRole('button', {name: 'Ver qué haría'}).click();
  assert.equal(await fitsWidth(page), true);
  await page.getByRole('button', {name: 'Activar'}).click();
  await page.getByText('Automatización activada.').waitFor();
  const {action, trigger, weekdays, at, stop_id, line} = posts.at(-1);
  assert.deepEqual({action, trigger, weekdays, at, stop_id, line}, {action: 'create', trigger: 'transit', weekdays: [4, 5], at: '17:45', stop_id: '2', line: '627'});
  await page.close();
});

await check('pausar, editar, borrar y ver por qué avisó', async () => {
  const {page, posts} = await openRules();
  await page.getByText('Por qué avisó (1)').click();
  await page.getByText('Eran 5 gastos.').waitFor();
  await page.getByRole('button', {name: /^Pausar: /}).click();
  await page.getByText('En pausa.', {exact: true}).waitFor();
  await page.getByRole('button', {name: /^Editar: /}).click();
  await page.getByLabel('Más de (€)').first().fill('150');
  await page.getByRole('button', {name: 'Ver qué haría'}).first().click();
  await page.getByRole('button', {name: 'Activar'}).click();
  await page.getByText('Cambios activados.').waitFor();
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', {name: /^Borrar: /}).click();
  await page.getByText('Automatización borrada.').waitFor();
  assert.deepEqual(posts.map(({action}) => action), ['pause', 'preview', 'edit', 'delete']);
  assert.deepEqual([posts[2].id, posts[2].amount, posts[2].category], [7, '150', 'Restaurantes']);
  await page.close();
});

await check('el aviso de saldo previsto bajo pide solo el límite y lo envía', async () => {
  const {page, posts} = await openRules();
  const form = page.locator('details').filter({hasText: 'Crearla paso a paso'});
  await form.locator('summary').click();
  await form.getByLabel('Cuándo').selectOption('balance_low');
  await form.getByLabel(/saldo previsto a 30 días baja de/).fill('300');
  assert.equal(await form.getByLabel('Más de (€)').count(), 0);
  await form.getByRole('button', {name: 'Ver qué haría'}).click();
  await page.getByText(PREVIEW.simulation).waitFor();
  assert.equal(await fitsWidth(page), true);
  await page.getByRole('button', {name: 'Activar'}).click();
  await page.getByText('Automatización activada.').waitFor();
  const {action, trigger, amount} = posts.at(-1);
  assert.deepEqual({action, trigger, amount}, {action: 'create', trigger: 'balance_low', amount: '300'});
  await page.close();
});

await closeBrowser();
