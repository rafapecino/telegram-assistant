// Documentos y coche en Chromium, con el backend simulado y datos inventados.
import assert from 'node:assert/strict';
import {check, closeBrowser, openPanel} from './panel-browser.mjs';

const entry = (id, kind, extra) => ({id, kind, happened_on: '2026-12-01', odometer: null, liters: null, amount: null, description: null, expense_id: null, ...extra});
const RESPONSES = {
  documents: [{id: 1, kind: 'itv', name: 'ITV inventada', expires_on: '2027-01-10', notice_days: 30}, {id: 2, kind: 'dni', name: 'DNI', expires_on: '2026-11-01', notice_days: null}],
  vehicle: {entries: [entry(1, 'fuel', {amount: 60, liters: 40, odometer: 10500, expense_id: 9}), entry(2, 'maintenance', {amount: 100, description: 'Aceite'})], months: [{month: '2026-12', total: 160}], consumption: 6.2, odometer: 10500},
};

await check('se renueva un vencimiento y se apunta algo del coche', async () => {
  const page = await openPanel('/?section=documentos', undefined, RESPONSES), posts = [];
  await page.setViewportSize({width: 360, height: 780});
  page.on('request', (request) => request.method() === 'POST' && /resource=(documents|vehicle)/.test(request.url()) && posts.push(request.postDataJSON()));
  await page.getByText('Venció el 1 de noviembre de 2026 · sin aviso').waitFor();
  await page.getByText('6,2 l/100 km').waitFor();
  await page.getByText(/100,00.€ · sin cargo en el banco todavía/).waitFor();
  await page.getByRole('button', {name: 'Renovar: ITV inventada'}).click();
  await page.getByLabel('Nueva fecha de ITV inventada').fill('2028-01-10');
  await page.getByRole('button', {name: 'Guardar', exact: true}).click();
  await page.getByText('Renovado.').waitFor();
  await page.getByText('Añadir al coche').click();
  await page.locator('select[name=kind]').last().selectOption('odometer');
  assert.equal(await page.getByLabel('Importe').count(), 0);
  await page.getByLabel('Kilómetros', {exact: true}).fill('10900');
  await page.getByRole('button', {name: 'Guardar en el coche'}).click();
  await page.getByText('Apuntado.').waitFor();
  assert.deepEqual(posts[0], {action: 'renew', id: 1, expires_on: '2028-01-10'});
  assert.equal(posts[1].odometer, '10900');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.close();
});

await closeBrowser();
