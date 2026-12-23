import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {X} from 'lucide-react';
import type {PanelApi} from './ExperiencePanels';
import type {Section} from './navigation';
import {Loading} from './Loading';
import {Emoji} from './Emoji';

export type AttentionItem={key:string;title:string;reason:string;sources:string[];section:string|null;actionLabel:string|null;canAnswerNo:boolean;canMute:boolean};
export type HomeData={items:AttentionItem[];hiddenCount:number;tasks:{id:number;text:string;scheduled_on:string}[];hasFailures:boolean};
export type Resolution='done'|'no'|'later'|'dismiss'|'mute';
type GoTo=(section:Section)=>void;
const problemText=(e:unknown,fallback:string)=>e instanceof Error?e.message:fallback;

/** Lo que pide una decisión, encima de todo y sin pasar por el historial del chat. Sin asuntos no ocupa sitio. */
export function AttentionCard({home,resolve,goTo}:{home?:HomeData;resolve:(key:string,resolution:Resolution)=>Promise<boolean>;goTo:GoTo}){
  const [busyKey,setBusyKey]=useState('');
  const title=useRef<HTMLHeadingElement>(null);
  async function answer(key:string,resolution:Resolution){
    setBusyKey(key);
    // La fila pulsada desaparece: sin esto, el foco del teclado volvería al principio de la página.
    if(await resolve(key,resolution))title.current?.focus();
    setBusyKey('');
  }
  if(!home||(!home.items.length&&!home.hasFailures))return null;
  return <section className="card attention-card" aria-labelledby="attention-title">
    <h2 id="attention-title" ref={title} tabIndex={-1}><Emoji>📌</Emoji> Requiere tu atención</h2>
    {home.hasFailures&&<p className="form-hint">No he podido comprobarlo todo: puede faltar algún asunto.</p>}
    <ul>{home.items.map(item=><li key={item.key}>
      <div className="attention-text">
        {item.section?<button className="attention-open" onClick={()=>goTo(item.section as Section)}>{item.title}</button>:<strong>{item.title}</strong>}
        <small>{item.reason}{item.sources.length>0&&` Fuente: ${item.sources.join(', ')}.`}</small>
      </div>
      <div className="attention-actions">
        {item.actionLabel&&<button className="habit-answer done" disabled={!!busyKey} aria-label={`${item.actionLabel}: ${item.title}`} onClick={()=>void answer(item.key,'done')}>{item.actionLabel}</button>}
        {item.canAnswerNo&&<button className="habit-answer" disabled={!!busyKey} aria-label={`No: ${item.title}`} onClick={()=>void answer(item.key,'no')}>No</button>}
        <button className="habit-answer neutral" disabled={!!busyKey} aria-label={`Más tarde: ${item.title}`} onClick={()=>void answer(item.key,'later')}>Más tarde</button>
        {item.canMute&&<button className="habit-answer neutral" disabled={!!busyKey} aria-label={`No volver a sugerir: ${item.title}`} onClick={()=>void answer(item.key,'mute')}>No sugerir más</button>}
        <button className="icon-button attention-dismiss" disabled={!!busyKey} aria-label={`Descartar: ${item.title}`} title="Descartar" onClick={()=>void answer(item.key,'dismiss')}><X size={17} aria-hidden="true"/></button>
      </div>
    </li>)}</ul>
    {home.hiddenCount>0&&<button className="text-link" onClick={()=>goTo('reminders')}>Y {home.hiddenCount} más en tus tareas y recordatorios →</button>}
  </section>;
}

type Option={id:string;label:string};
type Preferences={channel:string;quiet_from:string;quiet_to:string;max_daily_suggestions:number;topics:string[];muted_series:string[];is_paused:boolean;mode:string;mode_until:string|null;weekly_review:boolean;has_humor:boolean;interests?:string[]};
type Automations={preferences:Preferences;topics:Option[];modes:Option[];activeMode:string;dailyLimit:number;isQuietNow:boolean;suggestions:(AttentionItem&{id:number;status:string;snoozed_until:string|null})[];metrics:{days:number;accepted:number;dismissed:number;expired:number;deliveriesSent:number;deliveriesFailed:number;deliveriesUncertain:number;medianMinutesToComplete:number|null}};

