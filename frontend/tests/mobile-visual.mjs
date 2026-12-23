import assert from 'node:assert/strict';
import {check, closeBrowser, DATA, openPanel, TODAY} from './panel-browser.mjs';
import {SECTION_ROUTES} from '../src/navigation.ts';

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

await check('el menú cabe sin desplazarse, abre un solo grupo a la vez y no pierde ninguna sección', async () => {
  const page = await openMobile('/');
  await page.getByRole('button', {name: 'Abrir menú'}).click();
  const nav = page.locator('.sidebar nav');
  assert.ok(await nav.evaluate((element) => element.scrollHeight <= element.clientHeight));
  assert.equal(await nav.locator('.nav-item:visible').count(), 6);
  for (const group of ['Personal', 'Información', 'Asistente']) {
    // Con el teclado, como quien no puede tocar la pantalla.
    await nav.locator('summary', {hasText: group}).press('Enter');
    assert.equal(await nav.locator('details[open]').count(), 1);
    assert.equal(await nav.locator('details[open] summary').innerText(), group);
  }
  // Todas menos «Compartido», que está apagado.
  assert.equal(await nav.locator('.nav-item').count(), Object.keys(SECTION_ROUTES).length - 1);
  await page.close();
});

await check('los emojis se ven en Android y en iPhone', async () => {
  // Fuera de Apple son imágenes propias: si falta una, sale el icono de imagen rota.
  const page = await openMobile('/');
  for (const section of [...await page.locator('.sidebar .nav-item[href]').evaluateAll((links) => links.map((link) => link.getAttribute('href')))]) {
    if (section.includes('transporte')) continue;
    await page.goto(new URL(section, page.url()).href);
    await page.locator('h1').waitFor();
    await page.waitForLoadState('networkidle');
    const broken = await page.locator('.emoji img').evaluateAll((images) => images.filter((image) => !image.naturalWidth).map((image) => image.src));
    assert.deepEqual(broken, [], section);
  }
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', {value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)'}));
  await page.goto(new URL('/?section=habitos', page.url()).href);
  assert.ok((await page.locator('h1').textContent()).includes('🔥'));
  assert.equal(await page.locator('.emoji img').count(), 0);
  await page.close();
});

for (const [device, size] of Object.entries({móvil: {width: 390, height: 844}, portátil: {width: 1366, height: 768}})) {
  await check(`en el ${device}, la sección en la que estás se ve marcada en el menú`, async () => {
    for (const path of ['compra', 'documentos', 'tiempo', 'ajustes']) {
      const page = await openPanel(`/?section=${path}`);
      await page.setViewportSize(size);
      if (device === 'móvil') await page.getByRole('button', {name: 'Abrir menú'}).click();
      await page.waitForTimeout(500);
      const {item, nav} = await page.locator('.sidebar nav').evaluate((element) => ({
        nav: element.getBoundingClientRect().bottom, item: element.querySelector('[aria-current="page"]').getBoundingClientRect().bottom,
      }));
      assert.ok(item > 0 && item <= nav, `${path}: ${item} de ${nav}`);
      await page.close();
    }
  });
}

// Cada fecha en su propia página: el reloj de las pruebas está fijado en un día sin fiesta.
async function openMobileOn(date, path = '/') {
  const page = await openMobile(path);
  await page.clock.setFixedTime(new Date(`${date}T11:00:00Z`));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  return page;
}

await check('un día normal no lleva adornos; en Navidad hay gorro, adornos y renos', async () => {
  const page = await openMobile('/');
  assert.equal(await page.locator('.festive-corner, .festive-hat, .festive-sky').count(), 0);
  await page.close();
  const christmas = await openMobileOn('2026-12-25');
  await christmas.locator('.festive-corner .festive-hat svg').waitFor();
  assert.equal(await christmas.locator('.festive-ornaments .emoji').count(), 2);
  assert.equal(await christmas.locator('.festive-passer').count(), 4);
  const {hat, log} = await christmas.locator('.chat-log').evaluate((element) => ({
    log: element.getBoundingClientRect().top, hat: element.querySelector('.festive-hat').getBoundingClientRect().top,
  }));
  assert.ok(hat >= log, `el historial recorta el gorro: ${hat} de ${log}`);
  await christmas.close();
});

await check('lo que cruza el cielo no roba toques, no ensancha la página y solo sale en el Inicio', async () => {
  const page = await openMobileOn('2026-12-25');
  await page.locator('.festive-passers').waitFor();
  const menu = await page.getByRole('button', {name: 'Abrir menú'}).boundingBox();
  // Se paran los renos justo encima del botón del menú.
  await page.evaluate((target) => {
    const passers = document.querySelector('.festive-passers');
    passers.style.animation = 'none';
    passers.style.left = `${target.x - 10}px`;
    passers.style.top = `${target.y}px`;
  }, menu);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.getByRole('button', {name: 'Abrir menú'}).click();
  await page.locator('.sidebar.open').waitFor();
  await page.close();
  const habits = await openMobileOn('2026-12-25', '/?section=habitos');
  assert.equal(await habits.locator('.festive-sky').count(), 0);
  await habits.close();
});

await check('con movimiento reducido los renos salen quietos', async () => {
  const page = await openMobileOn('2026-12-25');
  await page.emulateMedia({reducedMotion: 'reduce'});
  const passers = page.locator('.festive-passers');
  assert.equal(await passers.evaluate((element) => getComputedStyle(element).animationName), 'none');
  const {x, width} = await passers.boundingBox();
  assert.ok(x >= 0 && x + width <= 390, `${x} + ${width}`);
  await page.close();
});

await closeBrowser();
