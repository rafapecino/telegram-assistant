import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isFullMoonDay, seasonStartingOn} from '../src/astronomy.ts';
import {FESTIVE_THEMES, festiveTheme} from '../src/festive.ts';
import {fullMoon, SCENES} from '../src/festive-scene.ts';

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

test('las estaciones y la luna llena salen de su cálculo, con la fecha de Madrid', () => {
  // Contrastado con PyEphem. Las tres últimas lunas caen a menos de media hora de la medianoche.
  for (const date of ['2026-12-24', '2027-01-22', '2027-02-21', '2027-09-16', '2029-12-20', '2030-12-09', '2031-11-29']) assert.ok(isFullMoonDay(date), date);
  for (const date of ['2026-12-23', '2026-12-25', '2027-02-20', '2029-12-21', '2031-11-28']) assert.ok(!isFullMoonDay(date), date);
  const seasons = {'2027-03-20': 'primavera', '2027-06-21': 'verano', '2027-09-23': 'otono', '2027-12-22': 'invierno', '2028-06-20': 'verano', '2038-09-23': 'otono', '2027-06-20': null};
  for (const [date, season] of Object.entries(seasons)) assert.equal(seasonStartingOn(date), season, date);
  assert.equal(idOf('2027-12-22'), 'invierno');
  assert.equal(idOf('2027-01-22'), 'luna-llena');
  // En Nochebuena de 2026 hay luna llena: se queda la escena de Navidad y se le suma la luna.
  assert.equal(idOf('2026-12-24'), 'navidad');
  assert.equal(festiveTheme('2026-12-24').hasFullMoon, true);
  assert.equal(festiveTheme('2026-12-25').hasFullMoon, undefined);
});

/** Un lienzo de mentira que falla si le llega una coordenada que no es un número y cuenta lo que se pinta. */
function fakeContext() {
  const calls = {count: 0};
  const context = new Proxy({}, {
    get: (target, name) => target[name] ?? ((...values) => {
      calls.count++;
      for (const value of values) if (typeof value === 'number') assert.ok(Number.isFinite(value), `${String(name)}(${values})`);
      return {addColorStop: () => {}};
    }),
    set: (target, name, value) => { target[name] = value; return true; },
  });
  return {context, calls};
}

test('todas las escenas se usan y pintan dos minutos sin romperse ni acumular cosas', () => {
  assert.deepEqual(new Set(FESTIVE_THEMES.map(({scene}) => scene)), new Set(Object.keys(SCENES)));
  for (const [name, create] of Object.entries({...SCENES, luna: () => [fullMoon()]})) {
    const painters = create();
    let most = 0;
    for (let frame = 0; frame < 1200; frame++) {
      const {context, calls} = fakeContext();
      // A mitad se baja por la página: la primera tarjeta deja de verse.
      const stage = {width: 390, height: 844, ground: frame < 700 ? 135 : null, ceiling: 0, scale: .85, isNight: frame % 2 === 0};
      for (const painter of painters) painter(context, stage, .1, frame * .1);
      most = Math.max(most, calls.count);
    }
    assert.ok(most > 0 && most < 6000, `${name}: ${most} trazos en un fotograma`);
  }
});
