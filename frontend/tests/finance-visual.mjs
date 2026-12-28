// Dinero disponible, suscripciones y objetivos en Chromium, con el backend simulado y datos inventados.
import assert from 'node:assert/strict';
import {check, closeBrowser, DATA, openPanel} from './panel-browser.mjs';

const plan = (changes = {}) => ({
  until: '2026-12-31', balance: {amount: 1000, includesHolds: true, fetchedAt: '2026-12-09T07:00:00Z'},
  items: [{date: '2026-12-28', description: 'Reembolso inventado', amount: 200, source: 'planned'}, {date: '2026-12-30', description: 'Streaming inventado', amount: -300, source: 'subscription'}],
  income: 200, payments: 300, variable: 150, reserves: 100, forecast: 750, available: 650, budgetLeft: null, purchase: null,
  notes: ['El gasto del día a día sale de tu semana habitual (116,67 €), sin suscripciones.'], ...changes,
});
const MONEY = {plan: plan(), planned: [{id: 3, direction: 'in', description: 'Reembolso inventado', amount: 200, planned_on: '2026-12-28', is_monthly: false}], reserves: [{id: 4, name: 'Viaje', amount: 100}]};
const fitsWidth = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const track = (page, resource, method = 'POST') => {
  const requests = [];
  page.on('request', (request) => {
    if (request.method() === method && request.url().includes(`resource=${resource}`)) requests.push(method === 'POST' ? request.postDataJSON() : new URL(request.url()).searchParams);
  });
  return requests;
};

await check('Finanzas enseña el disponible con su desglose y simula una compra sin apuntar nada', async () => {
  const page = await openPanel('/?section=finanzas', undefined, {money_plan: MONEY});
  await page.setViewportSize({width: 360, height: 780});
  await page.getByText('650,00 €').waitFor();
  assert.equal(await page.getByText('Previsto en la cuenta').count(), 1);
  const reads = track(page, 'money_plan', 'GET'), writes = track(page, '', 'POST');
  await page.route(/resource=money_plan/, (route) => route.fulfill({json: {...MONEY, plan: plan({purchase: {amount: 800, remaining: -150}})}}));
  await page.getByLabel('¿Y si compro algo de… (€)').fill('800');
  await page.getByRole('button', {name: 'Simular la compra'}).click();
  await page.getByText(/Te faltarían 150,00/).waitFor();
  assert.equal(reads.at(-1).get('purchase'), '800');
  assert.equal(writes.length, 0);
  assert.equal(await fitsWidth(page), true);
  await page.close();
});

await check('editar un previsto conserva lo que no cambia y, si falla, no cierra ni pierde lo escrito', async () => {
  const page = await openPanel('/?section=finanzas', undefined, {money_plan: MONEY});
  await page.getByText('Cobros y pagos previstos (1)').click();
  await page.getByRole('button', {name: 'Editar Reembolso inventado'}).click();
  const posts = track(page, 'planned_movements');
  let isFailing = true;
  await page.route(/resource=planned_movements/, (route) => isFailing ? route.fulfill({status: 500, json: {error: 'Fallo inventado.'}}) : route.fulfill({json: {ok: true}}));
  const form = page.locator('.editable-row form');
  await form.getByLabel('Importe (€)').fill('250');
  await form.getByRole('button', {name: 'Guardar cambios'}).click();
  await page.getByText('Fallo inventado.').waitFor();
  assert.equal(await form.getByLabel('Importe (€)').inputValue(), '250');
  isFailing = false;
  await form.getByRole('button', {name: 'Guardar cambios'}).click();
  await form.waitFor({state: 'detached'});
  assert.deepEqual(posts.at(-1), {direction: 'in', description: 'Reembolso inventado', amount: '250', planned_on: '2026-12-28', is_monthly: false, id: 3});
  await page.close();
});

await check('las suscripciones que veo se confirman o se rechazan una a una', async () => {
  const candidate = (name) => ({merchantKey: name.toLowerCase(), name, amount: 12.99, period: 'monthly', nextRenewalOn: '2027-01-05', charges: 3, hasVariableAmount: true});
  const page = await openPanel('/?section=finanzas', undefined, {subscriptions: {active: [], cancelled: [], candidates: [candidate('Streaming inventado'), candidate('Bar inventado')], monthlyTotal: 0}});
  await page.setViewportSize({width: 390, height: 844});
  const posts = track(page, 'subscriptions');
  await page.locator('.finance-detail > summary', {hasText: 'Suscripciones'}).click();
  await page.getByRole('button', {name: 'Sí, Streaming inventado es una suscripción'}).click();
  await page.getByText(/Confirmada/).waitFor();
  await page.getByRole('button', {name: 'No, Bar inventado no es una suscripción'}).click();
  await page.getByText(/no te la vuelvo a proponer/).waitFor();
  assert.deepEqual(posts.map((post) => [post.action, post.merchant_key]), [['confirm', 'streaming inventado'], ['reject', 'bar inventado']]);
  assert.equal(await fitsWidth(page), true);
  await page.close();
});

