/** La URL identifica la sección sin incluir datos del panel. */
export const SECTION_ROUTES = {
  overview: 'inicio', finances: 'finanzas', reminders: 'recordatorios',
  shopping_items: 'compra', deliveries: 'pedidos', birthdays: 'cumpleanos', habits: 'habitos',
  weight: 'peso', calendar: 'agenda', weather: 'tiempo', memory: 'memoria',
  notes: 'notas', settings: 'ajustes', news: 'noticias', markets: 'mercados', prices: 'precios',
  transit: 'transporte', automations: 'automatizaciones', goals: 'objetivos', documents: 'documentos', spaces: 'compartido', word: 'palabra',
} as const;
export type Section = keyof typeof SECTION_ROUTES;

export function sectionFromSearch(search: string): Section {
  const route = new URLSearchParams(search).get('section');
  return (Object.keys(SECTION_ROUTES) as Section[]).find(section => SECTION_ROUTES[section] === route) ?? 'overview';
}

export function sectionSearch(search: string, section: Section): string {
  const params = new URLSearchParams(search);
  params.set('section', SECTION_ROUTES[section]);
  return `?${params.toString()}`;
}

/** Pasado este rato fuera de la app, al volver se abre Inicio en vez de donde se dejó. */
export const AWAY_RETURN_MS = 30 * 60_000;
export const LAST_SEEN_KEY = 'assistant.panel.last-seen.v1';

export function hasBeenAway(lastSeenAt: number | null, now: number): boolean {
  return lastSeenAt !== null && now - lastSeenAt >= AWAY_RETURN_MS;
}
export function readLastSeen(): number | null {
  try {
    const stored = Number(window.localStorage.getItem(LAST_SEEN_KEY));
    return Number.isFinite(stored) && stored > 0 ? stored : null;
  } catch { return null; }
}
export function markLastSeen(now: number): void {
  try { window.localStorage.setItem(LAST_SEEN_KEY, String(now)); } catch { /* Navegación disponible sin almacenamiento. */ }
}

/**
 * Sin sección en la URL (la app instalada abre /) se abre Inicio. Una URL explícita gana, salvo que sea una página
 * restaurada (recarga, pestaña descartada o reabierta por el sistema) tras mucho rato fuera: ahí la URL es solo
 * donde se quedó, no un enlace elegido. Un marcador o un enlace nuevo nunca se tocan.
 */
export function initialSection(search: string, isRestoredPage: boolean, lastSeenAt: number | null, now: number): Section {
  if (isRestoredPage && hasBeenAway(lastSeenAt, now)) return 'overview';
  return sectionFromSearch(search);
}
export function isRestoredPage(): boolean {
  const navigationType = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
  return navigationType === 'reload' || navigationType === 'back_forward' || Boolean((document as {wasDiscarded?: boolean}).wasDiscarded);
}
