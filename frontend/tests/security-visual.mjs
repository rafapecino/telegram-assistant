// Verificación en dos pasos y cierre de sesiones en Chromium, con Supabase Auth simulado y datos inventados.
import assert from 'node:assert/strict';
import {API_HOST, check, closeBrowser, openPanel} from './panel-browser.mjs';

const jwt = (aal) => `cabecera.${Buffer.from(JSON.stringify({aal, exp: 4102444800})).toString('base64url')}.firma`;
const user = (factors) => ({id: 'usuario-de-prueba', aud: 'authenticated', role: 'authenticated', email: 'prueba@example.invalid', factors});
const VERIFIED = [{id: 'factor-1', factor_type: 'totp', status: 'verified', friendly_name: 'Aplicación de verificación'}];
const QR = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';

/** Supabase Auth simulado: `state.factors` es lo que devuelve /user y `calls` lo que ha recibido. */
async function mockAuth(page, state) {
  const calls = [];
  await page.route(`${API_HOST}/auth/v1/**`, (route) => {
    const request = route.request(), url = new URL(request.url());
    const path = url.pathname.replace('/auth/v1', '');
    calls.push(`${request.method()} ${path}${url.search}`);
    if (path === '/user') return route.fulfill({json: user(state.factors)});
    if (path === '/factors' && request.method() === 'POST') return route.fulfill({json: {id: 'factor-2', type: 'totp', totp: {qr_code: QR, secret: 'CLAVE-INVENTADA', uri: 'otpauth://totp/x'}}});
    if (path.endsWith('/challenge')) return route.fulfill({json: {id: 'reto-1', type: 'totp', expires_at: 4102444800}});
    if (path.endsWith('/verify')) {
      if (state.wrongCode) return route.fulfill({status: 400, json: {code: 400, error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered'}});
      state.factors = [{...VERIFIED[0], id: 'factor-2'}];
      return route.fulfill({json: {access_token: jwt('aal2'), token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'r2', user: user(state.factors)}});
    }
    if (path === '/logout') return route.fulfill({status: 204, body: ''});
    return route.fulfill({status: 404, json: {}});
  });
  return calls;
}

await check('con la verificación activada, el panel no se abre ni pide datos hasta dar el código', async () => {
  const state = {factors: VERIFIED};
  const page = await openPanel('/', undefined, {}, {access_token: jwt('aal1'), user: user(VERIFIED)});
  await mockAuth(page, state);
  const panelRequests = [];
  page.on('request', (request) => request.url().includes('/panel-api') && panelRequests.push(request.url()));
  await page.reload();
  await page.getByRole('heading', {name: 'Verificación en dos pasos'}).waitFor();
  assert.equal(panelRequests.length, 0);
  const verify = page.getByRole('button', {name: 'Verificar'});
  assert.equal(await verify.isDisabled(), true);
  state.wrongCode = true;
  await page.getByLabel('Código').fill('123456');
  await verify.click();
  await page.getByRole('alert').getByText('El código no es correcto').waitFor();
  assert.equal(panelRequests.length, 0);
  state.wrongCode = false;
  await page.getByLabel('Código').fill('654321');
  await verify.click();
  await page.getByText('Tu día de hoy').waitFor();
  await page.close();
});

await check('Cancelar en el segundo paso cierra la sesión', async () => {
  const page = await openPanel('/', undefined, {}, {access_token: jwt('aal1'), user: user(VERIFIED)});
  const calls = await mockAuth(page, {factors: VERIFIED});
  await page.reload();
  await page.getByRole('button', {name: 'Cancelar'}).click();
  await page.getByRole('heading', {name: 'Bienvenido de nuevo'}).waitFor();
  assert.ok(calls.some((call) => call.startsWith('POST /logout')));
  await page.close();
});

await check('Ajustes: se activa con el código, se ven los pasos en el móvil y se cierran las demás sesiones', async () => {
  const state = {factors: []};
  const page = await openPanel('/?section=ajustes', undefined, {connected_accounts: {google: {connected: false}, bank: []}, data_summary: []});
  const calls = await mockAuth(page, state);
  await page.setViewportSize({width: 390, height: 800});
  await page.reload();
  await page.getByRole('button', {name: 'Activar la verificación en dos pasos'}).click();
  await page.getByAltText('Código QR para la aplicación de verificación').waitFor();
  await page.getByText('CLAVE-INVENTADA').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByLabel(/Código de seis cifras/).fill('123456');
  await page.getByRole('button', {name: 'Activar', exact: true}).click();
  await page.getByText('Verificación en dos pasos activada.').waitFor();
  await page.getByRole('button', {name: 'Quitar la verificación'}).waitFor();
  await page.getByRole('button', {name: 'Cerrar las demás sesiones'}).click();
  await page.getByText('He cerrado las sesiones abiertas en otros dispositivos').waitFor();
  assert.ok(calls.includes('POST /logout?scope=others'), calls.join(' | '));
  await page.close();
});

await closeBrowser();