await check('Objetivos: progreso, dar por cumplido y crear uno de un hábito', async () => {
  const goal = {id: 1, kind: 'savings', name: 'Coche inventado', target: 1000, start_value: 1000, due_on: '2027-03-01', status: 'active', current: 1000, progress: 1, isReached: true, summary: '1000,00 € de 1000,00 €'};
  const page = await openPanel('/?section=objetivos', async () => ({...DATA, habits: [{id: 7, name: 'Correr', scheduled_days: [1, 3, 5]}]}), {goals: [goal]});
  await page.setViewportSize({width: 360, height: 780});
  const posts = track(page, 'goals');
  await page.getByRole('button', {name: 'Dar por cumplido'}).click();
  await page.getByText('¡Objetivo cumplido!').waitFor();
  await page.getByLabel('De qué').selectOption('habit');
  await page.getByRole('spinbutton', {name: 'Veces por semana'}).fill('3');
  await page.getByRole('button', {name: 'Crear objetivo'}).click();
  await page.getByText('Objetivo creado.').waitFor();
  assert.deepEqual(posts, [{action: 'finish', id: 1}, {due_on: '', kind: 'habit', target: 3, habit_id: 7, action: 'create'}]);
  assert.equal(await fitsWidth(page), true);
  await page.close();
});

await check('Finanzas explica los dos balances y en el móvil pliega lo secundario sin quitarlo', async () => {
  const bank = {available: 1234.5, booked: 1300, fetchedAt: '2026-12-09T08:00:00Z', currency: 'EUR'};
  const open = async (width) => {
    const page = await openPanel('/?section=finanzas', async () => ({...DATA, bank_balance: bank}), {money_plan: MONEY});
    await page.setViewportSize({width, height: 900});
    await page.reload();
    // «Balance de caja» sale ya con los datos vacíos; el saldo del banco llega con la carga inicial: se espera a lo que depende de ella.
    await page.getByText('Balance de caja').waitFor();
    await page.getByText('Lo que hay ahora en la cuenta').waitFor();
    return page;
  };
  const mobile = await open(390);
  assert.equal(await mobile.getByText('Lo que hay ahora en la cuenta').count(), 1);
  assert.equal(await mobile.getByText(/no es el saldo de la cuenta/).count(), 1);
  const folds = ['Tabaco y energéticas', 'Buscar movimientos'].map((name) => mobile.locator('details.finance-detail', {has: mobile.locator('summary', {hasText: name})}));
  for (const fold of folds) assert.equal(await fold.evaluate((element) => element.open), false);
  await folds[0].locator('summary').click();
  await mobile.getByRole('heading', {name: 'Tabaco'}).waitFor();
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await mobile.close();
  // En escritorio no hay envoltorio ni resumen: las tarjetas se ven como siempre.
  const desktop = await open(1280);
  assert.equal(await desktop.locator('summary', {hasText: /Tabaco y energéticas|Buscar movimientos/}).count(), 0);
  await desktop.getByRole('heading', {name: 'Tabaco'}).waitFor();
  await desktop.close();
});

await check('Movimientos suma todo el periodo, no solo la lista, y el importe se ve en el móvil', async () => {
  const items = [
    {kind: 'expense', id: 1, booking_date: '2026-12-03', description: 'Compra inventada en el supermercado del barrio', amount: 123.45, category: 'Supermercado'},
    {kind: 'income', id: 2, booking_date: '2026-12-02', description: 'Nómina inventada', amount: 1500, category: 'Ingresos'},
  ];
  // Hay más movimientos en el periodo que los de la lista: los totales vienen del servidor.
  const totals = {expense_count: 450, income_count: 3, spent: 9876.5, earned: 4500};
  const responses = {movements: {items, totals}, expense_categories: ['Supermercado']};
  const mobile = await openPanel('/?section=finanzas', undefined, responses);
  await mobile.setViewportSize({width: 390, height: 900});
  await mobile.reload();
  await mobile.locator('summary', {hasText: 'Buscar movimientos'}).click();
  const summary = mobile.locator('.search-summary');
  await summary.waitFor();
  const text = await summary.innerText();
  assert.match(text, /453 movimientos/);
  assert.match(text, /Gastos 9876,50/);
  assert.match(text, /Ingresos 4500,00/);
  assert.match(text, /Los totales cuentan todos; la lista enseña los 2 más recientes/);
  for (const amount of ['−123,45 €', '+1500,00 €']) {
    const box = await mobile.locator('.movements-table td', {hasText: amount}).boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390, `el importe ${amount} queda fuera de la pantalla`);
  }
  assert.equal(await mobile.locator('.table-wrap').evaluate((element) => element.scrollWidth <= element.clientWidth), true);
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await mobile.close();
  // Si la lista lo cubre todo, no hay aviso, y en escritorio la tabla sigue con sus cuatro columnas.
  const desktop = await openPanel('/?section=finanzas', undefined, {...responses, movements: {items, totals: {expense_count: 1, income_count: 1, spent: 123.45, earned: 1500}}});
  await desktop.locator('.search-summary').waitFor();
  assert.doesNotMatch(await desktop.locator('.search-summary').innerText(), /Los totales cuentan todos/);
  assert.equal(await desktop.locator('.movements-table thead th').count(), 4);
  assert.equal(await desktop.locator('.movements-table thead').isVisible(), true);
  await desktop.close();
});

await closeBrowser();
