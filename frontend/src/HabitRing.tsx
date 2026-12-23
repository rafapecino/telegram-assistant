import {Flame} from 'lucide-react';

const RADIUS=17,LENGTH=2*Math.PI*RADIUS;

/** Aro que se llena con los hábitos hechos hoy. El número va escrito al lado: el aro es solo el dibujo. */
export function HabitRing({done,total}:{done:number;total:number}){
  const share=total?Math.min(1,done/total):0;
  return <span className={`habit-ring ${share===1?'is-complete':''}`} aria-hidden="true">
    <svg viewBox="0 0 40 40"><circle cx="20" cy="20" r={RADIUS}/><circle className="habit-ring-value" cx="20" cy="20" r={RADIUS} strokeDasharray={LENGTH} strokeDashoffset={LENGTH*(1-share)}/></svg>
    <Flame size={17}/>
  </span>;
}
