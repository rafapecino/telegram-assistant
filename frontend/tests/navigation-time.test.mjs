import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTION_ROUTES, sectionFromSearch, sectionSearch, initialSection, readLastSeen, markLastSeen, hasBeenAway, AWAY_RETURN_MS, LAST_SEEN_KEY } from '../src/navigation.ts';
import { nextHourInMadrid, periodStart } from '../src/form-time.ts';

test('cada sección conserva su destino al abrir o recargar el enlace', () => {
  for (const section of Object.keys(SECTION_ROUTES)) {
    assert.equal(sectionFromSearch(sectionSearch('', section)), section);
  }
});
test('una URL desconocida abre Inicio y se conservan otros parámetros', () => {
  assert.equal(sectionFromSearch('?section=desconocida'), 'overview');
  assert.equal(sectionFromSearch(''), 'overview');
  const search = sectionSearch('?source=bookmark&section=agenda', 'reminders');
  assert.equal(new URLSearchParams(search).get('source'), 'bookmark');
  assert.equal(sectionFromSearch(search), 'reminders');
});
test('propone la próxima hora, con la fecha correcta al pasar medianoche', () => {
  assert.deepEqual(nextHourInMadrid(new Date('2026-10-28T13:15:00Z')), {date:'2026-10-28',time:'15:00'});
  assert.deepEqual(nextHourInMadrid(new Date('2026-10-28T22:30:00Z')), {date:'2026-10-29',time:'00:00'});
});
test('la próxima hora respeta el cambio de horario de Madrid', () => {
  assert.deepEqual(nextHourInMadrid(new Date('2026-03-29T00:30:00Z')), {date:'2026-03-29',time:'03:00'});
  assert.deepEqual(nextHourInMadrid(new Date('2026-10-25T00:30:00Z')), {date:'2026-10-25',time:'02:00'});
});

test('sin sección en la URL se abre Inicio y un enlace explícito se respeta', () => {
  const now = 10 * AWAY_RETURN_MS;
  assert.equal(initialSection('', false, null, now), 'overview');
  assert.equal(initialSection('?section=recordatorios', false, null, now), 'reminders');
  // Un enlace nuevo o un marcador no se tocan aunque se haya estado fuera mucho rato.
  assert.equal(initialSection('?section=recordatorios', false, now - 2 * AWAY_RETURN_MS, now), 'reminders');
});
test('una página restaurada tras mucho rato fuera abre Inicio; con poco rato, no', () => {
  const now = 10 * AWAY_RETURN_MS;
  assert.equal(initialSection('?section=agenda', true, now - AWAY_RETURN_MS, now), 'overview');
  assert.equal(initialSection('?section=agenda', true, now - AWAY_RETURN_MS + 1, now), 'calendar');
  assert.equal(initialSection('?section=agenda', true, null, now), 'calendar');
});
test('hasBeenAway exige un instante guardado y que pase el plazo', () => {
  assert.equal(hasBeenAway(null, 1e12), false);
  assert.equal(hasBeenAway(1000, 1000 + AWAY_RETURN_MS - 1), false);
  assert.equal(hasBeenAway(1000, 1000 + AWAY_RETURN_MS), true);
});
test('la navegación funciona aunque el dispositivo bloquee el almacenamiento', () => {
  globalThis.window = {get localStorage(){throw new Error('Storage unavailable')}};
  assert.equal(readLastSeen(), null);
  assert.doesNotThrow(() => markLastSeen(1000));
  delete globalThis.window;
});
test('solo se guarda el instante de la última vez; un valor corrupto se ignora', () => {
  const saved = new Map();
  globalThis.window = {localStorage:{getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)}};
  markLastSeen(1234);
  assert.equal(readLastSeen(), 1234);
  assert.deepEqual([...saved], [[LAST_SEEN_KEY, '1234']]);
  saved.set(LAST_SEEN_KEY, 'basura');
  assert.equal(readLastSeen(), null);
  delete globalThis.window;
});

test('el periodo empieza el mismo día en la carga, la gráfica y el filtro, en hora de Madrid', () => {
  assert.equal(periodStart(90, new Date('2026-12-09T09:00:00Z')), '2026-09-11');
  // A las 00:30 de Madrid ya es día 10, aunque en UTC siga siendo 9.
  assert.equal(periodStart(90, new Date('2026-12-09T23:30:00Z')), '2026-09-12');
  assert.equal(periodStart(7, new Date('2026-12-09T09:00:00Z')), '2026-12-03');
});
