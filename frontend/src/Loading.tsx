/** Hueco con la forma de lo que va a llegar: al cargar, la tarjeta no pega un salto. El texto es para lectores de pantalla. */
export function Loading({text}:{text:string}){
  return <div className="loading" role="status"><span className="sr-only">{text}</span><i/><i/><i/></div>;
}

/** Pantalla de arranque. Su HTML está también en index.html, con las mismas clases, para que no haya un salto al empezar React. */
export function BootSplash(){
  return <div className="boot-splash" role="status"><img src="/icon-192.png" alt="" width="72" height="72"/><span className="sr-only">Cargando…</span></div>;
}

/** Título del Inicio mientras se decide la frase: dos barras con el alto aproximado de dos líneas, para que no se mueva todo al llegar. */
export function GreetingPlaceholder(){
  return <span className="greeting-placeholder"><span className="sr-only">Preparando tu saludo…</span><i className="skeleton-bar" aria-hidden="true"/><i className="skeleton-bar" aria-hidden="true"/></span>;
}
