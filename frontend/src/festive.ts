/** Gorros dibujados en FestiveDecor: no existen como emoji. */
export const DRAWN_HATS = ['santa', 'witch', 'party', 'chulapo'] as const;
export type DrawnHat = typeof DRAWN_HATS[number];
type Passer = {emoji: string; rider?: string};
export type FestiveTheme = {
  id: string;
  /** Uno de los dibujados o un emoji. Los días que no son de fiesta no llevan. */
  hat?: DrawnHat | string;
  /** En el borde superior del chat. */
  ornaments: string[];
  /** Lo que cruza el cielo, en el orden en que se ve de izquierda a derecha. */
  passers?: Passer[];
  /** Los aviones miran a la derecha; los animales, a la izquierda. */
  isHeadingRight?: boolean;
  isSilhouette?: boolean;
};

const CAMEL = {emoji: '🐪', rider: '👑'}, BAT = {emoji: '🦇'}, PLANE = {emoji: '✈️'}, DEER = {emoji: '🦌'}, BALLOON = {emoji: '🎈'};

// [desde, hasta, detalles], con mes y día. Gana el primero que coincide: por eso los Inocentes van antes que la Navidad.
const FIXED: [string, string, FestiveTheme][] = [
  ['12-28', '12-28', {id: 'inocentes', hat: 'party', ornaments: ['🃏', '🤡'], passers: [BALLOON, {emoji: '🤡'}, BALLOON]}],
  ['12-31', '12-31', {id: 'nochevieja', hat: 'party', ornaments: ['🍇', '🥂'], passers: [{emoji: '✨'}, {emoji: '🥂'}, {emoji: '✨'}]}],
  ['01-01', '01-01', {id: 'ano-nuevo', hat: 'party', ornaments: ['🎉', '🥂'], passers: [BALLOON, {emoji: '🎉'}, BALLOON]}],
  ['01-02', '01-06', {id: 'reyes', hat: '👑', ornaments: ['🎁', '🌟'], passers: [{emoji: '🌟'}, CAMEL, CAMEL, CAMEL], isSilhouette: true}],
  ['12-20', '12-30', {id: 'navidad', hat: 'santa', ornaments: ['🎄', '🎁'], passers: [DEER, DEER, DEER, {emoji: '🛷', rider: '🎅'}], isSilhouette: true}],
  ['02-14', '02-14', {id: 'san-valentin', ornaments: ['💘', '🌹'], passers: [{emoji: '💕'}, {emoji: '💌'}, {emoji: '🕊️'}]}],
  ['03-19', '03-19', {id: 'padre', hat: '🎩', ornaments: ['👔', '❤️'], passers: [BALLOON, {emoji: '❤️'}, BALLOON]}],
  ['05-01', '05-01', {id: 'trabajo', ornaments: ['⛑️', '🛠️']}],
  ['05-02', '05-02', {id: 'madrid', ornaments: ['🐻', '🍓'], passers: [{emoji: '🍓'}, {emoji: '🐻'}, {emoji: '🍓'}]}],
  ['05-15', '05-15', {id: 'san-isidro', hat: 'chulapo', ornaments: ['🌸', '🪭'], passers: [{emoji: '💃'}, {emoji: '🕺'}]}],
  ['08-15', '08-15', {id: 'paloma', hat: 'chulapo', ornaments: ['🪭', '💃'], passers: [{emoji: '🕊️'}, {emoji: '🕊️'}], isSilhouette: true}],
  ['10-12', '10-12', {id: 'fiesta-nacional', ornaments: ['🇪🇸'], passers: [PLANE, PLANE, PLANE], isHeadingRight: true, isSilhouette: true}],
  ['10-28', '10-31', {id: 'halloween', hat: 'witch', ornaments: ['🎃', '👻'], passers: [BAT, BAT, {emoji: '👻'}, BAT], isSilhouette: true}],
  ['11-01', '11-01', {id: 'todos-los-santos', ornaments: ['🕯️', '💐']}],
  ['11-09', '11-09', {id: 'almudena', ornaments: ['💐', '🐻'], passers: [{emoji: '🕊️'}], isSilhouette: true}],
  ['12-06', '12-06', {id: 'constitucion', ornaments: ['🇪🇸', '📜']}],
  ['12-08', '12-08', {id: 'inmaculada', ornaments: ['✨', '💐'], passers: [{emoji: '🕊️'}], isSilhouette: true}],
];
const EASTER: FestiveTheme = {id: 'semana-santa', ornaments: ['🕯️', '🌿'], passers: [{emoji: '🕊️'}], isSilhouette: true};
const MOTHERS_DAY: FestiveTheme = {id: 'madre', hat: '🌸', ornaments: ['💐', '❤️'], passers: [{emoji: '🦋'}, {emoji: '🦋'}]};
const BIRTHDAY: FestiveTheme = {id: 'cumpleanos', hat: 'party', ornaments: ['🎂', '🎁'], passers: [BALLOON, {emoji: '🎁'}, BALLOON]};
export const FESTIVE_THEMES = [...FIXED.map(([, , theme]) => theme), EASTER, MOTHERS_DAY, BIRTHDAY];

const DAY_MS = 86_400_000;

/** Domingo de Resurrección (algoritmo gregoriano anónimo), en milisegundos UTC: así no hay que apuntarlo cada año. */
function easterSunday(year: number): number {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), dayOfYear = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(dayOfYear / 31) - 1, dayOfYear % 31 + 1);
}

/** Los detalles de un día de Madrid («AAAA-MM-DD»), o null si es un día normal. Una fiesta gana a un cumpleaños. */
export function festiveTheme(date: string, birthdays: {day?: unknown; month?: unknown}[] = []): FestiveTheme | null {
  const monthDay = date.slice(5), [year, month, day] = date.split('-').map(Number);
  const fixed = FIXED.find(([from, to]) => monthDay >= from && monthDay <= to);
  if (fixed) return fixed[2];
  const time = Date.UTC(year, month - 1, day), daysToEaster = (easterSunday(year) - time) / DAY_MS;
  // De Jueves Santo al domingo.
  if (daysToEaster >= 0 && daysToEaster <= 3) return EASTER;
  if (month === 5 && day <= 7 && new Date(time).getUTCDay() === 0) return MOTHERS_DAY;
  return birthdays.some((b) => Number(b.month) === month && Number(b.day) === day) ? BIRTHDAY : null;
}
