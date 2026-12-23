// Luna llena y cambios de estación, calculados (Meeus, «Astronomical Algorithms») para no apuntar fechas cada año.
// El error es de unos minutos: solo importa el día.
const RADIANS = Math.PI / 180;
/** De día juliano en tiempo terrestre a milisegundos UTC (69 s de diferencia en esta década). */
const toMilliseconds = (julianDay: number) => (julianDay - 2440587.5) * 86_400_000 - 69_000;
const madridDate = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Madrid'});

// [coeficiente en días, y cuántas veces entra cada ángulo: anomalía del Sol, anomalía de la Luna y latitud de la Luna].
const MOON_TERMS = [
  [-.40614, 0, 1, 0], [.17302, 1, 0, 0], [.01614, 0, 2, 0], [.01043, 0, 0, 2], [.00734, -1, 1, 0], [-.00515, 1, 1, 0], [.00209, 2, 0, 0], [-.00111, 0, 1, -2],
];

/** Instante de la luna llena número `lunation` desde enero de 2000. */
function fullMoon(lunation: number): number {
  const k = lunation + .5, sun = 2.5534 + 29.1053567 * k, moon = 201.5643 + 385.81693528 * k, latitude = 160.7108 + 390.67050284 * k;
  const correction = MOON_TERMS.reduce((sum, [size, s, m, l]) => sum + size * Math.sin((s * sun + m * moon + l * latitude) * RADIANS), 0);
  return toMilliseconds(2451550.09766 + 29.530588861 * k + correction);
}

export function isFullMoonDay(date: string): boolean {
  const lunation = Math.round((Date.parse(date) / 86_400_000 + 2440588 - 2451550.09766) / 29.530588861 - .5);
  return [-1, 0, 1].some((shift) => madridDate.format(fullMoon(lunation + shift)) === date);
}

/** Fase de la luna en ese instante: 0 nueva, .25 creciente, .5 llena, .75 menguante. */
export function moonPhase(now: Date): number {
  let lunation = Math.floor((now.getTime() / 86_400_000 + 2440588 - 2451550.09766) / 29.530588861);
  while (fullMoon(lunation) > now.getTime()) lunation--;
  while (fullMoon(lunation + 1) <= now.getTime()) lunation++;
  const last = fullMoon(lunation), next = fullMoon(lunation + 1);
  return (.5 + (now.getTime() - last) / (next - last)) % 1;
}

export type Season = 'primavera' | 'verano' | 'otono' | 'invierno';
// Instante medio de cada cambio: día juliano del año 2000 y cuánto avanza por milenio.
const SEASONS: [Season, number, number, number][] = [
  ['primavera', 2451623.80984, 365242.37404, .05169], ['verano', 2451716.56767, 365241.62603, .00325],
  ['otono', 2451810.21715, 365242.01767, -.11575], ['invierno', 2451900.05952, 365242.74049, -.06223],
];
// Tirón de la Luna y los planetas: [tamaño, desfase, velocidad], los mayores.
const SEASON_TERMS = [
  [485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112], [156, 73.14, 45036.886], [136, 171.52, 22518.443],
  [77, 222.54, 65928.934], [74, 296.72, 3034.906], [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
];

/** La estación que empieza ese día, o null. */
export function seasonStartingOn(date: string): Season | null {
  const millennium = (Number(date.slice(0, 4)) - 2000) / 1000;
  return SEASONS.find(([, base, pace, drift]) => {
    const mean = base + pace * millennium + drift * millennium ** 2, century = (mean - 2451545) / 36525;
    const pull = SEASON_TERMS.reduce((sum, [size, offset, speed]) => sum + size * Math.cos((offset + speed * century) * RADIANS), 0);
    return madridDate.format(toMilliseconds(mean + pull * .00001)) === date;
  })?.[0] ?? null;
}
