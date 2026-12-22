// Lo encontrado en el correo y las costumbres en Chromium, con el backend simulado y datos inventados.
import assert from 'node:assert/strict';
import {check, closeBrowser, openPanel} from './panel-browser.mjs';

const candidate = (id, kind, extra) => ({id, kind, sender: 'Tienda Inventada', subject: 'Pedido 12345 confirmado', received_on: '2026-12-08', merchant: 'Tienda Inventada', reference: '12345', amount: 60, happens_on: null, ...extra});
const EMAIL = {types: [{id: 'order', label: 'Pedidos'}, {id: 'flight', label: 'Vuelos'}], selected: ['order', 'flight'], candidates: [candidate(1, 'order'), candidate(2, 'flight', {subject: 'Tu vuelo X4K9PQ', reference: 'X4K9PQ', happens_on: '2027-01-03'})]};
const LEARNING = {isLearning: true, kinds: [{id: 'shopping', label: 'hacer la compra'}, {id: 'weight', label: 'apuntar tu peso'}], patterns: [{id: 1, kind: 'shopping', weekday: 5, origin: 'inferred', evidence: '4 de las últimas 5 veces fue ese día.'}]};

async function open(section, resource, response) {
  const page = await openPanel(`/?section=${section}`, undefined, {[resource]: response}), posts = [];
  await page.setViewportSize({width: 360, height: 780});
  page.on('request', (request) => request.method() === 'POST' && request.url().includes(`resource=${resource}`) && posts.push(request.postDataJSON()));
  return {page, posts};
}
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

await check('lo del correo se revisa, se corrige y se acepta o se descarta', async () => {
  const {page, posts} = await open('pedidos', 'email_import', EMAIL);
  const order = page.getByRole('form', {name: 'Pedido: Pedido 12345 confirmado'});
  await order.getByLabel('Importe (opcional)').fill('59.90');
  await order.getByRole('button', {name: 'Guardar pedido'}).click();
  await page.getByText('Guardado.').waitFor();
  await page.getByRole('button', {name: 'Descartar: Tu vuelo X4K9PQ'}).click();
  await page.getByText('Descartado.').waitFor();
  await page.getByText('Qué busco en tu correo').click();
  await page.getByLabel('Vuelos').uncheck();
  await page.getByRole('button', {name: 'Guardar tipos'}).click();
  await page.waitForFunction(() => document.body.innerText.includes('Guardado.'));
  assert.deepEqual(posts, [{action: 'accept', id: 1, merchant: 'Tienda Inventada', amount: '59.90'}, {action: 'dismiss', id: 2}, {action: 'types', types: ['order']}]);
  assert.equal(await fits(page), true);
  await page.close();
});

await check('una costumbre se corrige, se olvida y el aprendizaje se para', async () => {
  const {page, posts} = await open('memoria', 'learning', LEARNING);
  await page.getByText('Lo deduje y lo confirmaste. 4 de las últimas 5 veces fue ese día.').waitFor();
  await page.getByRole('button', {name: 'Corregir: hacer la compra'}).click();
  await page.locator('.travel-form select').selectOption('6');
  await page.locator('.travel-form button').click();
  await page.getByText('Costumbre corregida.').waitFor();
  await page.getByRole('button', {name: 'Olvidar: hacer la compra'}).click();
  await page.getByText('Olvidado. No volveré a deducirlo en 90 días.').waitFor();
  await page.getByRole('button', {name: 'Dejar de aprender'}).click();
  await page.getByText('Aprendizaje parado.').waitFor();
  assert.deepEqual(posts, [{action: 'set', kind: 'shopping', weekday: 6}, {action: 'forget', kind: 'shopping'}, {action: 'learning', isEnabled: false}]);
  assert.equal(await fits(page), true);
  await page.close();
});

await closeBrowser();
