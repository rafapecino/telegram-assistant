import {useState,type FormEvent} from 'react';
import type {PanelApi} from './ExperiencePanels';
import {Panel,ResourceState,useResource} from './AssistantPanels';

type Named={id:number;name:string};
type Values=Record<string,unknown>;
type Rule={id:number;config:Values&{trigger:string};action:string;message:string|null;status:string;interpretation:string;nextCheckAt:string|null;last_checked_at:string|null;last_reason:string|null;runs:{id:number;title:string;reason:string;fired_at:string}[]};
type Options={categories:string[];habits:Named[];stops:Named[];watches:Named[]};
type Preview={interpretation:string;nextCheckAt:string;simulation:string};
const TRIGGERS:[string,string][]=[['spending','Si gasto más de una cantidad al mes'],['rain','Si mañana llueve'],['income','Cuando cobre'],['habit_missed','Si falto a un hábito'],['transit','Consultar un bus a una hora'],['price','Si baja un producto y me llega'],['balance_low','Si mi saldo previsto baja de una cantidad']];
const ACTIONS:[string,string][]=[['notify','Avisarme'],['task','Proponerme una tarea'],['summary','Contarlo en el resumen de la mañana']];
const DAYS=['L','M','X','J','V','S','D'],DAY_NAMES=['lunes','martes','miércoles','jueves','viernes','sábado','domingo'];
const dateTime=(value:string)=>new Intl.DateTimeFormat('es-ES',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Madrid'}).format(new Date(value));
const problemText=(e:unknown)=>e instanceof Error?e.message:'No se pudo hacer. Inténtalo de nuevo.';
function readForm(form:HTMLFormElement):Values{
  const data=new FormData(form);
  return {...Object.fromEntries(data),weekdays:data.getAll('weekdays').map(Number)};
}

/** Automatizaciones: se escriben con palabras o con el formulario, y solo se activan después de ver qué harían. */
export function RulesPanel({api}:{api:PanelApi}){
  const state=useResource<{rules:Rule[];options:Options}>(api,'rules'),{data,run,isBusy}=state;
  const [draft,setDraft]=useState<{values:Values;question:string|null;version:number}|null>(null),[editedId,setEditedId]=useState<number|null>(null),[error,setError]=useState(''),[isReading,setIsReading]=useState(false);
  async function interpret(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget;setIsReading(true);setError('');
    try{const result=await api('rule_draft','POST',{text:new FormData(form).get('text')});setDraft({values:result.draft,question:result.question,version:Date.now()});form.reset()}
    catch(problem){setError(problemText(problem))}finally{setIsReading(false)}
  }
  return <Panel title="Tus automatizaciones">
    <ResourceState state={state} loading="Cargando tus automatizaciones…"/>
    {data&&<>
      {!data.rules.length&&<p className="empty">Aún no tienes ninguna.</p>}
      {data.rules.map(rule=><div className="editable-row" key={rule.id}>
        <div className="list-row">
          <span className="row-main"><strong>{rule.interpretation}</strong><small>{rule.status==='paused'?'En pausa.':`Próxima comprobación: ${dateTime(rule.nextCheckAt!)}.`}{rule.last_checked_at&&` Última, el ${dateTime(rule.last_checked_at)}: ${rule.last_reason}`}</small></span>
          <span className="button-row">
            <button className="secondary" disabled={isBusy} aria-label={`${rule.status==='paused'?'Reanudar':'Pausar'}: ${rule.interpretation}`} onClick={()=>void run(()=>api('rules','POST',{id:rule.id,action:rule.status==='paused'?'resume':'pause'}),rule.status==='paused'?'Activa otra vez.':'En pausa.')}>{rule.status==='paused'?'Reanudar':'Pausar'}</button>
            <button className="secondary" disabled={isBusy} aria-expanded={editedId===rule.id} aria-label={`Editar: ${rule.interpretation}`} onClick={()=>setEditedId(editedId===rule.id?null:rule.id)}>Editar</button>
            <button className="text-link danger-link" disabled={isBusy} aria-label={`Borrar: ${rule.interpretation}`} onClick={()=>{if(window.confirm(`¿Borrar «${rule.interpretation}»?`))void run(()=>api('rules','POST',{id:rule.id,action:'delete'}),'Automatización borrada.')}}>Borrar</button>
          </span>
        </div>
        {editedId===rule.id&&<RuleForm api={api} options={data.options} saved={{...rule.config,action_type:rule.action,message:rule.message}} isBusy={isBusy} save={async values=>{if(await run(()=>api('rules','POST',{...values,id:rule.id,action:'edit'}),'Cambios activados.'))setEditedId(null)}}/>}
        {rule.runs.length>0&&<details className="inner-detail"><summary>Por qué avisó ({rule.runs.length})</summary><ul className="plan-notes">{rule.runs.map(item=><li key={item.id}><strong>{dateTime(item.fired_at)}</strong>: {item.title} {item.reason}</li>)}</ul></details>}
      </div>)}
      <form className="stack-form rule-form" onSubmit={interpret}>
        <label>Dímela con tus palabras<input name="text" required maxLength={500} placeholder="Si mañana llueve, recuérdame el paraguas"/></label>
        <button className="secondary" disabled={isReading}>{isReading?'Interpretando…':'Interpretar'}</button>
      </form>
      {error&&<p className="error" role="alert">{error}</p>}
      <details className="inner-detail" open={!!draft} key={draft?.version??0}><summary>{draft?'Lo que he entendido':'Crearla paso a paso'}</summary>
        {draft?.question&&<p className="notice" role="status">Me falta un dato: {draft.question}</p>}
        <RuleForm api={api} options={data.options} saved={draft?.values??{}} isBusy={isBusy} save={async values=>{if(await run(()=>api('rules','POST',{...values,action:'create'}),'Automatización activada.'))setDraft(null)}}/>
      </details>
    </>}
  </Panel>;
}

function RuleForm({api,options,saved,isBusy,save}:{api:PanelApi;options:Options;saved:Values;isBusy:boolean;save:(values:Values)=>Promise<void>}){
  const [trigger,setTrigger]=useState(String(saved.trigger??'spending')),[preview,setPreview]=useState<{values:Values;result:Preview}|null>(null),[error,setError]=useState(''),[isLoading,setIsLoading]=useState(false);
  async function simulate(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const values=readForm(e.currentTarget);setIsLoading(true);setError('');
    try{setPreview({values,result:(await api('rules','POST',{...values,action:'preview'})).preview})}
    catch(problem){setPreview(null);setError(problemText(problem))}finally{setIsLoading(false)}
  }
  // Cualquier cambio invalida la vista previa: lo que se activa es siempre lo que se ha visto.
  return <form className="stack-form rule-form" onSubmit={simulate} onChange={()=>setPreview(null)}>
    <label>Cuándo<select name="trigger" value={trigger} onChange={e=>setTrigger(e.target.value)}>{TRIGGERS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    <TriggerFields trigger={trigger} options={options} saved={saved}/>
    <div className="form-row"><label>Qué hago<select name="action_type" defaultValue={String(saved.action_type??'notify')}>{ACTIONS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label>Qué te recuerdo (opcional)<input name="message" maxLength={200} defaultValue={String(saved.message??'')}/></label></div>
    <button className="secondary" disabled={isLoading}>{isLoading?'Simulando…':'Ver qué haría'}</button>
    {error&&<p className="error" role="alert">{error}</p>}
    {preview&&<div className="rule-preview" role="status"><p><strong>{preview.result.interpretation}</strong></p><p>Próxima comprobación: {dateTime(preview.result.nextCheckAt)}.</p><p>{preview.result.simulation}</p><button type="button" className="primary" disabled={isBusy} onClick={()=>void save(preview.values)}>Activar</button></div>}
  </form>;
}

function TriggerFields({trigger,options,saved}:{trigger:string;options:Options;saved:Values}){
  const text=(name:string,fallback='')=>String(saved[name]??fallback);
  const pick=(name:string,label:string,items:Named[],hint:string)=>items.length?<label>{label}<select name={name} required defaultValue={text(name)}><option value="">Elige…</option>{items.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>:<p className="form-hint">{hint}</p>;
  if(trigger==='spending')return <div className="form-row"><label>Categoría<select name="category" defaultValue={text('category')}><option value="">Todos los gastos</option>{options.categories.map(name=><option key={name}>{name}</option>)}</select></label><label>Más de (€)<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required defaultValue={text('amount')}/></label></div>;
  if(trigger==='rain')return <label>Hora a la que miro la previsión<input name="at" type="time" required defaultValue={text('at','20:00')}/></label>;
  if(trigger==='income')return <label>Quién te paga, como sale en el banco<input name="payer" maxLength={100} required defaultValue={text('payer')}/></label>;
  if(trigger==='habit_missed')return <div className="form-row">{pick('habit_id','Hábito',options.habits,'Primero crea el hábito en Hábitos.')}<label>Faltas seguidas<input name="times" type="number" min={1} max={14} required defaultValue={text('times','3')}/></label></div>;
  if(trigger==='balance_low')return <label>Avísame si el saldo previsto a 30 días baja de (€)<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required defaultValue={text('amount')}/></label>;
  if(trigger==='price')return pick('watch_id','Producto',options.watches,'Primero vigila el producto en Precios.');
  const days=Array.isArray(saved.weekdays)?saved.weekdays:[];
  return <>
    <fieldset className="topic-list weekday-list"><legend>Días</legend>{DAYS.map((day,index)=><label key={day}><input type="checkbox" name="weekdays" value={index+1} defaultChecked={days.includes(index+1)} aria-label={DAY_NAMES[index]}/>{day}</label>)}</fieldset>
    <div className="form-row"><label>Hora<input name="at" type="time" required defaultValue={text('at')}/></label>{pick('stop_id','Parada',options.stops,'Primero guarda la parada diciéndome «la parada del trabajo es la 1234».')}<label>Línea (opcional)<input name="line" maxLength={6} defaultValue={text('line')}/></label></div>
  </>;
}
