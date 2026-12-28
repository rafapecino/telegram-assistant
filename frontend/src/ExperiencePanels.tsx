import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowDownRight,ArrowUpRight,Clock,FileText,Plus,Search,Trash2,Undo2,X,Check,RefreshCw,Pencil} from 'lucide-react';
import {financeSummary,UNDO_DELAY,type Draft} from './experience';
export type PanelApi=(resource:string,method?:string,data?:object,params?:Record<string,string>)=>Promise<any>;
const euro=(n:number)=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(n);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid'}).format(new Date());
const dateTime=(v:string)=>new Intl.DateTimeFormat('es-ES',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Madrid'}).format(new Date(v));
type Pending={id:string;label:string;committing:boolean;work:()=>Promise<void>};
export function useUndoQueue(onError:(message:string)=>void){
  const [pending,setPending]=useState<Pending[]>([]),timers=useRef(new Map<string,ReturnType<typeof setTimeout>>()),works=useRef(new Map<string,()=>Promise<void>>()),errorRef=useRef(onError);errorRef.current=onError;
  const cancel=useCallback((id:string)=>{const timer=timers.current.get(id);if(!timer)return;clearTimeout(timer);timers.current.delete(id);works.current.delete(id);setPending(p=>p.filter(x=>x.id!==id))},[]);
  const clear=useCallback(()=>{timers.current.forEach(clearTimeout);timers.current.clear();works.current.clear();setPending([])},[]);
  const commit=useCallback(async(id:string,work:()=>Promise<void>)=>{
    timers.current.delete(id);works.current.delete(id);
    setPending(p=>p.map(x=>x.id===id?{...x,committing:true}:x));
    try{await work()}catch(e){errorRef.current(e instanceof Error?e.message:'No se pudo eliminar. El elemento sigue guardado.')}finally{setPending(p=>p.filter(x=>x.id!==id))}
  },[]);
  // Si se recarga, se cierra la página o se sale de la sección antes de los 8 segundos, el borrado pendiente se perdía y el
  // elemento reaparecía: se envía ya, sin esperar.
  const flush=useCallback(()=>{works.current.forEach((work,id)=>{clearTimeout(timers.current.get(id));void commit(id,work)})},[commit]);
  useEffect(()=>{
    const flushIfHidden=()=>{if(document.visibilityState==='hidden')flush()};
    window.addEventListener('pagehide',flush);document.addEventListener('visibilitychange',flushIfHidden);
    return ()=>{window.removeEventListener('pagehide',flush);document.removeEventListener('visibilitychange',flushIfHidden);flush()};
  },[flush]);
  const schedule=useCallback((id:string,label:string,work:()=>Promise<void>)=>{
    if(timers.current.has(id))return;
    setPending(p=>[...p,{id,label,committing:false,work}]);
    works.current.set(id,work);
    timers.current.set(id,setTimeout(()=>void commit(id,work),UNDO_DELAY));
  },[commit]);
  return {pending,schedule,cancel,clear};
}
export function UndoTray({queue}:{queue:ReturnType<typeof useUndoQueue>}){return queue.pending.length?<div className="undo-tray" aria-label="Acciones pendientes">{queue.pending.map(p=><div className="undo-toast" key={p.id} role="status"><span><strong>{p.label}</strong><small>{p.committing?'Eliminando…':'Se eliminará en 8 segundos'}</small></span><button className="secondary" disabled={p.committing} onClick={()=>queue.cancel(p.id)}><Undo2 size={16}/> Deshacer</button></div>)}</div>:null}
export function DataFreshness({updatedAt,loading,problem,onRefresh}:{updatedAt:number|null;loading:boolean;problem:boolean;onRefresh:()=>void}){
  const [now,setNow]=useState(Date.now()),[online,setOnline]=useState(navigator.onLine);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),30000);const changed=()=>setOnline(navigator.onLine);window.addEventListener('online',changed);window.addEventListener('offline',changed);return ()=>{clearInterval(timer);window.removeEventListener('online',changed);window.removeEventListener('offline',changed)}},[]);
  const minutes=updatedAt?Math.max(0,Math.floor((now-updatedAt)/60000)):0;
  const text=!online?'Sin conexión · datos anteriores':loading?'Actualizando…':problem?'Actualización incompleta':!updatedAt?'Sin actualización confirmada':minutes===0?'Panel actualizado ahora':`Panel actualizado hace ${minutes} min`;
  return <div className={`freshness ${!online||problem||minutes>=15?'is-stale':''}`} role="status"><Clock size={13} aria-hidden="true"/><span>{text}</span><button onClick={onRefresh} disabled={loading} aria-label="Volver a actualizar los datos"><RefreshCw size={14}/></button></div>;
}
// Borrador de la nota nueva: vive fuera del componente para no perderse al cambiar de sección y volver.
let unsavedNoteDraft='';
export function NotesPanel({api}:{api:PanelApi}){
  const [notes,setNotes]=useState<any[]>([]),[query,setQuery]=useState(''),[text,setText]=useState(unsavedNoteDraft),[editing,setEditing]=useState<number|null>(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[saved,setSaved]=useState(false);
  const queue=useUndoQueue(setError);
  useEffect(()=>{if(editing===null)unsavedNoteDraft=text},[text,editing]);
  const load=useCallback(async()=>{setLoading(true);try{setNotes(await api('notes'));setError('')}catch(e){setError(e instanceof Error?e.message:'No se pudieron cargar las notas.')}finally{setLoading(false)}},[api]);
  useEffect(()=>{void load()},[load]);
  async function save(e:FormEvent){e.preventDefault();if(!text.trim())return;setBusy(true);setSaved(false);try{await api('notes','POST',{text:text.trim(),...(editing?{id:editing}:{})});setText('');setEditing(null);setSaved(true);await load()}catch(e){setError(e instanceof Error?e.message:'No se pudo guardar.')}finally{setBusy(false)}}
  const visible=notes.filter(n=>!queue.pending.some(p=>p.id===`note:${n.id}`)&&n.text.toLocaleLowerCase('es').includes(query.toLocaleLowerCase('es')));
  return <><section className="card notes-composer"><div className="card-heading"><h2>{editing?'Editar nota':'Una idea, un enlace, algo que recordar'}</h2><FileText size={20}/></div><form onSubmit={save}><label htmlFor="quick-note" className="sr-only">Texto de la nota</label><textarea id="quick-note" maxLength={1000} required value={text} onChange={e=>setText(e.target.value)} placeholder="Escribe aquí. Puedes guardar también enlaces…"/><div className="note-form-actions"><small>{text.length}/1000</small>{editing&&<button type="button" className="secondary" onClick={()=>{setEditing(null);setText('')}}>Cancelar</button>}<button className="primary" disabled={busy||!text.trim()}><Plus size={16}/>{busy?'Guardando…':'Guardar nota'}</button></div></form></section>
  {error&&<div className="alert" role="alert">{error}<button className="text-link" onClick={()=>void load()}>Reintentar</button></div>}{saved&&<p className="inline-success" role="status"><Check size={15}/> Nota guardada</p>}
  <div className="notes-search"><Search size={18}/><label htmlFor="notes-search" className="sr-only">Buscar en mis notas</label><input id="notes-search" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar en mis notas…"/></div>
  <p className="form-hint">{loading?'Cargando notas…':`${visible.length} notas visibles · búsqueda en las ${notes.length} notas cargadas`}</p><div className="notes-grid">{visible.map(n=><article className="note saved-note" key={n.id}><p>{String(n.text).split(/(https?:\/\/[^\s]+)/g).map((part,i)=>/^https?:\/\//.test(part)?<a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a>:part)}</p><div className="between"><small>{dateTime(n.created_at)}</small><div><button className="icon-button" aria-label="Editar nota" onClick={()=>{setEditing(n.id);setText(n.text);setSaved(false);document.getElementById('quick-note')?.focus();window.scrollTo({top:0,behavior:'smooth'})}}><Pencil size={16}/></button><button className="delete icon-button" aria-label="Eliminar nota" onClick={()=>{if(editing===n.id){setEditing(null);setText('')}queue.schedule(`note:${n.id}`,'Nota pendiente de eliminar',async()=>{await api('notes','DELETE',undefined,{id:String(n.id)});setNotes(current=>current.filter(item=>item.id!==n.id));await load()})}}><Trash2 size={16}/></button></div></div></article>)}</div>{!loading&&!visible.length&&<p className="empty">{query?'No hay notas que coincidan.':'Tus ideas aparecerán aquí cuando guardes la primera nota.'}</p>}<UndoTray queue={queue}/></>;
}
export function FinanceInsights({api}:{api:PanelApi}){
  const [data,setData]=useState<any>(null),[error,setError]=useState('');
  const load=useCallback(()=>{setError('');api('finance_insights').then(setData).catch(e=>setError(e.message))},[api]);useEffect(load,[load]);
  const summary=data?financeSummary(data.expenses,today()):null;
  return <section className="card finance-insights"><div className="card-heading"><h2>Tu gasto, con perspectiva</h2><span className="experience-kicker">ESTE MES</span></div>{error?<p className="error" role="alert">{error} <button className="text-link" onClick={load}>Reintentar</button></p>:!summary?<p className="form-hint">Preparando comparativa…</p>:<><div className="insight-comparison"><div><span>Gastado hasta hoy</span><strong>{euro(summary.spent)}</strong></div><div><span>Mismo tramo del mes anterior</span><strong>{euro(summary.before)}</strong></div><span className={`insight-change ${summary.difference<=0?'lower':'higher'}`}>{summary.difference<=0?<ArrowDownRight size={18}/>:<ArrowUpRight size={18}/>} {summary.percent===null?'Sin base para comparar':`${Math.abs(summary.percent)} % ${summary.difference<=0?'menos':'más'}`}</span></div>{data.truncated&&<p className="form-hint">Comparativa parcial: se han podido cargar {data.expenses.length} movimientos del periodo.</p>}<details className="insight-recurring"><summary>Posibles cargos recurrentes {summary.recurring.length>0&&`· ${summary.recurring.length}`}</summary><p className="form-hint">Estimación: al menos tres meses, intervalos mensuales e importes similares. Revisa antes de considerarlos suscripciones.</p>{summary.recurring.length?summary.recurring.map((r,i)=><div className="list-row" key={i}><span className="row-main"><strong>{r.name}</strong><small>{r.count} cargos parecidos detectados</small></span><strong>{euro(r.amount)}</strong></div>):<p className="empty">Aún no hay un patrón mensual suficientemente claro.</p>}</details></>}</section>;
}
const fields:Record<string,{title:string;question:string;items:[string,string,string,boolean][]}>={
 tasks:{title:'Revisar tarea sin hora',question:'¿Apunto esta tarea?',items:[['text','Tarea','text',true],['scheduled_on','Día (sin hora)','date',true]]},
 debts:{title:'Revisar deuda',question:'¿Guardo esta deuda?',items:[['person','Persona','text',true],['amount','Importe (€)','number',true],['description','Concepto','text',true],['direction','Situación','debt_direction',true],['incurred_on','Fecha del gasto','date',true]]},
 consumption_goals:{title:'Revisar objetivo semanal',question:'¿Guardo este objetivo?',items:[['item','Objetivo','goal_item',true],['weekly_limit','Máximo semanal','integer',true]]},
 expenses:{title:'Revisar gasto',question:'¿Apunto este gasto?',items:[['description','Descripción','text',true],['amount','Importe (€)','number',true],['category','Categoría','category',true],['date','Fecha','date',true]]},
 incomes:{title:'Revisar ingreso',question:'¿Apunto este ingreso?',items:[['description','Descripción','text',true],['amount','Importe (€)','number',true],['date','Fecha','date',true]]},
 reminders:{title:'Revisar recordatorio',question:'¿Guardo este recordatorio?',items:[['text','Qué recordar','text',true],['notes','Indicaciones','textarea',false],['local_datetime','Fecha y hora de Madrid','datetime-local',true],['repeat','Repetición','repeat',false],['advance_minutes','Aviso previo','advance',false]]},
 calendar:{title:'Revisar evento',question:'¿Creo este evento?',items:[['title','Evento','text',true]]}, notes:{title:'Revisar nota',question:'¿Guardo esta nota?',items:[['text','Nota','textarea',true]]},
 habits:{title:'Revisar hábito',question:'¿Empiezo a seguir este hábito?',items:[['name','Hábito','text',true]]}, shopping_items:{title:'Revisar producto',question:'¿Lo añado a la compra?',items:[['text','Producto','text',true]]},
 price_watches:{title:'Revisar aviso de precio',question:'¿Vigilo este precio?',items:[['query','Producto','text',true],['max_price','Precio objetivo (€), opcional','number',false]]},
 budgets:{title:'Revisar presupuesto',question:'¿Guardo este presupuesto?',items:[['category','Categoría','category',true],['monthly_limit','Límite mensual (€)','number',true]]},
 weight_entries:{title:'Revisar peso',question:'¿Apunto este peso?',items:[['date','Fecha','date',true],['kg','Peso (kg)','number',true]]},
};
const OPTION_LABELS:Record<string,string>={receivable:'Me debe',payable:'Debo',tobacco:'Compras de tabaco',energy:'Latas de energética','':'Sin especificar',daily:'Cada día',weekdays:'Lunes a viernes',weekly:'Cada semana',monthly:'Cada mes','0':'Sin aviso previo','30':'30 minutos antes','1440':'Un día antes'};
const WEEKDAYS=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
const NUMERIC_FIELDS=['amount','monthly_limit','kg','max_price','advance_minutes','duration_minutes','weekly_limit'];
const SELECT_TYPES=['category','repeat','advance','debt_direction','goal_item'];
/** El valor con que arranca cada campo: lo que propuso el modelo o, si falta, el mismo valor por defecto que el formulario. */
function initialValue(draft:Draft,name:string){return draft.values[name]??(['date','scheduled_on','incurred_on'].includes(name)?today():name==='duration_minutes'?60:'')}
/** Los campos que se guardan: los de la propuesta y, en eventos, fecha o fecha y hora según venga con hora. */
function proposalItems(draft:Draft):[string,string,string,boolean][]{
  const items=fields[draft.resource]?.items??[];
  if(draft.resource!=='calendar')return items;
  return [...items,...(draft.values.local_datetime?[['local_datetime','Fecha y hora','datetime-local',true],['duration_minutes','Duración (minutos)','integer',true]]:[['date','Fecha','date',true]]) as [string,string,string,boolean][]];
}
/** Lo mismo que mandaría el formulario si se confirmara sin tocar nada. */
function proposalPayload(draft:Draft){
  const payload:Record<string,any>={};
  for(const [name,,type] of proposalItems(draft)){const value=initialValue(draft,name);payload[name]=value===''&&type==='category'?'Otros':value}
  for(const key of NUMERIC_FIELDS)if(key in payload)payload[key]=payload[key]===''?null:Number(payload[key]);
  if(payload.repeat==='')payload.repeat=null;
  if(draft.resource==='habits')payload.scheduled_days=String(draft.values.scheduled_days??'1,2,3,4,5,6,7').split(',').map(Number);
  return payload;
}
/** «2026-11-05T09:30» → «jueves, 5 de noviembre, 09:30». La hora ya es de Madrid: se formatea sin convertir. */
function localDateText(value:string,withTime:boolean){
  const [date,time]=value.split('T'),[y,m,d]=date.split('-').map(Number);
  const day=new Intl.DateTimeFormat('es-ES',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(y,m-1,d)));
  return withTime&&time?`${day}, ${time.slice(0,5)}`:day;
}
function displayValue(type:string,name:string,value:string|number){
  if(value==='')return '';
  if(SELECT_TYPES.includes(type))return OPTION_LABELS[String(value)]??String(value);
  if(type==='datetime-local')return localDateText(String(value),true);
  if(type==='date')return localDateText(String(value),false);
  if(['amount','monthly_limit','max_price'].includes(name))return euro(Number(value));
  if(name==='kg')return `${value} kg`;
  return String(value);
}
/** La propuesta del chat como pregunta de sí o no, dentro de la conversación. «Corregir» abre el formulario completo. */
export function ProposalConfirm({draft,api,onEdit,onSaved,onDismiss}:{draft:Draft;api:PanelApi;onEdit:()=>void;onSaved:()=>Promise<void>;onDismiss:()=>void}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const config=fields[draft.resource];if(!config)return null;
  const rows=proposalItems(draft).map(([name,label,type,required])=>({name,label,required,text:displayValue(type,name,initialValue(draft,name))}));
  if(draft.resource==='habits')rows.push({name:'scheduled_days',label:'Días',required:true,text:String(draft.values.scheduled_days??'1,2,3,4,5,6,7').split(',').map(n=>WEEKDAYS[Number(n)-1]).filter(Boolean).join(', ')});
  const missing=rows.filter(r=>r.required&&!r.text).map(r=>r.label);
  async function confirm(){setBusy(true);setError('');try{await api(draft.resource,'POST',proposalPayload(draft));await onSaved()}catch(e){setError(e instanceof Error?e.message:'No se pudo guardar.')}finally{setBusy(false)}}
  return <div className="proposal-confirm" role="group" aria-labelledby="proposal-question"><p id="proposal-question" className="proposal-question">{config.question}</p><dl>{rows.filter(r=>r.text||r.required).map(r=><div key={r.name}><dt>{r.label}</dt><dd className={r.text?'':'is-missing'}>{r.text||'Falta'}</dd></div>)}</dl>
    {missing.length>0&&<p className="form-hint">Falta {missing.join(' y ').toLowerCase()}: complétalo para poder guardarlo.</p>}{error&&<p className="error" role="alert">{error}</p>}
    <div className="proposal-confirm-actions">{missing.length?<button className="primary" onClick={onEdit} disabled={busy}><Pencil size={16}/> Completar</button>:<button className="primary" onClick={()=>void confirm()} disabled={busy}><Check size={16}/>{busy?'Guardando…':'Sí, guárdalo'}</button>}<button className="secondary" onClick={onDismiss} disabled={busy}>No</button>{!missing.length&&<button className="text-link" onClick={onEdit} disabled={busy}>Corregir</button>}</div></div>;
}
export function ProposalEditor({draft,api,onClose,onSaved}:{draft:Draft;api:PanelApi;onClose:()=>void;onSaved:()=>Promise<void>}){
  const ref=useRef<HTMLDialogElement>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[allDay,setAllDay]=useState(!draft.values.local_datetime);
  const config=fields[draft.resource];
  useEffect(()=>{ref.current?.showModal();ref.current?.querySelector<HTMLElement>('input,textarea,select')?.focus()},[]);
  if(!config)return null;
  async function save(e:FormEvent<HTMLFormElement>){e.preventDefault();setError('');const formData=new FormData(e.currentTarget),payload:Record<string,any>=Object.fromEntries(formData);if(draft.resource==='habits'){payload.scheduled_days=formData.getAll('scheduled_days').map(Number);if(!payload.scheduled_days.length){setError('Elige al menos un día.');return}}setBusy(true);for(const k of ['amount','monthly_limit','kg','max_price','advance_minutes','duration_minutes','weekly_limit'])if(k in payload)payload[k]=payload[k]===''?null:Number(payload[k]);if(payload.repeat==='')payload.repeat=null;
    try{await api(draft.resource,'POST',payload);await onSaved();onClose()}catch(e){setError(e instanceof Error?e.message:'No se pudo guardar.')}finally{setBusy(false)}}
  const input=(name:string,label:string,type:string,required:boolean)=>{const value=initialValue(draft,name);const options=type==='debt_direction'?['receivable','payable']:type==='goal_item'?['tobacco','energy']:type==='category'?[...(draft.resource==='budgets'?['Total']:[]),'Supermercado','Restaurantes','Transporte','Hogar','Suscripciones','Ocio','Salud','Compras','Otros']:type==='repeat'?['','daily','weekdays','weekly','monthly']:['','0','30','1440'];    return <label key={name}>{label}{['category','repeat','advance','debt_direction','goal_item'].includes(type)?<select name={name} defaultValue={value===''?(type==='category'?'Otros':''):String(value)} required={required}>{options.map(o=><option key={o} value={o}>{OPTION_LABELS[o]??o}</option>)}</select>:type==='textarea'?<textarea name={name} defaultValue={value} required={required} maxLength={1000}/>:<input name={name} type={type==='integer'?'number':type} defaultValue={value} required={required} step={type==='number'?'0.01':type==='integer'?'1':undefined} min={type==='number'?'0.01':type==='integer'?'0':undefined} maxLength={name==='text'?500:200} inputMode={type==='number'?'decimal':undefined}/>}</label>};
  return <dialog ref={ref} className="add-dialog proposal-dialog" onCancel={e=>{if(busy)e.preventDefault()}} onClose={onClose} aria-labelledby="proposal-title"><div className="card-heading"><h2 id="proposal-title">{config.title}</h2><button className="icon-button" disabled={busy} onClick={onClose} aria-label="Cerrar propuesta"><X size={18}/></button></div><p className="proposal-intro">Es una propuesta. Puedes corregirla; todavía no se ha guardado nada.</p><form onSubmit={save} className="proposal-fields">{config.items.map(([n,l,t,r])=>input(n,l,t,r))}{draft.resource==='habits'&&<fieldset className="proposal-weekdays"><legend>Días del hábito</legend>{['L','M','X','J','V','S','D'].map((label,index)=><label key={index}><input type="checkbox" name="scheduled_days" value={index+1} defaultChecked={String(draft.values.scheduled_days??'1,2,3,4,5,6,7').split(',').map(Number).includes(index+1)} aria-label={['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'][index]}/><span>{label}</span></label>)}</fieldset>}{draft.resource==='calendar'&&<><label className="optional-time"><input type="checkbox" checked={allDay} onChange={e=>setAllDay(e.target.checked)}/> Todo el día</label>{allDay?input('date','Fecha','date',true):<>{input('local_datetime','Fecha y hora de Madrid','datetime-local',true)}{input('duration_minutes','Duración (minutos)','number',true)}</>}</>}{error&&<p className="error" role="alert">{error}</p>}<div className="proposal-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary" disabled={busy}><Check size={16}/>{busy?'Guardando…':'Confirmar y guardar'}</button></div></form></dialog>;
}
