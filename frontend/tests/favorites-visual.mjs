// Favoritos de /rapido en Chromium, con el backend simulado y datos inventados.
import assert from 'node:assert/strict';
import {check, closeBrowser, openPanel, settledHeights} from './panel-browser.mjs';

const AUTOMATIONS = {preferences: {channel: 'telegram', quiet_from: '22:00', quiet_to: '08:00', max_daily_suggestions: 2, topics: [], muted_series: [], is_paused: false, mode: 'normal', mode_until: null, weekly_review: true, has_humor: true}, topics: [], modes: [{id: 'normal', label: 'Normal'}], activeMode: 'normal', dailyLimit: 2, isQuietNow: false, suggestions: [], metrics: {days: 30, accepted: 0, dismissed: 0, expired: 0, deliveriesSent: 0, deliveriesFailed: 0, deliveriesUncertain: 0, medianMinutesToComplete: null}};
const RULES = {rules: [], options: {categories: [], habits: [], stops: [], watches: []}};

for (const width of [390, 1280]) {
  await check(`crear y borrar un favorito de /rapido a ${width} px`, async () => {
    let favorites = [{id: 1, label: 'Café', kind: 'expense', text: 'Café', amount: 1.5, category: 'Restaurantes'}];
    const posts = [];
    const page = await openPanel('/?section=automatizaciones', undefined, {rules: RULES, automations: AUTOMATIONS, quick_favorites: () => favorites});
    await page.setViewportSize({width, height: 900});
    await page.route(/resource=quick_favorite$/, (route) => {
      const body = route.request().postDataJSON();
      posts.push(body);
      if (body.action === 'delete') favorites = favorites.filter((favorite) => favorite.id !== body.id);
      else favorites = [...favorites, {id: 2, label: body.label, kind: body.kind, text: body.text, amount: body.amount ? Number(body.amount) : null, category: body.category ?? null}];
      return route.fulfill({json: {ok: true}});
    });
    await page.reload();
    await page.getByText('Gasto: Café · 1,50').waitFor();
    await page.getByText('Añadir un favorito').click();
    await page.getByLabel('Nombre del botón').fill('Basura');
    await page.getByLabel('Qué apunta').selectOption('task');
    await page.getByLabel('Tarea', {exact: true}).fill('Sacar la basura');
    await page.getByRole('button', {name: 'Guardar favorito'}).click();
    await page.getByText('Favorito guardado.').waitFor();
    await page.getByText('Tarea: Sacar la basura').waitFor();
    const heights = await settledHeights(page.getByRole('button', {name: /^Borrar favorito: /}));
    if (width <= 850) assert.ok(heights.every((height) => height >= 44), `alturas: ${heights}`);
    await page.getByRole('button', {name: 'Borrar favorito: Café'}).click();
    assert.equal(posts.filter(({action}) => action === 'delete').length, 0);
    await page.getByText('Confirmar borrado').click();
    await page.getByText('Favorito borrado.').waitFor();
    assert.deepEqual(posts.map(({action, kind, label, text, id}) => ({action, kind, label, text, id})), [
      {action: 'create', kind: 'task', label: 'Basura', text: 'Sacar la basura', id: undefined},
      {action: 'delete', kind: undefined, label: undefined, text: undefined, id: 1},
    ]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.close();
  });
}

await closeBrowser();
