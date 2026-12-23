import {isFullMoonDay, seasonStartingOn, type Season} from './astronomy.ts';
import type {SceneName} from './festive-scene.ts';

/** El tiempo de ahora (código de Open-Meteo) en el cielo de un día normal. null: no cambia nada. */
export function weatherScene(code: number | null): SceneName | null {
  if (code === null || code < 3) return null;
  if (code === 3) return 'nublado';
  if (code === 45 || code === 48) return 'niebla';
  if (code >= 95) return 'tormenta';
  if (code >= 71 && code <= 77 || code === 85 || code === 86) return 'nevada';
  if (code >= 51 && code <= 57) return 'llovizna';
  return code >= 61 && code <= 82 ? 'lluvia' : null;
}

/** Gorros dibujados en FestiveDecor. */
export type Hat = 'santa' | 'witch' | 'party' | 'chulapo' | 'crown' | 'flower';
export type FestiveTheme = {
  id: string;
  /** Lo que pasa en el cielo (festive-scene.ts). */
  scene: SceneName;
  /** En la esquina del chat y en el avatar. Los días que no son de fiesta no llevan. */
  hat?: Hat;
  /** Colores de la tira de luces del chat. */
  lights?: string[];
  /** La nieve cuaja encima de las tarjetas. */
  hasSnow?: boolean;
  /** Hoy hay luna llena: sale en el cielo, además de la escena del día. */
  hasFullMoon?: boolean;
};

const PARTY_LIGHTS = ['#ffcf4a', '#ff5d8f', '#5fd3ff', '#8be08b'];

// [desde, hasta, detalles], con mes y día. Gana el primero que coincide: por eso los Inocentes van antes que la Navidad.
const FIXED: [string, string, FestiveTheme][] = [
  ['12-28', '12-28', {id: 'inocentes', scene: 'inocentes', hat: 'party'}],
  ['12-31', '12-31', {id: 'nochevieja', scene: 'nochevieja', hat: 'party', lights: ['#ffd35c', '#fff3c4']}],
  ['01-01', '01-01', {id: 'ano-nuevo', scene: 'ano-nuevo', hat: 'party', lights: ['#ffd35c', '#fff3c4']}],
  ['01-02', '01-06', {id: 'reyes', scene: 'reyes', hat: 'crown', lights: ['#ffd35c', '#d6334c', '#35a873', '#8a5ad6']}],
  ['12-20', '12-30', {id: 'navidad', scene: 'navidad', hat: 'santa', lights: ['#ff4b4b', '#ffd35c', '#3fc27b', '#5fb7ff'], hasSnow: true}],
  ['02-14', '02-14', {id: 'san-valentin', scene: 'corazones', lights: ['#ff5d7e', '#ffc2d1']}],
  ['03-19', '03-19', {id: 'padre', scene: 'aviones'}],
  ['05-01', '05-01', {id: 'trabajo', scene: 'siesta'}],
  ['05-02', '05-02', {id: 'madrid', scene: 'madrid', lights: ['#e3202f', '#ffffff']}],
  ['05-15', '05-15', {id: 'san-isidro', scene: 'verbena', hat: 'chulapo', lights: PARTY_LIGHTS}],
  ['06-23', '06-24', {id: 'san-juan', scene: 'hogueras'}],
  ['08-11', '08-13', {id: 'perseidas', scene: 'estrellas-fugaces'}],
  ['12-13', '12-14', {id: 'geminidas', scene: 'estrellas-fugaces'}],
  ['08-15', '08-15', {id: 'paloma', scene: 'verbena', hat: 'chulapo', lights: PARTY_LIGHTS}],
  ['10-12', '10-12', {id: 'fiesta-nacional', scene: 'fiesta-nacional'}],
  ['10-28', '10-31', {id: 'halloween', scene: 'halloween', hat: 'witch', lights: ['#ff8a1f', '#9a5cff']}],
  ['11-01', '11-01', {id: 'todos-los-santos', scene: 'farolillos'}],
  ['11-09', '11-09', {id: 'almudena', scene: 'madrid'}],
  ['12-06', '12-06', {id: 'constitucion', scene: 'palomas'}],
  ['12-08', '12-08', {id: 'inmaculada', scene: 'palomas'}],
];
const EASTER: FestiveTheme = {id: 'semana-santa', scene: 'farolillos'};
const MOTHERS_DAY: FestiveTheme = {id: 'madre', scene: 'madre', hat: 'flower'};
const BIRTHDAY: FestiveTheme = {id: 'cumpleanos', scene: 'cumpleanos', hat: 'party', lights: PARTY_LIGHTS};
const SEASON_THEMES: Record<Season, FestiveTheme> = {
  primavera: {id: 'primavera', scene: 'primavera', hat: 'flower'},
  verano: {id: 'verano', scene: 'verano'},
  otono: {id: 'otono', scene: 'otono'},
  // Cae siempre en plena Navidad: conserva el gorro, las luces y la nieve.
  invierno: {...FIXED.find(([, , {id}]) => id === 'navidad')![2], id: 'invierno', scene: 'invierno'},
};
// Parcial en Madrid: tapa el 86 % del sol, de 9:46 a 12:02.
const ECLIPSE: FestiveTheme & {date: string} = {id: 'eclipse', scene: 'eclipse', date: '2027-08-02'};
const FULL_MOON: FestiveTheme = {id: 'luna-llena', scene: 'luna-llena'};
export const FESTIVE_THEMES = [...FIXED.map(([, , theme]) => theme), ...Object.values(SEASON_THEMES), EASTER, MOTHERS_DAY, BIRTHDAY, ECLIPSE, FULL_MOON];

const DAY_MS = 86_400_000;

/** Domingo de Resurrección (algoritmo gregoriano anónimo), en milisegundos UTC: así no hay que apuntarlo cada año. */
function easterSunday(year: number): number {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), dayOfYear = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(dayOfYear / 31) - 1, dayOfYear % 31 + 1);
}

type Birthday = {day?: unknown; month?: unknown};

/** Los detalles de un día de Madrid («AAAA-MM-DD»), o null si es un día normal. */
export function festiveTheme(date: string, birthdays: Birthday[] = []): FestiveTheme | null {
  const theme = themeOfDay(date, birthdays);
  if (!isFullMoonDay(date)) return theme;
  return {...(theme ?? FULL_MOON), hasFullMoon: true};
}

/** El primero que toque: cambio de estación, fiesta, Semana Santa, Día de la Madre o cumpleaños. */
function themeOfDay(date: string, birthdays: Birthday[]): FestiveTheme | null {
  if (date === ECLIPSE.date) return ECLIPSE;
  const season = seasonStartingOn(date);
  if (season) return SEASON_THEMES[season];
  const monthDay = date.slice(5), [year, month, day] = date.split('-').map(Number);
  const fixed = FIXED.find(([from, to]) => monthDay >= from && monthDay <= to);
  if (fixed) return fixed[2];
  const time = Date.UTC(year, month - 1, day), daysToEaster = (easterSunday(year) - time) / DAY_MS;
  // De Jueves Santo al domingo.
  if (daysToEaster >= 0 && daysToEaster <= 3) return EASTER;
  if (month === 5 && day <= 7 && new Date(time).getUTCDay() === 0) return MOTHERS_DAY;
  return birthdays.some((b) => Number(b.month) === month && Number(b.day) === day) ? BIRTHDAY : null;
}
