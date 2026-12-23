import assert from 'node:assert/strict';
import {test} from 'node:test';
import {FESTIVE_THEMES, festiveTheme} from '../src/festive.ts';

const idOf = (date, birthdays) => festiveTheme(date, birthdays)?.id ?? null;

test('cada fecha señalada tiene sus detalles y los días normales ninguno', () => {
  const expected = {
    '2026-12-19': null, '2026-12-20': 'navidad', '2026-12-25': 'navidad', '2026-12-28': 'inocentes', '2026-12-30': 'navidad',
    '2026-12-31': 'nochevieja', '2027-01-01': 'ano-nuevo', '2027-01-02': 'reyes', '2027-01-06': 'reyes', '2027-01-07': null,
    '2027-02-14': 'san-valentin', '2027-03-19': 'padre', '2027-05-01': 'trabajo', '2027-05-15': 'san-isidro', '2027-08-15': 'paloma',
    '2027-10-12': 'fiesta-nacional', '2027-10-31': 'halloween', '2027-11-01': 'todos-los-santos', '2027-11-09': 'almudena',
    '2027-12-06': 'constitucion', '2027-12-07': null, '2027-12-08': 'inmaculada',
  };
  for (const [date, id] of Object.entries(expected)) assert.equal(idOf(date), id, date);
});

test('Semana Santa y el Día de la Madre cambian de fecha cada año', () => {
  // Las mismas fechas de Jueves y Viernes Santo que tiene special-days.ts.
  for (const date of ['2026-04-02', '2026-04-03', '2027-03-25', '2027-03-26', '2027-03-28']) assert.equal(idOf(date), 'semana-santa', date);
  for (const date of ['2026-04-01', '2026-04-06', '2027-03-24', '2027-03-29']) assert.equal(idOf(date), null, date);
  assert.equal(idOf('2026-05-03'), 'madre');
  assert.equal(idOf('2027-05-09'), null);
  // En 2027 el primer domingo de mayo cae el 2: gana el Día de la Comunidad.
  assert.equal(idOf('2027-05-02'), 'madrid');
});

test('un cumpleaños se celebra salvo que ese día ya sea fiesta', () => {
  const birthdays = [{day: 9, month: 2}, {day: '25', month: '12'}];
  assert.equal(idOf('2027-02-09', birthdays), 'cumpleanos');
  assert.equal(idOf('2027-02-10', birthdays), null);
  assert.equal(idOf('2026-12-25', birthdays), 'navidad');
  assert.equal(new Set(FESTIVE_THEMES.map(({id}) => id)).size, FESTIVE_THEMES.length);
});
