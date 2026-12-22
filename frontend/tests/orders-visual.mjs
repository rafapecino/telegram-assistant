// Pedidos y devoluciones en Chromium, con el backend simulado y datos inventados.
import assert from 'node:assert/strict';
import {check, closeBrowser, openPanel} from './panel-browser.mjs';

const order = (id, item, status, extra) => ({id, merchant: 'Tienda Inventada', item, amount: 60, ordered_on: '2026-12-10', return_by: null, status, expense_id: null, ...extra});
const ORDERS = [order(1, 'Zapatillas', 'open', {return_by: '2026-12-24', expense_id: 9}), order(2, 'Lámpara', 'returning')];

await check('un pedido se apunta, se devuelve y se borra solo tras confirmar', async () => {
  const page = await openPanel('/?section=pedidos', undefined, {orders: ORDERS});
  await page.setViewportSize({width: 360, height: 780});
  const posts = [];
  page.on('request', (request) => request.method() === 'POST' && request.url().includes('resource=orders') && posts.push(request.postDataJSON()));
  await page.getByText(/En camino · Tienda Inventada · pedido el 10 de diciembre · 60,00.€ · cargado en el banco · devolución hasta el 24 de diciembre/).waitFor();
  await page.getByRole('button', {name: 'Lo devuelvo: Zapatillas'}).click();
  await page.getByText('Buscaré el reembolso en tus ingresos.').waitFor();
  await page.getByRole('button', {name: 'Borrar: Lámpara'}).click();
  assert.equal(posts.length, 1);
  await page.getByText('Confirmar borrado').click();
  await page.getByText('Pedido borrado.').waitFor();
  await page.getByText('Añadir un pedido').click();
  await page.getByLabel('Tienda', {exact: true}).fill('Librería Falsa');
  await page.getByRole('button', {name: 'Guardar pedido'}).click();
  await page.getByText('Pedido guardado.').waitFor();
  assert.deepEqual(posts, [
    {action: 'status', id: 1, status: 'returning'}, {action: 'delete', id: 2},
    {action: 'create', merchant: 'Librería Falsa', item: '', amount: '', ordered_on: '', return_by: ''},
  ]);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.close();
});

await closeBrowser();
