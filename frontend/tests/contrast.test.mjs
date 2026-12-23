import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const luminance = (hex) => {
  const [red, green, blue] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};
const contrastOnWhite = (hex) => 1.05 / (luminance(hex) + 0.05);
/** El color de la última regla con ese selector: la que gana al apilarse las hojas de este fichero. */
const lastColorOf = (selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = [...css.matchAll(new RegExp(`(?:^|[},])${escaped}\\{color:(#[0-9a-f]{6})`, 'gi'))];
  assert.ok(matches.length > 0, `no hay regla de color para ${selector}`);
  return matches.at(-1)[1];
};

test('las cifras negativas de Finanzas y la fecha de las notas llegan al contraste AA (4,5) sobre las tarjetas blancas', () => {
  for (const selector of ['.negative', '.note small']) {
    const color = lastColorOf(selector);
    assert.ok(contrastOnWhite(color) >= 4.5, `${selector} (${color}) tiene contraste ${contrastOnWhite(color).toFixed(2)}`);
  }
});
