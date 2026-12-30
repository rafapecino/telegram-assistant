/** Si el menú lateral está oculto en escritorio; se recuerda entre visitas, como en VS Code o Notion. */
export const SIDEBAR_HIDDEN_KEY = 'sidebar-hidden';

export function readSidebarHidden(storage: Pick<Storage, 'getItem'> = window.localStorage): boolean {
  try {
    return storage.getItem(SIDEBAR_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeSidebarHidden(isHidden: boolean, storage: Pick<Storage, 'setItem'> = window.localStorage): void {
  try {
    storage.setItem(SIDEBAR_HIDDEN_KEY, isHidden ? '1' : '0');
  } catch { /* Sin almacenamiento el menú funciona igual, solo que no recuerda la elección. */ }
}

interface Span { top: number; bottom: number }

/**
 * A qué posición hay que desplazar el menú para que el grupo abierto se vea entero, moviéndolo lo mínimo: antes el menú
 * saltaba siempre al grupo y dejaba medio cortadas las secciones de arriba. Si el grupo no cabe, gana su cabecera.
 */
export function scrollToReveal(currentScroll: number, view: Span, group: Span): number {
  let shift = Math.max(0, group.bottom - view.bottom);
  if (group.top - shift < view.top) shift = group.top - view.top;
  return Math.max(0, currentScroll + shift);
}
