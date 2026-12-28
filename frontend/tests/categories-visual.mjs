// Cambiar la categoría de un gasto desde Finanzas > Movimientos, en Chromium con el backend simulado y datos inventados.
import assert from 'node:assert/strict';
import {check, closeBrowser, openPanel, settledHeights} from './panel-browser.mjs';

const CATEGORIES = ['Supermercado', 'Restaurantes', 'Transporte', 'Hogar', 'Suscripciones', 'Ocio', 'Salud', 'Compras', 'Otros'];
const MOVEMENTS = {
  items: [
    {kind: 'expense', id: 11, booking_date: '2026-12-05', description: 'TIENDA INVENTADA 0123', category: 'Otros', amount: '23.40'},
    {kind: 'income', id: 3, booking_date: '2026-12-01', description: 'EMPRESA FALSA SL', category: 'Ingresos', amount: '1500.00'},
  ],
  totals: {expense_count: 1, income_count: 1, spent: 23.4, earned: 1500},
};

for (const width of [1280, 390]) {
  await check(`la categoría de un gasto se cambia y se recuerda; la de un ingreso no (${width} px)`, async () => {
    const page = await openPanel('/?section=finanzas', undefined, {expense_categories: CATEGORIES, movements: MOVEMENTS});
    await page.setViewportSize({width, height: 800});
    // Con otra anchura el panel cambia de diseño al recibir el aviso del navegador; sin recargar, la prueba corría contra uno u otro
    // según quién llegara antes. Recargado, nace ya con el ancho final y en el móvil «Buscar movimientos» está plegado.
    await page.reload();
    if (width === 390) await page.locator('summary', {hasText: 'Buscar movimientos'}).click();
    const posts = [];
    page.on('request', (request) => request.method() === 'POST' && request.url().includes('resource=expense_category') && posts.push(request.postDataJSON()));
    const select = page.getByLabel('Categoría de TIENDA INVENTADA 0123');
    await select.scrollIntoViewIfNeeded();
    assert.equal(await select.inputValue(), 'Otros');
    assert.equal(await page.getByLabel('Categoría de EMPRESA FALSA SL').count(), 0);
    if (width === 390) assert.ok((await settledHeights(select))[0] >= 44);
    await select.selectOption('Hogar');
    await page.getByText(/Categoría guardada: «TIENDA INVENTADA 0123» pasa a Hogar\. La usaré en los próximos gastos de ese comercio\./).waitFor();
    assert.deepEqual(posts, [{id: 11, category: 'Hogar'}]);
    await page.screenshot({path: `/tmp/categorias-${width}.png`});
    await page.close();
  });
}

await closeBrowser();
