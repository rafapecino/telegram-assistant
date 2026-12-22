// Plan del día en Chromium, con el backend simulado y datos inventados.
import assert from 'node:assert/strict';
import {check, closeBrowser, openPanel, TODAY} from './panel-browser.mjs';

const event = (title, hour, extra) => ({title, start: `${TODAY}T${hour}:00Z`, location: null, isVirtual: false, needsTravelTime: false, departure: null, ...extra});
const PLAN = {
  date: TODAY, margin: 10, places: [{id: 4, name: 'Clínica', minutes: 25}], gaps: [], weather: null,
  events: [
    event('Dentista', '11:00', {location: 'Clínica', departure: {at: `${TODAY}T10:25:00Z`, reason: '25 min hasta «Clínica» y 10 de margen.'}}),
    event('Seguimiento', '13:00', {isVirtual: true}),
    event('Visita', '16:00', {location: 'Calle Falsa 1', needsTravelTime: true}),
  ],
  sources: [{name: 'tu calendario', status: 'consultado a las 10:00', isAvailable: true}, {name: 'Open-Meteo', status: 'no responde', isAvailable: false}],
};

await check('el plan dice cuándo salir, qué falta, y pide solo lo que se tarda', async () => {
  const page = await openPanel('/?section=agenda', undefined, {day_plan: PLAN, travel_places: {ok: true}});
  await page.setViewportSize({width: 360, height: 780});
  const posts = [];
  page.on('request', (request) => request.method() === 'POST' && posts.push([new URL(request.url()).searchParams.get('resource'), request.postDataJSON()]));
  await page.getByText('Sal a las 11:25.').waitFor();
  await page.getByText('Virtual: no hay trayecto.').waitFor();
  await page.getByText('Sin datos de Open-Meteo: no responde').waitFor();
  await page.getByLabel('Minutos hasta Calle Falsa 1').fill('30');
  await page.getByRole('button', {name: 'Guardar', exact: true}).click();
  await page.getByText('Guardado.').waitFor();
  await page.getByText('Sitios y margen').click();
  await page.getByLabel('Minutos de margen').fill('15');
  await page.getByRole('button', {name: 'Guardar margen'}).click();
  await page.getByText('Margen guardado.').waitFor();
  assert.deepEqual(posts, [['travel_places', {action: 'save', name: 'Calle Falsa 1', minutes: '30'}], ['preferences', {departure_margin_minutes: 15}]]);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.close();
});

await closeBrowser();
