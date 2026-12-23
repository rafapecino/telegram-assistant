import {useEffect,useRef,type ReactNode} from 'react';
import {moonPhase} from './astronomy';
import {weatherScene,type FestiveTheme,type Hat} from './festive';
import {moon,nightStars,SCENES} from './festive-scene';
import {skyPhase} from './sky';
import chatbotLogo from './assets/chatbot-logo.png';
import santaLogo from './assets/chatbot-logo-navidad.png';

// Todos ocupan 64×48 y se apoyan en el borde inferior, para colocarlos igual en la tarjeta y en el avatar.
const HATS:Record<Hat,ReactNode>={
  santa:<><path d="M10 38C12 18 26 5 42 8c10 2 15 10 15 20-5-7-10-9-14-8 5 5 8 11 9 18z" fill="#d6232f"/><path d="M43 20c5 5 8 11 9 18H38c4-6 5-12 5-18z" fill="#b0141f"/><circle cx="57" cy="29" r="6" fill="#fff"/><rect x="5" y="35" width="52" height="12" rx="6" fill="#fff"/><path d="M9 43c8 3 36 3 44 0-1 3-3 4-5 4H13c-2 0-4-2-4-4z" fill="#dfe7f2"/></>,
  witch:<><path d="M18 38 30 6c2-4 8-5 13-1l5 5-8-1 7 29z" fill="#33235c"/><path d="m16.5 38 2.6-7c8 3 18 3 26.5 0l1.6 7z" fill="#f28a1d"/><rect x="28" y="31.5" width="8" height="7" rx="1.5" fill="none" stroke="#ffd35c" strokeWidth="2"/><ellipse cx="32" cy="41" rx="30" ry="6" fill="#241744"/></>,
  party:<><path d="M32 6 50 46c-10 3-26 3-36 0z" fill="#7a4fe0"/><path d="m27.5 16 9.5 1 3.6 8-16.7-1.5zM20.5 31.5l23.3 2 3.4 7.5-30.2-1.8z" fill="#ffd35c"/><circle cx="32" cy="7" r="6" fill="#ff5d8f"/><circle cx="31" cy="28.5" r="2" fill="#fff"/><circle cx="38" cy="43" r="2" fill="#fff"/></>,
  chulapo:<><path d="M8 38c0-16 10-25 25-25s23 9 23 23z" fill="#8b929d"/><path d="M14 24h40M9 32h47M22 16v22M33 13v25M44 16v22" stroke="#fff" strokeWidth="3" opacity=".55"/><path d="M6 37c12-4 36-5 51-2 5 1 6 6 1 7-16 3-36 3-50 1-4-1-5-5-2-6z" fill="#4c535f"/></>,
  crown:<><path d="M9 42 5 14l14 12L32 6l13 20 14-12-4 28z" fill="#ffc933"/><path d="M9 42 5 14l14 12z" fill="#ffdc70"/><rect x="8" y="38" width="48" height="8" rx="3" fill="#e9a91b"/><circle cx="32" cy="42" r="2.6" fill="#d6334c"/><circle cx="19" cy="42" r="2" fill="#2f8fe0"/><circle cx="45" cy="42" r="2" fill="#2f8fe0"/><circle cx="32" cy="6" r="4" fill="#d6334c"/><circle cx="5" cy="14" r="3.5" fill="#35a873"/><circle cx="59" cy="14" r="3.5" fill="#35a873"/></>,
  flower:<><path d="M8 44c8-9 40-9 48 0" stroke="#3f9a5f" strokeWidth="4" fill="none" strokeLinecap="round"/>{[[14,37,'#ffc2d9'],[50,37,'#ffd98a'],[32,30,'#ff8fb6']].map(([x,y,color])=><g key={x} transform={`translate(${x} ${y})`}>{[0,72,144,216,288].map(turn=><ellipse key={turn} rx="5" ry="7.5" cy="-7" transform={`rotate(${turn})`} fill={String(color)}/>)}<circle r="4.5" fill="#ffd035"/></g>)}</>,
};
const BULBS=Array.from({length:30},(_,i)=>i);

export function FestiveHat({theme}:{theme:FestiveTheme|null}){
  if(!theme?.hat)return null;
  return <span className="festive-hat" aria-hidden="true"><svg viewBox="0 0 64 48">{HATS[theme.hat]}</svg></span>;
}