export function Panel({title,children}:{title:string;children:ReactNode}){return <section className="card"><div className="card-heading"><h2>{title}</h2></div>{children}</section>}

/** Carga un recurso al abrir la sección y guarda cambios, con su estado de carga y de error. */
export function useResource<T>(api:PanelApi,resource:string){
  const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[isBusy,setIsBusy]=useState(false);
  const load=useCallback(async()=>{
    try{setData(await api(resource));setError('')}catch(e){setError(problemText(e,'No se pudo cargar. Inténtalo de nuevo.'))}
  },[api,resource]);
  useEffect(()=>{void load()},[load]);
  async function run(work:()=>Promise<unknown>,done:string):Promise<boolean>{
    setIsBusy(true);setError('');setMessage('');
    try{await work();setMessage(done);await load();return true}
    catch(e){setError(problemText(e,'No se pudo guardar. Lo escrito sigue aquí.'));return false}
    finally{setIsBusy(false)}
  }
  return {data,error,message,isBusy,load,run,setError};
}
export function ResourceState({state,loading}:{state:{data:unknown;error:string;message:string;load:()=>Promise<void>};loading:string}){
  return <>
    {state.error&&<div className="alert" role="alert"><span>{state.error}</span><button className="retry" onClick={()=>void state.load()}>Reintentar</button></div>}
    {state.message&&<div className="notice" role="status">{state.message}</div>}
    {!state.data&&!state.error&&<Loading text={loading}/>}
  </>;
}

export function AutomationsSection({api}:{api:PanelApi}){
  const state=useResource<Automations>(api,'automations'),{data,run,isBusy}=state;
  const save=(changes:Partial<Preferences>)=>run(()=>api('preferences','POST',changes),'Ajustes guardados.');
  return <>
    <ResourceState state={state} loading="Cargando tus automatizaciones…"/>
    {data&&<>
      <SuggestionSettings key={JSON.stringify(data.preferences)} data={data} isBusy={isBusy} save={save}/>
      <WeeklyReviewPanel api={api} isEnabled={data.preferences.weekly_review} isBusy={isBusy} setEnabled={weekly_review=>save({weekly_review})}/>
      <OpenSuggestions data={data} isBusy={isBusy} resolve={(key,resolution)=>run(()=>api('attention','POST',{key,resolution}),'Hecho.')}/>
      <AssistantMetrics metrics={data.metrics}/>
    </>}
  </>;
}

function SuggestionSettings({data,isBusy,save}:{data:Automations;isBusy:boolean;save:(changes:Partial<Preferences>)=>Promise<boolean>}){
  const saved=data.preferences,[mode,setMode]=useState(saved.mode);
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=new FormData(e.currentTarget);
    void save({
      topics:form.getAll('topics').map(String),channel:String(form.get('channel')),max_daily_suggestions:Number(form.get('max')),
      quiet_from:String(form.get('quiet_from')),quiet_to:String(form.get('quiet_to')),
      mode,mode_until:mode==='normal'?null:String(form.get('mode_until')??'')||null,has_humor:form.get('has_humor')==='on',
      interests:String(form.get('interests')).split(',').map(name=>name.trim()).filter(Boolean),
    });
  }
  return <Panel title="Sugerencias">
    <p className="form-hint">Elige de qué quieres que te avise por mi cuenta. Tus recordatorios, citas y reglas llegan siempre, sea cual sea el modo.</p>
    <p className="settings-text"><strong>{saved.is_paused?'En pausa':saved.topics.length?`Activadas · hasta ${data.dailyLimit} al día`:'Desactivadas: no hay ningún tema elegido'}</strong>{data.isQuietNow&&' · ahora en silencio'}</p>
    <button className="secondary" type="button" disabled={isBusy} onClick={()=>void save({is_paused:!saved.is_paused})}>{saved.is_paused?'Reanudar sugerencias':'Pausar todas'}</button>
    <form className="stack-form preferences-form" onSubmit={submit}>
      <fieldset className="topic-list"><legend>Temas</legend>{data.topics.map(topic=><label key={topic.id}><input type="checkbox" name="topics" value={topic.id} defaultChecked={saved.topics.includes(topic.id)}/>{topic.label}</label>)}</fieldset>
      <div className="form-row">
        <label>Modo<select value={mode} onChange={e=>setMode(e.target.value)}>{data.modes.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
        {mode!=='normal'&&<label>Último día (opcional)<input name="mode_until" type="date" defaultValue={saved.mode_until??''}/></label>}
        <label>Dónde<select name="channel" defaultValue={saved.channel}><option value="telegram">Telegram y panel</option><option value="panel">Solo en el panel</option></select></label>
        <label>Máximo al día<input name="max" type="number" min={0} max={10} required defaultValue={saved.max_daily_suggestions}/></label>
      </div>
      <div className="form-row"><label>Silencio desde<input name="quiet_from" type="time" required defaultValue={saved.quiet_from}/></label><label>Hasta<input name="quiet_to" type="time" required defaultValue={saved.quiet_to}/></label></div>
      <label>Intereses para las noticias, separados por comas<input name="interests" maxLength={400} placeholder="Por ejemplo: robótica, Madrid" defaultValue={saved.interests?.join(', ')??''}/></label>
      <label className="checkbox-line"><input type="checkbox" name="has_humor" defaultChecked={saved.has_humor}/>Frases con guasa en el Inicio y en el resumen de la mañana</label>
      <button className="primary" disabled={isBusy}>Guardar ajustes</button>
    </form>
    {data.activeMode!==saved.mode&&<p className="form-hint">El modo elegido ya terminó: ahora estás en modo normal.</p>}
  </Panel>;
}

