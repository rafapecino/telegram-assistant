// Varias cosas en un mensaje y documentos desde el chat, en Chromium, con el backend simulado y datos inventados.
import assert from 'node:assert/strict';
import {check, closeBrowser, DATA, openPanel} from './panel-browser.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const ID = '0b9f2f0a-4a52-4b8e-9a51-0d1b1f0c7a11';
const fitsWidth = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const choose = (page) => page.getByLabel('Foto de un ticket o un cartel').setInputFiles({name: 'ticket.png', mimeType: 'image/png', buffer: PNG});

await check('el resumen de varias operaciones se deshace una a una desde el chat', async () => {
  const buttons = [1, 2, 3].map((n) => [{text: `Deshacer ${n}`, callback_data: `op:undo:${n}`}, {text: `Corregir ${n}`, callback_data: `op:edit:${n}`}]);
  const text = '1. ✅ Gasto: 15,00 €, «Comer» (Restaurantes).\n2. ✅ Te recordaré "Llamar a Juan".\n3. ✅ A la compra: leche.';
  const page = await openPanel('/', async () => DATA, {chat_messages: [{role: 'assistant', text, buttons, created_at: new Date().toISOString()}], chat: {}});
  await page.setViewportSize({width: 360, height: 780});
  const posts = [];
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().includes('resource=chat')) posts.push(request.postDataJSON()); });
  await page.getByRole('button', {name: 'Deshacer 2'}).click();
  await page.waitForTimeout(100);
  assert.deepEqual(posts, [{button: 'op:undo:2'}]);
  assert.equal(await fitsWidth(page), true);
  // En el móvil no caben todos los botones: al escribir, solo queda el de enviar.
  const isShown = (name) => page.getByRole('button', {name}).isVisible();
  assert.deepEqual([await isShown('Subir un ticket o un cartel'), await isShown('Enviar mensaje')], [true, false]);
  await page.getByLabel('Mensaje para el asistente').fill('hola');
  assert.deepEqual([await isShown('Subir un ticket o un cartel'), await isShown('Enviar mensaje')], [false, true]);
  await page.close();
});

await check('un ticket se revisa antes de guardarlo y lo repetido pide decirlo', async () => {
  const capture = {id: ID, isReadable: true, kind: 'expense', values: {amount: 12.5, description: 'Farmacia inventada', category: 'Salud', date: '2026-12-08'}, notes: ['⚠️ No leo bien la fecha: he puesto la de hoy.'], alreadySaved: null};
  const page = await openPanel('/', async () => DATA, {capture});
  await page.setViewportSize({width: 360, height: 780});
  const posts = [];
  await page.route(/resource=capture_result/, (route) => {
    posts.push(route.request().postDataJSON());
    return posts.at(-1).accept_duplicate ? route.fulfill({json: {ok: true, message: 'Guardado'}}) : route.fulfill({status: 400, json: {error: 'Ya hay un gasto igual. Si es otro, marca «No es el mismo».'}});
  });
  await choose(page);
  const dialog = page.getByRole('dialog', {name: 'Ticket o cartel'});
  assert.equal(await dialog.getByLabel('Total (€)').inputValue(), '12.5');
  await dialog.getByText('No leo bien la fecha').waitFor();
  await dialog.getByRole('button', {name: 'Guardar'}).click();
  await dialog.getByLabel('No es el mismo').check();
  assert.equal(await dialog.getByLabel('Comercio').inputValue(), 'Farmacia inventada');
  assert.equal(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
  await dialog.getByRole('button', {name: 'Guardar'}).click();
  await dialog.waitFor({state: 'detached'});
  assert.deepEqual(posts.at(-1), {id: ID, description: 'Farmacia inventada', amount: '12.5', date: '2026-12-08', category: 'Salud', kind: 'expense', accept_duplicate: true});
  await page.close();
});

await check('sin lector se rellena a mano, también un evento, y un archivo no válido lo dice', async () => {
  const page = await openPanel('/', async () => DATA, {capture: {id: ID, isReadable: false, kind: 'expense', values: {amount: null, description: 'Compra'}, notes: [], alreadySaved: null}, capture_result: {ok: true, message: 'Guardado'}});
  await choose(page);
  const dialog = page.getByRole('dialog', {name: 'Ticket o cartel'});
  await dialog.getByText('No he podido leerlo').waitFor();
  assert.deepEqual([await dialog.getByLabel('Comercio').inputValue(), await dialog.getByLabel('Fecha').inputValue()], ['', '']);
  await dialog.getByLabel('Qué es').selectOption('event');
  await dialog.getByRole('textbox', {name: 'Evento'}).fill('Concierto inventado');
  await dialog.getByLabel('Fecha').fill('2026-12-30');
  await dialog.getByLabel(/^Hora/).fill('21:00');
  const request = page.waitForRequest(/resource=capture_result/);
  await dialog.getByRole('button', {name: 'Guardar'}).click();
  assert.equal((await request).postDataJSON().local_datetime, '2026-12-30T21:00');
  await dialog.waitFor({state: 'detached'});
  await page.route(/resource=capture(&|$)/, (route) => route.fulfill({status: 400, json: {error: 'Ese formato no me vale.'}}));
  await choose(page);
  await page.getByText('Ese formato no me vale.').waitFor();
  await page.close();
});

await closeBrowser();