/** Avatar del asistente. En Navidad es un PNG con el gorro ya puesto: el gorro suelto de SVG, a 27 px, salía borroso y descolocado. Con otros gorros, la imagen de siempre y el gorro encima. */
export function ChatAvatar({theme,isLarge=false}:{theme:FestiveTheme|null;isLarge?:boolean}){
  const isSanta=theme?.hat==='santa',size=isLarge?'chat-avatar large':'chat-avatar';
  return <span className={isLarge?'chat-avatar-frame large':'chat-avatar-frame'}><img className={isSanta?`${size} is-santa`:size} src={isSanta?santaLogo:chatbotLogo} alt=""/>{!isSanta&&<FestiveHat theme={theme}/>}</span>;
}

/** Gorro en la esquina del chat y tira de luces en su borde. */
export function FestiveCorner({theme}:{theme:FestiveTheme|null}){
  if(!theme)return null;
  return <div className="festive-corner" aria-hidden="true">{theme.lights&&<div className="festive-lights">{BULBS.map(i=><svg key={i} viewBox="0 0 34 24"><path d="M0 3q17 10 34 0" fill="none" stroke="#23395f" strokeWidth="1.6"/><path className="festive-bulb" style={{animationDelay:`${i%4*-.6}s`}} d="M17 8c-5 5-5 12 0 14 5-2 5-9 0-14z" fill={theme.lights![i%theme.lights!.length]}/><rect x="15" y="6" width="4" height="4" rx="1" fill="#23395f"/></svg>)}</div>}<FestiveHat theme={theme}/></div>;
}

/** La escena del día señalado; si no hay, el tiempo que hace; y si está despejado, la luna y las estrellas de noche. Va entre el cielo y el contenido. Como el cielo, se mueve siempre: lo pidió así el usuario. */
export function FestiveSky({theme,now,weatherCode}:{theme:FestiveTheme|null;now:Date;weatherCode:number|null}){
  const canvasRef=useRef<HTMLCanvasElement>(null),isNight=useRef(false);
  isNight.current=skyPhase(now)==='night';
  const weather=weatherScene(weatherCode),isFull=!!theme?.hasFullMoon;
  // Una fiesta manda sobre el tiempo; la luna llena y las estrellas fugaces, no: con el cielo cubierto no se verían.
  const shown=weather&&theme&&['luna-llena','estrellas-fugaces'].includes(theme.scene)?null:theme,scene=shown?.scene??weather;
  // Con el cielo cubierto no se ve, y estas escenas ya tienen en su sitio una luna, una estrella o el sol.
  const hasMoon=shown?!['halloween','reyes','eclipse','verano'].includes(shown.scene):!weather;
  const hasSky=!!scene||skyPhase(now)==='night';
  const phaseNow=useRef(0);phaseNow.current=moonPhase(now);
  useEffect(()=>{
    const canvas=canvasRef.current,context=canvas?.getContext('2d');
    if(!canvas||!context)return;
    const isMobileBar=window.matchMedia('(max-width: 850px)'),painters=[...(scene?[]:[nightStars()]),...(hasMoon?[moon(()=>phaseNow.current,isFull)]:[]),...(scene?SCENES[scene]():[])],isMobile=window.matchMedia('(max-width: 850px), (pointer: coarse)').matches;
    const ratio=Math.min(window.devicePixelRatio||1,2),frameGap=isMobile?1000/31:0;
    let frame=0,last=0,time=0;
    const paint=(moment:number)=>{
      frame=requestAnimationFrame(paint);
      if(moment-last<frameGap)return;
      // Al volver de otra pestaña el salto sería enorme: se limita para que nada se teletransporte.
      const seconds=last?Math.min((moment-last)/1000,.1):0;
      last=moment;time+=seconds;
      const width=canvas.clientWidth,height=canvas.clientHeight;
      if(canvas.width!==Math.round(width*ratio)||canvas.height!==Math.round(height*ratio)){canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);}
      const top=document.querySelector('#main-content .card')?.getBoundingClientRect().top;
      context.setTransform(ratio,0,0,ratio,0,0);
      context.clearRect(0,0,width,height);
      const stage={width,height,ground:top!==undefined&&top>40&&top<height?top:null,ceiling:isMobileBar.matches?0:70,scale:isMobile?.85:1.25,isNight:isNight.current};
      for(const painter of painters)painter(context,stage,seconds,time);
    };
    frame=requestAnimationFrame(paint);
    return()=>cancelAnimationFrame(frame);
  },[scene,hasMoon,isFull,hasSky]);
  return hasSky?<canvas ref={canvasRef} className="festive-sky"/>:null;
}