function WeeklyReviewPanel({api,isEnabled,isBusy,setEnabled}:{api:PanelApi;isEnabled:boolean;isBusy:boolean;setEnabled:(isEnabled:boolean)=>Promise<boolean>}){
  const [text,setText]=useState(''),[error,setError]=useState(''),[isLoading,setIsLoading]=useState(false);
  async function preview(){
    setIsLoading(true);setError('');
    try{setText((await api('weekly_review')).text)}catch(e){setError(problemText(e,'No se pudo preparar el repaso.'))}finally{setIsLoading(false)}
  }
  return <Panel title="Repaso semanal">
    <p className="settings-text">{isEnabled?'Los domingos a las 19:00, hora de Madrid, por Telegram.':'El envío del domingo está desactivado. Puedes verlo aquí cuando quieras.'} Compara tus gastos con la semana anterior y junta hábitos, tareas vencidas, deudas y lo que viene.</p>
    <div className="button-row"><button className="secondary" disabled={isLoading} onClick={()=>void preview()}>{isLoading?'Preparando…':'Ver el repaso de esta semana'}</button><button className="secondary" disabled={isBusy} onClick={()=>void setEnabled(!isEnabled)}>{isEnabled?'No enviarlo los domingos':'Enviarlo los domingos'}</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {text&&<pre className="weekly-preview" tabIndex={0} aria-label="Repaso de esta semana">{text}</pre>}
  </Panel>;
}

function OpenSuggestions({data,isBusy,resolve}:{data:Automations;isBusy:boolean;resolve:(key:string,resolution:Resolution)=>Promise<boolean>}){
  if(!data.suggestions.length)return null;
  return <Panel title="Sugerencias abiertas">{data.suggestions.map(item=><div className="list-row" key={item.id}>
    <span className="row-main"><strong>{item.title}</strong><small>{item.reason}{item.status==='snoozed'&&' Aplazada.'}</small></span>
    <button className="secondary" disabled={isBusy} aria-label={`Descartar: ${item.title}`} onClick={()=>void resolve(item.key,'dismiss')}>Descartar</button>
  </div>)}</Panel>;
}

function AssistantMetrics({metrics}:{metrics:Automations['metrics']}){
  const rows:[string,string|number][]=[
    ['Sugerencias aceptadas',metrics.accepted],['Descartadas',metrics.dismissed],['Caducadas antes de contestar',metrics.expired],
    ['Avisos entregados',metrics.deliveriesSent],['Avisos fallidos',metrics.deliveriesFailed],['Sin confirmar por Telegram',metrics.deliveriesUncertain],
  ];
  if(metrics.medianMinutesToComplete!==null)rows.push(['Tiempo habitual hasta completar',`${metrics.medianMinutesToComplete} min`]);
  return <Panel title={`Cómo va · últimos ${metrics.days} días`}><dl className="fact-list">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></Panel>;
}
