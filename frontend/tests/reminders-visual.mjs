// Posponer recordatorios desde el panel, en Chromium con el backend simulado y datos inventados.
import assert from 'node:assert/strict';
import {check, closeBrowser, DATA, openPanel, settledHeights} from './panel-browser.mjs';

const reminder = (id, text, remind_at, extra) => ({id, text, notes: null, remind_at, repeat: null, repeat_weekdays: null, sent_at: null, advance_minutes: 30, ...extra});
const REMINDERS = [
  reminder(1, 'Llamar a Juan', '2026-12-09T15:00:00Z'),
  reminder(2, 'Revisar el contrato', '2026-12-12T09:00:00Z'),
  reminder(3, 'Sacar la basura', '2026-12-10T08:00:00Z', {repeat: 'weekly'}),
];

for (const width of [1280, 390]) {
  await check(`los recordatorios se posponen una hora o hasta mañana, y los que se repiten no (${width} px)`, async () => {
    const page = await openPanel('/?section=recordatorios', async () => ({...DATA, reminders: REMINDERS}));
    await page.setViewportSize({width, height: 800});
    const posts = [];
    page.on('request', (request) => request.method() === 'POST' && request.url().includes('resource=reminders') && posts.push(request.postDataJSON()));
    await page.getByRole('group', {name: 'Posponer Llamar a Juan'}).waitFor();
    // «Mañana 9:00» solo para el de hoy: en el de dentro de tres días lo adelantaría.
    assert.equal(await page.getByRole('group', {name: 'Posponer Llamar a Juan'}).getByRole('button').count(), 2);
    assert.deepEqual(await page.getByRole('group', {name: 'Posponer Revisar el contrato'}).getByRole('button').allTextContents(), ['+1 h']);
    assert.equal(await page.getByRole('group', {name: 'Posponer Sacar la basura'}).count(), 0);
    if (width === 390) {
      const heights = await settledHeights(page.locator('.reminder-postpone .secondary'));
      assert.ok(heights.length === 3 && heights.every((height) => height >= 44), `botones táctiles de ${heights.join(', ')} px`);
    }
    await page.getByRole('group', {name: 'Posponer Llamar a Juan'}).getByRole('button', {name: '+1 h'}).click();
    await page.getByText('Recordatorio pospuesto.').waitFor();
    assert.deepEqual(posts, [{id: 1, postpone: '1h'}]);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({path: `/tmp/recordatorios-${width}.png`});
    await page.close();
  });
}

await closeBrowser();
