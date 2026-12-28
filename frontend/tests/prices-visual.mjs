// Precios en Chromium con el backend simulado y datos inventados: nuevo y segunda mano por separado, y «Ver tienda» que
// abre el anuncio de la tienda en vez de una búsqueda de Google.
import assert from 'node:assert/strict';
import {check, closeBrowser, openPanel} from './panel-browser.mjs';

const SHOP_URL = 'https://tienda-falsa.example/anuncio-ps5';
const offer = (title, price, source, isSecondHand) => ({
  title, price, priceText: `${price} €`, source, url: `https://www.google.es/search?tbm=shop&q=${source}`,
  rating: null, delivery: null, isSecondHand, pageToken: `token-largo-de-${source}`,
});
const SEARCH = {
  query: 'PS5', searchQuery: 'consola PlayStation 5', left: 120,
  offers: [offer('PlayStation 5 Slim reacondicionada', 330, 'Tienda Usada', true), offer('PlayStation 5 Slim', 399, 'Tienda Nueva', false)],
};
const WATCH = {
  id: 1, query: 'PS5', max_price: 350, best_price: 330, best_source: 'Tienda Usada', best_title: 'x', best_link: 'https://usada.example/ps5',
  new_price: 399, new_source: 'Tienda Nueva', new_title: 'x', new_link: 'https://nueva.example/ps5',
  used_price: 330, used_source: 'Tienda Usada', used_title: 'x', used_link: 'https://usada.example/ps5',
  notified_price: null, checked_at: '2026-12-09T08:00:00Z',
};

await check('la búsqueda separa nuevo y segunda mano, y «Ver tienda» abre el anuncio de la tienda', async () => {
  const page = await openPanel('/?section=precios', undefined, {prices: SEARCH, price_watches: [WATCH], price_link: {url: SHOP_URL}});
  await page.setViewportSize({width: 390, height: 844});
  await page.context().route('https://tienda-falsa.example/**', (route) => route.fulfill({contentType: 'text/html', body: 'tienda'}));
  const linkRequests = [];
  page.on('request', (request) => request.url().includes('resource=price_link') && linkRequests.push(new URL(request.url()).searchParams));
  await page.getByLabel('Producto').first().fill('PS5');
  await page.getByRole('button', {name: 'Comparar'}).click();
  const used = page.getByRole('region', {name: 'Segunda mano'});
  await used.getByText('PlayStation 5 Slim reacondicionada').waitFor();
  await page.getByRole('region', {name: 'Nuevo'}).getByText('Tienda Nueva').waitFor();
  assert.equal(await page.getByRole('region', {name: 'Nuevo'}).getByText('Tienda Usada').count(), 0);
  const [popup] = await Promise.all([page.waitForEvent('popup'), used.getByRole('button', {name: 'Ver tienda →'}).click()]);
  await popup.waitForURL(SHOP_URL);
  assert.equal(linkRequests.length, 1);
  assert.equal(linkRequests[0].get('source'), 'Tienda Usada');
  assert.equal(linkRequests[0].get('price'), '330');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await popup.close();
  await page.close();
});

await check('si no se saca el enlace, avisa en el panel y no deja una pestaña vacía', async () => {
  const page = await openPanel('/?section=precios', undefined, {prices: SEARCH, price_watches: []});
  await page.route('http://supabase.test/**', (route) => route.request().url().includes('resource=price_link')
    ? route.fulfill({status: 502, json: {error: 'No he podido sacar el enlace directo de la tienda.'}}) : route.fallback());
  await page.getByLabel('Producto').first().fill('PS5');
  await page.getByRole('button', {name: 'Comparar'}).click();
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('region', {name: 'Nuevo'}).getByRole('button', {name: 'Ver tienda →'}).click()]);
  await page.getByText('No he podido sacar el enlace directo de la tienda.').waitFor();
  assert.equal(popup.isClosed(), true);
  await page.close();
});

await check('los productos vigilados enseñan la mejor nueva y la mejor de segunda mano, cada una con su enlace', async () => {
  const page = await openPanel('/?section=precios', undefined, {price_watches: [WATCH]});
  await page.setViewportSize({width: 390, height: 844});
  const row = page.locator('.list-row', {hasText: 'PS5'});
  await row.getByText(/Nueva: 399,00.€ en/).waitFor();
  assert.equal(await row.getByRole('link', {name: 'Tienda Nueva'}).getAttribute('href'), 'https://nueva.example/ps5');
  assert.equal(await row.getByRole('link', {name: 'Tienda Usada'}).getAttribute('href'), 'https://usada.example/ps5');
  await row.getByText(/2ª mano: 330,00.€ en/).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.close();
});

await closeBrowser();
