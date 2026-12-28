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
  // La página nace con ancho de escritorio: al encogerla, el menú tarda una animación en ocultarse.
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.sidebar').isVisible(), false);
  await page.getByRole('button', {name: 'Abrir menú'}).click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.sidebar').isVisible(), true);
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).overflowY), 'hidden');
  await page.locator('.sidebar summary', {hasText: 'Personal'}).click();
  await page.locator('.sidebar .nav-item', {hasText: 'Hábitos'}).click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.sidebar').isVisible(), false);
  assert.equal(await page.getByRole('heading', {level: 1, name: 'Hábitos', exact: true}).count(), 1);
  await page.close();
});

await check('el menú abierto lleva el foco dentro, lo retiene y lo devuelve al cerrarlo', async () => {
  const page = await openMobile('/');
  const insideMenu = () => page.evaluate(() => document.querySelector('.sidebar').contains(document.activeElement));
  const opener = page.getByRole('button', {name: 'Abrir menú'});
  await opener.click();
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Cerrar menú');
  // Más tabulaciones que elementos tiene el menú: si el foco se escapara, saldría de él.
  for (let press = 0; press < 40; press++) {
    await page.keyboard.press('Tab');
    assert.equal(await insideMenu(), true, `el foco salió del menú tras ${press + 1} tabulaciones`);
  }
  await page.keyboard.press('Shift+Tab');
  assert.equal(await insideMenu(), true);
  assert.equal(await page.locator('.workspace').evaluate((element) => element.inert), true);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Abrir menú');
  assert.equal(await page.locator('.workspace').evaluate((element) => element.inert), false);
  await page.close();
});

await check('en el móvil se busca desde el menú, no desde la cabecera', async () => {
  const page = await openMobile('/');
  assert.equal(await page.locator('.topbar .search-button').isVisible(), false);
  await page.getByRole('button', {name: 'Abrir menú'}).click();
  await page.waitForTimeout(500);
  await page.locator('.sidebar').getByRole('button', {name: 'Buscar', exact: true}).click();
  await page.getByRole('dialog', {name: 'Buscar'}).waitFor();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.sidebar').isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'global-search');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', {name: 'Buscar'}).waitFor({state: 'detached'});
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Abrir menú');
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
  assert.deepEqual(await nav.locator('.nav-item:visible').allInnerTexts(), ['Inicio', 'Agenda', 'Finanzas']);
  for (const group of ['Personal', 'Compras', 'Información', 'Asistente']) {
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
      // El menú se desplaza al grupo abierto al montarse, no al cambiar el tamaño de la ventana: se recarga con el tamaño ya puesto
      // para no depender de si el menú se había pintado antes o después de ajustarlo.
      await page.reload();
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
async function openMobileOn(date, path = '/', hour = 11) {
  const page = await openMobile(path);
  await page.clock.setFixedTime(new Date(`${date}T${hour}:00:00Z`));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  return page;
}

/** Cuántos puntos del lienzo tienen algo pintado. */
const paintedPixels = (page) => page.locator('.festive-sky').evaluate((canvas) =>
  canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.filter((value, i) => i % 4 === 3 && value > 0).length);

await check('un día normal no lleva detalles; en Navidad hay gorro, luces y nieve', async () => {
  const page = await openMobile('/');
  assert.equal(await page.locator('.festive-corner, .festive-hat, .festive-sky, .is-snowy').count(), 0);
  await page.close();
  const christmas = await openMobileOn('2026-12-25');
  await christmas.locator('.festive-corner .festive-hat svg').waitFor();
  assert.equal(await christmas.locator('.is-snowy').count(), 1);
  assert.ok(await christmas.locator('.festive-bulb').count() > 5);
  await christmas.waitForTimeout(600);
  assert.ok(await paintedPixels(christmas) > 300);
  // En Navidad el gorro va dentro del PNG del avatar: no hay gorro suelto que recortar, pero la imagen debe ser la navideña.
  const {hat, log, source} = await christmas.locator('.chat-log').evaluate((element) => {
    const avatar = element.querySelector('.chat-avatar');
    return {log: element.getBoundingClientRect().top, hat: avatar.getBoundingClientRect().top, source: avatar.getAttribute('src')};
  });
  assert.match(source, /chatbot-logo-navidad/);
  assert.ok(hat >= log, `el historial recorta el avatar: ${hat} de ${log}`);
  await christmas.close();
});

await check('la escena no tapa nada, no ensancha la página y se quita al acabar la fiesta', async () => {
  const page = await openMobileOn('2026-12-30');
  await page.locator('.festive-sky').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.equal(await page.locator('.sky-background').evaluate((element) => getComputedStyle(element).pointerEvents), 'none');
  await page.getByRole('button', {name: 'Abrir menú'}).click();
  await page.locator('.sidebar.open').waitFor();
  await page.clock.setFixedTime(new Date('2027-01-08T11:00:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('.festive-sky').waitFor({state: 'detached'});
  await page.close();
});

await check('en un día normal llueve si llueve en Madrid, y de noche despejada sale la luna', async () => {
  const rainy = await openMobileOn('2027-02-10');
  assert.equal(await rainy.locator('.festive-sky').count(), 0);
  await rainy.route((url) => url.searchParams.get('resource') === 'current_weather', (route) => route.fulfill({json: {code: 63}}));
  // Se vuelve a consultar cada cuarto de hora.
  await rainy.clock.setFixedTime(new Date('2027-02-10T11:20:00Z'));
  await rainy.evaluate(() => window.dispatchEvent(new Event('focus')));
  await rainy.locator('.festive-sky').waitFor();
  await rainy.waitForTimeout(400);
  assert.ok(await paintedPixels(rainy) > 300);
  // Si después falla la consulta, vuelve el cielo de siempre sin enseñar ningún error.
  await rainy.route((url) => url.searchParams.get('resource') === 'current_weather', (route) => route.fulfill({status: 500, json: {error: 'Error simulado'}}));
  await rainy.clock.setFixedTime(new Date('2027-02-10T11:40:00Z'));
  await rainy.evaluate(() => window.dispatchEvent(new Event('focus')));
  await rainy.locator('.festive-sky').waitFor({state: 'detached'});
  assert.equal(await rainy.getByText('Error simulado').count(), 0);
  await rainy.close();
  const night = await openMobileOn('2027-02-10', '/', 21);
  await night.locator('.festive-sky').waitFor();
  await night.waitForTimeout(400);
  assert.ok(await paintedPixels(night) > 300);
  await night.close();
});

await closeBrowser();
