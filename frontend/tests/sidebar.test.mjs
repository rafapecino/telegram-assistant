import test from 'node:test';
import assert from 'node:assert/strict';
import { readSidebarHidden, writeSidebarHidden, scrollToReveal, SIDEBAR_HIDDEN_KEY } from '../src/sidebar.ts';

const view = { top: 100, bottom: 500 };

test('si el grupo ya se ve entero, el menú no se mueve', () => {
  assert.equal(scrollToReveal(40, view, { top: 200, bottom: 400 }), 40);
});
test('si el grupo se sale por abajo, se desplaza justo lo que falta', () => {
  assert.equal(scrollToReveal(0, view, { top: 300, bottom: 560 }), 60);
});
test('si el grupo es más alto que el menú, la cabecera queda arriba', () => {
  assert.equal(scrollToReveal(0, view, { top: 300, bottom: 900 }), 200);
});
test('si la cabecera queda por encima, se sube hasta verla y nunca por debajo de cero', () => {
  assert.equal(scrollToReveal(80, view, { top: 60, bottom: 200 }), 40);
  assert.equal(scrollToReveal(10, view, { top: 20, bottom: 200 }), 0);
});

test('el menú oculto se recuerda y, sin almacenamiento, se ve', () => {
  const saved = new Map();
  const storage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  assert.equal(readSidebarHidden(storage), false);
  writeSidebarHidden(true, storage);
  assert.equal(saved.get(SIDEBAR_HIDDEN_KEY), '1');
  assert.equal(readSidebarHidden(storage), true);
  writeSidebarHidden(false, storage);
  assert.equal(readSidebarHidden(storage), false);
  const broken = { getItem() { throw new Error('sin acceso'); }, setItem() { throw new Error('sin acceso'); } };
  assert.equal(readSidebarHidden(broken), false);
  assert.doesNotThrow(() => writeSidebarHidden(true, broken));
});
