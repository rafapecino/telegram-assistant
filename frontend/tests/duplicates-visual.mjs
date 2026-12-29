// Gastos apuntados a mano que el banco también trae, en Chromium con el backend simulado y datos inventados.
import assert from 'node:assert/strict';
import {check, closeBrowser, openPanel, settledHeights} from './panel-browser.mjs';

const pair = (id, amount, description) => ({
  manual: {id, booking_date: '2026-12-05', amount, description},
  bank: {id: id + 100, booking_date: '2026-12-06', amount, description: `COMPRA ${description.toUpperCase()}`},
  isSameDay: false,
});
const fitsWidth = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** Un servidor de mentira con memoria: enlazar saca la pareja de la lista y la pasa a «Ya enlazados». */
async function openFinances(width) {
  let review = {pairs: [pair(1, 15, 'Comida ficticia'), pair(2, 8.5, 'Cine inventado')], linked: [], days: 60};
  const posts = [];
  const page = await openPanel('/?section=finanzas', undefined, {
    expense_duplicates: () => review,
    expense_duplicate: () => ({ok: true}),
  });
  await page.setViewportSize({width, height: 900});
  await page.route(/resource=expense_duplicate(?!s)/, (route) => {
    const body = route.request().postDataJSON();
    posts.push(body);
    const chosen = review.pairs.find((candidate) => candidate.manual.id === body.manual_id) ?? review.linked.find((candidate) => candidate.manual.id === body.manual_id);
    if (body.decision === 'link') review = {...review, pairs: review.pairs.filter((candidate) => candidate !== chosen), linked: [chosen]};
    if (body.decision === 'unlink') review = {...review, linked: [], pairs: [chosen, ...review.pairs]};
    if (body.decision === 'dismiss') review = {...review, pairs: review.pairs.filter((candidate) => candidate !== chosen)};
    return route.fulfill({json: {ok: true}});
  });
  await page.reload();
  return {page, posts};
}

for (const width of [390, 1280]) {
  await check(`enlazar, descartar y deshacer parejas de gastos a ${width} px`, async () => {
    const {page, posts} = await openFinances(width);
    await page.getByText('Lo apuntaste: Comida ficticia').waitFor();
    await page.getByRole('button', {name: 'Es el mismo gasto: Comida ficticia', exact: true}).click();
    await page.getByText('Enlazados: ahora cuenta una sola vez.').waitFor();
    await page.getByRole('button', {name: 'No es el mismo gasto: Cine inventado'}).click();
    await page.getByText('Anotado: no te lo vuelvo a proponer.').waitFor();
    await page.getByText('Ya enlazados (1)').click();
    await page.getByRole('button', {name: 'Deshacer el enlace: Comida ficticia'}).click();
    await page.getByText('Enlace deshecho: vuelven a contar los dos.').waitFor();
    assert.deepEqual(posts, [
      {manual_id: 1, bank_id: 101, decision: 'link'},
      {manual_id: 2, bank_id: 102, decision: 'dismiss'},
      {manual_id: 1, bank_id: 101, decision: 'unlink'},
    ]);
    assert.equal(await fitsWidth(page), true);
    await page.close();
  });
}

await check('los botones se pueden pulsar con el dedo (44 px) y no hay panel sin parejas', async () => {
  const {page} = await openFinances(390);
  await page.getByText('Lo apuntaste: Comida ficticia').waitFor();
  const heights = await settledHeights(page.getByRole('button', {name: /^(Es el mismo gasto|No es el mismo gasto): /}));
  assert.equal(heights.length, 4);
  assert.ok(heights.every((height) => height >= 44), `alturas: ${heights}`);
  await page.close();
  const empty = await openPanel('/?section=finanzas', undefined, {expense_duplicates: {pairs: [], linked: [], days: 60}});
  await empty.getByText('Balance de caja').first().waitFor();
  assert.equal(await empty.getByText('Gastos que quizá cuentan dos veces').count(), 0);
  await empty.close();
});

await closeBrowser();
