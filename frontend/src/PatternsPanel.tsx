import {useState,type FormEvent} from 'react';
import type {PanelApi} from './ExperiencePanels';
import {Panel,ResourceState,useResource} from './AssistantPanels';

type Pattern={id:number;kind:string;weekday:number;origin:'inferred'|'declared';evidence:string};
type Learning={isLearning:boolean;kinds:{id:string;label:string}[];patterns:Pattern[]};
const DAYS=['lunes','martes','miércoles','jueves','viernes','sábado','domingo'];

/** Lo deducido de los datos, separado de la memoria, que es lo que ha contado el usuario. */
export function PatternsPanel({api}:{api:PanelApi}){
  const state=useResource<Learning>(api,'learning'),{data,run,isBusy}=state;
  const write=(changes:object,done:string)=>run(()=>api('learning','POST',changes),done);
  const label=(kind:string)=>data?.kinds.find(({id})=>id===kind)?.label??kind;
  const unknown=data?.kinds.filter(({id})=>!data.patterns.some(({kind})=>kind===id))??[];
  return <Panel title="Costumbres">
    <ResourceState state={state} loading="Cargando tus costumbres…"/>
    {data&&<>
      <p className="settings-text"><strong>{data.isLearning?'Aprendizaje activado':'Aprendizaje parado'}.</strong> {data.isLearning?'Me fijo en qué día sueles hacer las cosas y te pregunto antes de darlo por bueno.':'No deduzco nada nuevo ni te aviso de tus costumbres.'}</p>
      <button className="secondary" type="button" disabled={isBusy} onClick={()=>void write({action:'learning',isEnabled:!data.isLearning},data.isLearning?'Aprendizaje parado.':'Aprendizaje activado.')}>{data.isLearning?'Dejar de aprender':'Aprender de mis datos'}</button>
      {data.patterns.map(pattern=><PatternRow key={pattern.id} pattern={pattern} label={label(pattern.kind)} isBusy={isBusy} write={write}/>)}
      {unknown.length>0&&<details className="inner-detail"><summary>Añadir una costumbre</summary><form className="stack-form rule-form" onSubmit={(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=new FormData(e.currentTarget);void write({action:'set',kind:form.get('kind'),weekday:Number(form.get('weekday'))},'Costumbre guardada.')}}>
        <div className="form-row"><label>Suelo…<select name="kind">{unknown.map(kind=><option key={kind.id} value={kind.id}>{kind.label}</option>)}</select></label><DaySelect/></div>
        <button className="secondary" disabled={isBusy}>Guardar costumbre</button>
      </form></details>}
    </>}
  </Panel>;
}

function DaySelect({day=1}:{day?:number}){
  return <label>Día<select name="weekday" defaultValue={day}>{DAYS.map((name,index)=><option key={name} value={index+1}>{name}</option>)}</select></label>;
}

function PatternRow({pattern,label,isBusy,write}:{pattern:Pattern;label:string;isBusy:boolean;write:(changes:object,done:string)=>Promise<boolean>}){
  const [isEditing,setIsEditing]=useState(false),{kind,weekday}=pattern;
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(await write({action:'set',kind,weekday:Number(new FormData(e.currentTarget).get('weekday'))},'Costumbre corregida.'))setIsEditing(false);
  }
  return <div className="list-row wrap-row">
    <span className="row-main"><strong>Sueles {label} el {DAYS[weekday-1]}</strong><small>{pattern.origin==='declared'?'Me lo dijiste tú.':`Lo deduje y lo confirmaste. ${pattern.evidence}`}</small></span>
    {isEditing?<form className="travel-form" onSubmit={submit}><DaySelect day={weekday}/><button className="secondary" disabled={isBusy}>Guardar</button></form>:<span className="button-row"><button className="text-link" disabled={isBusy} aria-label={`Corregir: ${label}`} onClick={()=>setIsEditing(true)}>Corregir</button><button className="text-link danger-link" disabled={isBusy} aria-label={`Olvidar: ${label}`} onClick={()=>void write({action:'forget',kind},'Olvidado. No volveré a deducirlo en 90 días.')}>Olvidar</button></span>}
  </div>;
}
