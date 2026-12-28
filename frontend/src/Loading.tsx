import {useEffect,useState} from 'react';
/** Hueco con la forma de lo que va a llegar: al cargar, la tarjeta no pega un salto. El texto es para lectores de pantalla. */
export function Loading({text}:{text:string}){
  return <div className="loading" role="status"><span className="sr-only">{text}</span><i/><i/><i/></div>;
}

/** Pantalla de arranque. Su HTML está también en index.html, con las mismas clases, para que no haya un salto al empezar React. */
export function BootSplash(){
  return <div className="boot-splash" role="status"><img src="/icon-192.png" alt="" width="72" height="72"/><span className="sr-only">Cargando…</span></div>;
}

/** Título del Inicio mientras se decide la frase: un cursor parpadeando. Reserva dos líneas para que no se mueva todo al llegar. */
export function GreetingPlaceholder(){
  return <span className="greeting-placeholder"><span className="sr-only">Preparando tu saludo…</span><span className="typed-cursor is-waiting" aria-hidden="true"/></span>;
}

const TYPING_TICK_MS=25,TYPING_TOTAL_MS=1000;

/**
 * El título del Inicio escrito letra a letra, solo la primera vez de la sesión (`isAnimated`). Toda la frase está siempre en la
 * página: lo que aún no se ha escrito va con opacidad 0, así ocupa su sitio (nada se mueve al escribir) y los lectores de pantalla
 * la leen entera desde el principio. Con «reducir movimiento» sale de golpe.
 */
export function TypedTitle({text,isAnimated,onStart}:{text:string;isAnimated:boolean;onStart:()=>void}){
  // Se decide al montar: `onStart` marca el título como ya escrito y el padre vuelve a pintar a media animación.
  const [shouldAnimate]=useState(()=>isAnimated&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const [typedCount,setTypedCount]=useState(shouldAnimate?0:Infinity);
  useEffect(()=>{
    if(!shouldAnimate)return;
    onStart();
    const length=text.length,charsPerTick=Math.max(1,Math.ceil(length*TYPING_TICK_MS/TYPING_TOTAL_MS));
    let typed=0;
    const timer=setInterval(()=>{typed+=charsPerTick;if(typed>=length){clearInterval(timer);setTypedCount(Infinity)}else setTypedCount(typed)},TYPING_TICK_MS);
    return ()=>clearInterval(timer);
  },[]);
  const isTyping=typedCount<text.length;
  return <>{text.slice(0,typedCount)}{isTyping&&<span className="typed-cursor" aria-hidden="true"/>}<span className="typed-rest">{text.slice(typedCount)}</span></>;
}
