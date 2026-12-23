const FOCUSABLE='a[href],button:not(:disabled),summary,input:not(:disabled)';

/**
 * Mete el foco en `container`, lo retiene al tabular y, al terminar, lo devuelve a quien lo tenía.
 * Para el menú lateral del móvil, que se abre sobre el contenido como un diálogo.
 */
export function trapFocus(container:HTMLElement,initialFocus:HTMLElement|null):()=>void{
  const opener=document.activeElement instanceof HTMLElement?document.activeElement:null;
  // Los grupos del menú plegados no se pueden enfocar: se descartan los elementos que no se ven.
  const reachable=()=>[...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(element=>element.checkVisibility());
  (initialFocus??reachable()[0])?.focus();
  const keepInside=(event:KeyboardEvent)=>{
    if(event.key!=='Tab')return;
    const items=reachable();if(!items.length)return;
    const first=items[0],last=items[items.length-1],active=document.activeElement;
    if(!container.contains(active)){event.preventDefault();first.focus()}
    else if(event.shiftKey&&active===first){event.preventDefault();last.focus()}
    else if(!event.shiftKey&&active===last){event.preventDefault();first.focus()}
  };
  document.addEventListener('keydown',keepInside);
  return ()=>{
    document.removeEventListener('keydown',keepInside);
    // Si se ha navegado, la sección nueva ya se ha quedado con el foco y no se le quita.
    const hasLostFocus=document.activeElement===document.body||container.contains(document.activeElement);
    if(hasLostFocus&&opener?.isConnected)opener.focus();
  };
}
