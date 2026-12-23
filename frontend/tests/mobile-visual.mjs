import assert from 'node:assert/strict';
import {check, closeBrowser, DATA, openPanel, TODAY} from './panel-browser.mjs';

const HABITS = [1, 2].map((id) => ({id, name: `Hábito ${id}`, scheduled_days: [1, 2, 3, 4, 5, 6, 7], ask_time: null, advance_reminder: false}));

async function openMobile(path, data = {}) {
  const page = await openPanel(path, async () => ({...DATA, ...data}));
  await page.setViewportSize({width: 390, height: 844});
  await page.locator('.content > *').first().waitFor();
  return page;
}

await check('la barra del móvil enseña el título solo cuando el grande ya no se ve', async () => {
  const page = await openMobile('/');
  const titleOpacity = () => page.locator('.topbar .breadcrumbs').evaluate((element) => getComputedStyle(element).opacity);
  await page.waitForTimeout(400);
  assert.equal(await titleOpacity(), '0');
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(500);
  assert.equal(await titleOpacity(), '1');
  await page.close();
});

await check('el menú cerrado no se puede alcanzar con el teclado y abierto no deja mover la página', async () => {
  const page = await openMobile('/');
  assert.equal(await page.locator('.sidebar').isVisible(), false);
  await page.getByRole('button', {name: 'Abrir menú'}).click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.sidebar').isVisible(), true);
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflowY), 'hidden');
  await page.locator('.sidebar .nav-item', {hasText: 'Hábitos'}).click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.sidebar').isVisible(), false);
  assert.equal(await page.getByRole('heading', {level: 1, name: 'Hábitos', exact: true}).count(), 1);
  await page.close();
});

await check('el aro de hábitos cuenta solo los hábitos de hoy', async () => {
  const checks = [{habit_id: 1, date: TODAY, done: true}, {habit_id: 2, date: TODAY, done: false}, {habit_id: 99, date: TODAY, done: true}];
  const page = await openMobile('/', {habits: HABITS, habit_checks: checks});
  assert.ok((await page.locator('.metric-link', {hasText: 'Hábitos'}).innerText()).includes('1 de 2'));
  await page.close();
});

await check('las flechas de las tarjetas no pisan el texto', async () => {
  const page = await openMobile('/');
  const arrow = await page.locator('.metric-link').first().evaluate((element) => {
    const {width, height, top} = getComputedStyle(element, '::after');
    return {width: parseFloat(width), bottom: parseFloat(top) + parseFloat(height), label: element.querySelector(':scope > span:not(.habit-ring)').offsetTop};
  });
  assert.ok(arrow.width < 30 && arrow.bottom <= arrow.label, JSON.stringify(arrow));
  await page.close();
});

await check('con «reducir movimiento» nada se desplaza', async () => {
  const page = await openMobile('/');
  await page.emulateMedia({reducedMotion: 'reduce'});
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--rise').trim()), '0px');
  await page.getByRole('button', {name: 'Abrir menú'}).click();
  assert.equal(await page.locator('.sidebar').evaluate((element) => Math.round(element.getBoundingClientRect().left)), 0);
  await page.close();
});

await closeBrowser();
