const shortDate = (date: string) =>
  new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));

/**
 * Título de una semana de la Agenda: «28 dic – 3 ene». Lleva cada mes porque una semana puede cruzar de mes (y de año);
 * el año solo se añade fuera del año en curso, para no ensuciar el caso normal.
 */
export function weekRangeTitle(from: string, to: string, today: string): string {
  const range = `${shortDate(from)} – ${shortDate(to)}`;
  return from.slice(0, 4) === today.slice(0, 4) ? range : `${range} ${to.slice(0, 4)}`;
}
