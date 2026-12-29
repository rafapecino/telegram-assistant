import {useState,type FormEvent} from 'react';
import type {PanelApi} from './ExperiencePanels';
import {Panel,ResourceState,useResource} from './AssistantPanels';

type PlannedEvent={title:string;start:string|null;location:string|null;isVirtual:boolean;departure:{at:string;reason:string}|null;needsTravelTime:boolean};
type DayPlan={date:string;events:PlannedEvent[];gaps:{habitId:number;habit:string;start:string;end:string}[];taskSlots?:{taskId:number;task:string;minutes:number;start:string;end:string}[];weather:{text:string;isRainExpected:boolean}|null;sources:{name:string;status:string;isAvailable:boolean}[];places:{id:number;name:string;minutes:number}[];margin:number};
const time=(value:string)=>new Intl.DateTimeFormat('es-ES',{hour:'numeric',minute:'2-digit',timeZone:'Europe/Madrid'}).format(new Date(value));

/** A qué hora salir, qué tiempo hará y qué huecos quedan. Solo lee la agenda: nunca la cambia. */
export function DayPlanPanel({api}:{api:PanelApi}){
  const state=useResource<DayPlan>(api,'day_plan'),{data,run,isBusy}=state;
  const savePlace=(name:string,minutes:string)=>run(()=>api('travel_places','POST',{action:'save',name,minutes}),'Guardado.');
  async function submitPlace(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget,fields=new FormData(form);
    if(await savePlace(String(fields.get('name')),String(fields.get('minutes'))))form.reset();
  }
  return <Panel title="Plan de hoy">
    <ResourceState state={state} loading="Preparando el plan…"/>
    {data&&<>
      {data.weather&&<p className="settings-text">{data.weather.text}</p>}
      {data.sources[0].isAvailable&&!data.events.length&&<p className="empty">No tienes más citas hoy.</p>}
      {data.events.map(event=><div className="list-row wrap-row" key={`${event.start}${event.title}`}>
        <span className="row-main"><strong>{event.start?time(event.start):'Todo el día'} · {event.title}</strong>
          <small>{event.departure?<><b>Sal a las {time(event.departure.at)}.</b> {event.departure.reason}</>:event.isVirtual?'Virtual: no hay trayecto.':event.location??'Sin sitio.'}</small></span>
        {event.needsTravelTime&&<TravelForm key={event.location} place={event.location!} isBusy={isBusy} save={savePlace}/>}
      </div>)}
      {data.gaps.length>0&&<><h3 className="plan-heading">Huecos para tus hábitos</h3><ul className="plan-notes">{data.gaps.map(gap=><li key={gap.habitId}>{gap.habit}: libre de {time(gap.start)} a {time(gap.end)}</li>)}</ul></>}
      {data.taskSlots&&data.taskSlots.length>0&&<><h3 className="plan-heading">Tareas que caben hoy</h3><ul className="plan-notes">{data.taskSlots.map(slot=><li key={slot.taskId}>{slot.task} ({slot.minutes} min): de {time(slot.start)} a {time(slot.end)}</li>)}</ul><p className="form-hint">Es una propuesta con tus huecos libres; no cambia tu agenda.</p></>}
      <p className="form-hint">{data.sources.map(source=>source.isAvailable?`${source.name}, ${source.status}`:`Sin datos de ${source.name}: ${source.status}`).join(' · ')}</p>
      <details className="inner-detail"><summary>Sitios y margen</summary>
        <form className="stack-form rule-form" onSubmit={submitPlace}>
          <div className="form-row"><label>Sitio, como sale en tu agenda<input name="name" required maxLength={120}/></label><label>Minutos que tardas<input name="minutes" type="number" min={1} max={600} required/></label></div>
          <button className="secondary" disabled={isBusy}>Guardar sitio</button>
        </form>
        {data.places.map(place=><div className="list-row" key={place.id}><span className="row-main"><strong>{place.name}</strong><small>{place.minutes} minutos</small></span><button className="text-link danger-link" disabled={isBusy} aria-label={`Quitar ${place.name}`} onClick={()=>void run(()=>api('travel_places','POST',{action:'delete',id:place.id}),'Sitio quitado.')}>Quitar</button></div>)}
        <form className="stack-form rule-form" key={data.margin} onSubmit={e=>{e.preventDefault();void run(()=>api('preferences','POST',{departure_margin_minutes:Number(new FormData(e.currentTarget).get('margin'))}),'Margen guardado.')}}>
          <label>Minutos de margen<input name="margin" type="number" min={0} max={120} required defaultValue={data.margin}/></label>
          <button className="secondary" disabled={isBusy}>Guardar margen</button>
        </form>
        <p className="form-hint">Para que te avise a la hora de salir, activa «Hora de salir a tus citas» en Automatizaciones.</p>
      </details>
    </>}
  </Panel>;
}

function TravelForm({place,isBusy,save}:{place:string;isBusy:boolean;save:(name:string,minutes:string)=>Promise<boolean>}){
  const [minutes,setMinutes]=useState('');
  return <form className="travel-form" onSubmit={e=>{e.preventDefault();void save(place.slice(0,120),minutes)}}>
    <label>¿Cuántos minutos tardas?<input type="number" min={1} max={600} required value={minutes} onChange={e=>setMinutes(e.target.value)} aria-label={`Minutos hasta ${place}`}/></label>
    <button className="secondary" disabled={isBusy}>Guardar</button>
  </form>;
}
