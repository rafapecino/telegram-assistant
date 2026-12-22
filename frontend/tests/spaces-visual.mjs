// Espacios compartidos en Chromium: quien los crea, a quien se invita y con la función desactivada. Datos inventados.
import assert from 'node:assert/strict';
import {API_HOST, DATA, check, closeBrowser, openPanel} from './panel-browser.mjs';

const SPACE = {
  id: 'espacio-1', name: 'Piso inventado', role: 'owner', me: 1, seesFrom: null,
  members: [{id: 1, name: 'Ana', role: 'owner', isActive: true}, {id: 2, name: 'Berto', role: 'editor', isActive: true}],
  items: [{id: 1, kind: 'shopping', text: 'Leche', is_done: false, amount: null, created_by: 2}, {id: 2, kind: 'expense', text: 'Cena', is_done: false, amount: 30, created_by: 1}],
  balances: [{member_id: 1, name: 'Ana', amount: 15}, {member_id: 2, name: 'Berto', amount: -15}], invitations: [],
};
const enabled = async () => ({...DATA, features: {shared_spaces: true}});
const listen = (page) => {
  const posts = [];
  page.on('request', (request) => request.method() === 'POST' && request.url().includes('resource=spaces') && posts.push(request.postDataJSON()));
  return posts;
};
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

await check('desactivada no sale en el menú', async () => {
  const page = await openPanel('/?section=compartido');
  await page.getByText('Esta función está desactivada.').waitFor();
  assert.equal(await page.getByRole('link', {name: 'Compartido'}).count(), 0);
  await page.close();
});

await check('quien crea el espacio apunta, marca, invita y expulsa', async () => {
  const page = await openPanel('/?section=compartido', enabled, {spaces: {canCreate: true, spaces: [SPACE], token: 'abc'}}), posts = listen(page);
  await page.setViewportSize({width: 360, height: 780});
  await page.getByLabel('Hecho: Leche').click();
  await page.getByText('Guardado.').waitFor();
  await page.getByLabel('Gasto', {exact: true}).fill('Luz');
  await page.getByLabel('Importe', {exact: true}).fill('40');
  await page.getByRole('button', {name: 'Añadir gasto que has pagado'}).click();
  await page.getByText('Apuntado.').waitFor();
  await page.getByText('Personas y permisos').click();
  await page.getByRole('button', {name: 'Crear enlace de invitación'}).click();
  assert.match(await page.getByLabel('Enlace, solo se muestra ahora').inputValue(), /\/#invitacion=abc$/);
  await page.getByRole('button', {name: 'Expulsar: Berto'}).click();
  await page.getByText('Ya no tiene acceso.').waitFor();
  assert.deepEqual(posts.map(({action}) => action), ['check_item', 'add_item', 'invite', 'remove_member']);
  assert.equal(posts[2].sharesHistory, false);
  assert.equal(await fits(page), true);
  await page.close();
});

await check('una cuenta sin panel acepta la invitación y solo ve el espacio', async () => {
  const page = await openPanel('/', undefined, {spaces: {canCreate: false, spaces: []}});
  await page.route((url) => url.origin === API_HOST && url.searchParams.get('resource') === 'dashboard', (route) => route.fulfill({status: 403, json: {error: 'Esta cuenta no tiene acceso al panel.'}}));
  await page.goto(`${page.url().split('?')[0]}#invitacion=abc`);
  await page.reload();
  const posts = listen(page);
  await page.getByLabel('Tu nombre').fill('Berto');
  assert.equal(await page.getByRole('navigation').count(), 0);
  await page.getByRole('button', {name: 'Entrar en el espacio'}).click();
  await page.getByText('Ya estás dentro.').waitFor();
  assert.deepEqual(posts, [{action: 'accept', token: 'abc', member: 'Berto'}]);
  assert.equal(new URL(page.url()).hash, '');
  assert.equal(await page.getByRole('button', {name: 'Crear espacio'}).count(), 0);
  await page.close();
});

await closeBrowser();
