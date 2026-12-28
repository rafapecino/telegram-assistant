import test from 'node:test';
import assert from 'node:assert/strict';
import { weekRangeTitle } from '../src/agenda-title.ts';

test('la semana que cruza de año enseña los dos meses y no el mes del final', () => {
  assert.equal(weekRangeTitle('2026-12-28', '2027-01-03', '2026-12-28'), '28 dic – 3 ene');
});

test('una semana dentro de un mes también lleva ambos días con su mes', () => {
  assert.equal(weekRangeTitle('2026-12-07', '2026-12-13', '2026-12-09'), '7 dic – 13 dic');
});

test('fuera del año en curso se añade el año', () => {
  assert.equal(weekRangeTitle('2027-01-04', '2027-01-10', '2026-12-28'), '4 ene – 10 ene 2027');
});
