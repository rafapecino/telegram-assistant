import type {ReactNode} from 'react';
import {Emoji} from './Emoji';
import {DRAWN_HATS,type DrawnHat,type FestiveTheme} from './festive';

// Todos ocupan 64×48 y se apoyan en el borde inferior, para colocarlos igual en la tarjeta y en el avatar.
const HATS:Record<DrawnHat,ReactNode>={
  santa:<><path d="M10 38C12 18 26 5 42 8c10 2 15 10 15 20-5-7-10-9-14-8 5 5 8 11 9 18z" fill="#d6232f"/><path d="M43 20c5 5 8 11 9 18H38c4-6 5-12 5-18z" fill="#b0141f"/><circle cx="57" cy="29" r="6" fill="#fff"/><rect x="5" y="35" width="52" height="12" rx="6" fill="#fff"/><path d="M9 43c8 3 36 3 44 0-1 3-3 4-5 4H13c-2 0-4-2-4-4z" fill="#dfe7f2"/></>,
  witch:<><path d="M18 38 30 6c2-4 8-5 13-1l5 5-8-1 7 29z" fill="#33235c"/><path d="m16.500 38 2.600-7c8 3 18 3 26.500 0l1.600 7z" fill="#f28a1d"/><rect x="28" y="31.500" width="8" height="7" rx="1.500" fill="none" stroke="#ffd35c" strokeWidth="2"/><ellipse cx="32" cy="41" rx="30" ry="6" fill="#241744"/></>,
  party:<><path d="M32 6 50 46c-10 3-26 3-36 0z" fill="#7a4fe0"/><path d="m27.500 16 9.500 1 3.600 8-16.700-1.500zM20.500 31.500l23.300 2 3.400 7.500-30.200-1.800z" fill="#ffd35c"/><circle cx="32" cy="7" r="6" fill="#ff5d8f"/><circle cx="31" cy="28.500" r="2" fill="#fff"/><circle cx="38" cy="43" r="2" fill="#fff"/></>,
  chulapo:<><path d="M8 38c0-16 10-25 25-25s23 9 23 23z" fill="#8b929d"/><path d="M14 24h40M9 32h47M22 16v22M33 13v25M44 16v22" stroke="#fff" strokeWidth="3" opacity=".55"/><path d="M6 37c12-4 36-5 51-2 5 1 6 6 1 7-16 3-36 3-50 1-4-1-5-5-2-6z" fill="#4c535f"/></>,
};
const isDrawn=(hat:string):hat is DrawnHat=>(DRAWN_HATS as readonly string[]).includes(hat);

export function FestiveHat({theme}:{theme:FestiveTheme|null}){
  if(!theme?.hat)return null;
  return <span className="festive-hat" aria-hidden="true">{isDrawn(theme.hat)?<svg viewBox="0 0 64 48">{HATS[theme.hat]}</svg>:<Emoji>{theme.hat}</Emoji>}</span>;
}

/** Gorro en la esquina del chat y adornos apoyados en su borde. */
export function FestiveCorner({theme}:{theme:FestiveTheme|null}){
  if(!theme)return null;
  return <div className="festive-corner" aria-hidden="true"><FestiveHat theme={theme}/><span className="festive-ornaments">{theme.ornaments.map(emoji=><Emoji key={emoji}>{emoji}</Emoji>)}</span></div>;
}

/** Lo que cruza el cielo por encima del Inicio. No recibe toques: se puede pulsar lo que haya debajo. */
export function FestivePassers({theme}:{theme:FestiveTheme|null}){
  if(!theme?.passers)return null;
  const draw=(emoji:string)=><Emoji isAlwaysImage={theme.isSilhouette}>{emoji}</Emoji>;
  return <div className="festive-sky" aria-hidden="true"><div className={`festive-passers ${theme.isHeadingRight?'is-heading-right':''} ${theme.isSilhouette?'is-silhouette':''}`}>
    {theme.passers.map(({emoji,rider},i)=><span className="festive-passer" key={i}>{draw(emoji)}{rider&&<span className="festive-rider">{draw(rider)}</span>}</span>)}
  </div></div>;
}
