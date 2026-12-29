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

await check('las tareas con duración salen como propuesta en sus huecos libres, sin tocar la agenda', async () => {
  const taskSlots = [{taskId: 1, task: 'Renovar el DNI', minutes: 45, start: `${TODAY}T09:00:00Z`, end: `${TODAY}T09:45:00Z`}];
  const page = await openPanel('/?section=agenda', undefined, {day_plan: {...PLAN, taskSlots}});
  await page.setViewportSize({width: 360, height: 780});
  await page.getByText('Tareas que caben hoy').waitFor();
  await page.getByText('Renovar el DNI (45 min): de 10:00 a 10:45').waitFor();
  await page.getByText('no cambia tu agenda').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.close();
});

for (const width of [390, 1280]) {
  await check(`una tarea se apunta con plazo y duración a ${width} px`, async () => {
    const life = {tasks: [{id: 1, text: 'Pagar la tasa', scheduled_on: TODAY, completed_at: null, due_on: '2026-12-05', duration_minutes: 25}], debts: [], goals: []};
    const page = await openPanel('/?section=recordatorios', undefined, {life});
    await page.setViewportSize({width, height: 900});
    await page.reload();
    const posts = [];
    page.on('request', (request) => request.method() === 'POST' && posts.push([new URL(request.url()).searchParams.get('resource'), request.postDataJSON()]));
    await page.getByText('Plazo vencido el 5 de diciembre').waitFor();
    await page.getByText('25 min').waitFor();
    await page.getByLabel('Nueva tarea').fill('Renovar el DNI');
    await page.getByText('Plazo y duración (opcional)').click();
    await page.getByLabel('Plazo: último día para hacerla').fill('2026-12-20');
    await page.getByLabel('Cuánto tarda (minutos)').fill('45');
    await page.getByRole('button', {name: 'Añadir tarea'}).click();
    await page.getByRole('button', {name: 'Añadir tarea'}).waitFor();
    assert.deepEqual(posts.at(-1)[0], 'tasks');
    assert.deepEqual({...posts.at(-1)[1], scheduled_on: undefined}, {text: 'Renovar el DNI', scheduled_on: undefined, due_on: '2026-12-20', duration_minutes: 45});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.close();
  });
}

await closeBrowser();
