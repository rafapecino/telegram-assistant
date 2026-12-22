// Historial del chat, Inicio y avisos del asistente en un navegador de verdad, con datos inventados.
// Uso: npm run test:visual
import assert from 'node:assert/strict';
import {API_HOST, check, closeBrowser, DATA, openPanel, TODAY} from './panel-browser.mjs';

await check('el chat pliega los días anteriores y deja a la vista la pregunta que aún se puede contestar', async () => {
  const buttons = (date) => [[{text: '✅ Sí', callback_data: `habit:yes:2:${date}`}, {text: '❌ No', callback_data: `habit:no:2:${date}`}]];
  const page = await openPanel('/', undefined, {chat_messages: [
    {role: 'assistant', text: 'Pregunta vieja sin contestar', created_at: '2026-12-06T18:00:00Z'},
    {role: 'assistant', text: '¿Has hecho «Correr» hoy, martes 8 de diciembre?', buttons: buttons('2026-12-08'), created_at: '2026-12-08T18:00:00Z'},
  ]});
  await page.setViewportSize({width: 360, height: 780});
  await page.getByRole('button', {name: '✅ Sí'}).waitFor();
  assert.equal(await page.getByText('Pregunta vieja sin contestar').isVisible(), false);
  await page.getByText('Días anteriores · 1 mensaje').click();
  assert.equal(await page.getByText('Pregunta vieja sin contestar').isVisible(), true);
  await page.getByText('domingo, 6 de diciembre').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.close();
});

await closeBrowser();
