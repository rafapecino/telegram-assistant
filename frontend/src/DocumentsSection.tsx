import {useState,type FormEvent} from 'react';
import type {PanelApi} from './ExperiencePanels';
import {Panel,ResourceState,useResource} from './AssistantPanels';

type Expiry={id:number;kind:string;name:string;expires_on:string;notice_days:number|null};
type Entry={id:number;kind:'fuel'|'maintenance'|'odometer';happened_on:string;odometer:number|null;liters:number|null;amount:number|null;description:string|null;expense_id:number|null};
type Vehicle={entries:Entry[];months:{month:string;total:number}[];consumption:number|null;odometer:number|null};
type Write=(changes:object,done:string)=>Promise<boolean>;
const KINDS={itv:'ITV',dni:'DNI o pasaporte',policy:'Seguro o póliza',contract:'Contrato',service:'Revisión',other:'Otro'};
const ENTRY_KINDS={fuel:'Combustible',maintenance:'Mantenimiento',odometer:'Kilómetros'};
const VISIBLE_ENTRIES=10;
const euros=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'});
const day=(date:string)=>new Intl.DateTimeFormat('es-ES',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${date}T00:00:00Z`));
const monthName=(month:string)=>new Intl.DateTimeFormat('es-ES',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${month}-01T00:00:00Z`));
const number=(value:number)=>value.toLocaleString('es-ES');
const fieldsOf=(form:HTMLFormElement)=>Object.fromEntries(new FormData(form));

export function DocumentsSection({api,today}:{api:PanelApi;today:string}){
  return <><ExpiriesPanel api={api} today={today}/><VehiclePanel api={api} today={today}/></>;
}

function ExpiriesPanel({api,today}:{api:PanelApi;today:string}){
  const state=useResource<Expiry[]>(api,'documents'),{data,run,isBusy}=state;
  const write:Write=(changes,done)=>run(()=>api('documents','POST',changes),done);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget;
    if(await write({action:'create',...fieldsOf(form)},'Vencimiento guardado.'))form.reset();
  }
  return <Panel title="Vencimientos">
    <ResourceState state={state} loading="Cargando tus vencimientos…"/>
    {data&&!data.length&&<p className="empty">Aún no hay nada que caduque.</p>}
    {data?.map(expiry=><ExpiryRow key={expiry.id} expiry={expiry} today={today} isBusy={isBusy} write={write}/>)}
    <details className="inner-detail"><summary>Añadir un vencimiento</summary><form className="stack-form rule-form" onSubmit={submit}><ExpiryFields/><button className="primary" disabled={isBusy}>Guardar vencimiento</button></form></details>
    <p className="form-hint">Solo se guardan el nombre y la fecha. No pongas números de documento.</p>
  </Panel>;
}

function ExpiryFields({expiry}:{expiry?:Expiry}){
  return <>
    <div className="form-row"><label>Tipo<select name="kind" defaultValue={expiry?.kind}>{Object.entries(KINDS).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label>Nombre<input name="name" required maxLength={100} defaultValue={expiry?.name}/></label></div>
    <div className="form-row"><label>Vence el<input name="expires_on" type="date" required defaultValue={expiry?.expires_on}/></label><label>Avisar días antes (vacío: sin aviso)<input name="notice_days" type="number" min={0} max={365} defaultValue={expiry?expiry.notice_days??'':30}/></label></div>
  </>;
}

function ExpiryRow({expiry,today,isBusy,write}:{expiry:Expiry;today:string;isBusy:boolean;write:Write}){
  const [mode,setMode]=useState<'view'|'edit'|'renew'|'delete'>('view'),{id,name,expires_on,notice_days}=expiry;
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(await write({action:mode,id,...fieldsOf(e.currentTarget)},mode==='renew'?'Renovado.':'Vencimiento actualizado.'))setMode('view');
  }
  if(mode==='edit'||mode==='renew')return <form className="stack-form rule-form" onSubmit={submit} aria-label={`${mode==='edit'?'Editar':'Renovar'} ${name}`}>
    {mode==='edit'?<ExpiryFields expiry={expiry}/>:<label>Nueva fecha de {name}<input name="expires_on" type="date" required min={expires_on}/></label>}
    <div className="button-row"><button className="primary" disabled={isBusy}>Guardar</button><button type="button" className="secondary" onClick={()=>setMode('view')}>Cancelar</button></div>
  </form>;
  return <div className="list-row wrap-row">
    <span className="row-main"><strong>{name}</strong><small>{expires_on<today?`Venció el ${day(expires_on)}`:`Vence el ${day(expires_on)}`} · {notice_days===null?'sin aviso':`aviso ${notice_days} días antes`}</small></span>
    <span className="button-row">
      <button className="secondary" disabled={isBusy} aria-label={`Renovar: ${name}`} onClick={()=>setMode('renew')}>Renovar</button>
      <button className="text-link" disabled={isBusy} aria-label={`Editar: ${name}`} onClick={()=>setMode('edit')}>Editar</button>
      <button className="text-link danger-link" disabled={isBusy} aria-label={`Borrar: ${name}`} onClick={()=>mode==='delete'?void write({action:'delete',id},'Vencimiento borrado.'):setMode('delete')}>{mode==='delete'?'Confirmar borrado':'Borrar'}</button>
    </span>
  </div>;
}

function VehiclePanel({api,today}:{api:PanelApi;today:string}){
  const state=useResource<Vehicle>(api,'vehicle'),{data,run,isBusy}=state,[kind,setKind]=useState<Entry['kind']>('fuel');
  const write:Write=(changes,done)=>run(()=>api('vehicle','POST',changes),done);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget;
    if(await write({action:'add',...fieldsOf(form)},'Apuntado.')){form.reset();setKind('fuel')}
  }
  return <Panel title="Coche">
    <ResourceState state={state} loading="Cargando lo del coche…"/>
    {data&&!data.entries.length&&<p className="empty">Apunta un repostaje, una revisión o los kilómetros.</p>}
    {data&&data.entries.length>0&&<dl className="fact-list">
      {data.months.slice(0,3).map(({month,total})=><div key={month}><dt>Coste de {monthName(month)}</dt><dd>{euros.format(total)}</dd></div>)}
      {data.consumption!==null&&<div><dt>Consumo medio</dt><dd>{number(data.consumption)} l/100 km</dd></div>}
      {data.odometer!==null&&<div><dt>Cuentakilómetros</dt><dd>{number(data.odometer)} km</dd></div>}
    </dl>}
    {data?.entries.slice(0,VISIBLE_ENTRIES).map(entry=><EntryRow key={entry.id} entry={entry} isBusy={isBusy} write={write}/>)}
    <details className="inner-detail"><summary>Añadir al coche</summary><form className="stack-form rule-form" onSubmit={submit}>
      <div className="form-row"><label>Qué<select name="kind" value={kind} onChange={e=>setKind(e.target.value as Entry['kind'])}>{Object.entries(ENTRY_KINDS).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label>Fecha<input name="happened_on" type="date" max={today} defaultValue={today}/></label></div>
      <div className="form-row">
        {kind!=='odometer'&&<label>Importe<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required/></label>}
        {kind==='fuel'&&<label>Litros (opcional)<input name="liters" type="number" inputMode="decimal" min="0.01" step="0.01"/></label>}
        <label>Kilómetros{kind!=='odometer'&&' (opcional)'}<input name="odometer" type="number" inputMode="numeric" min={0} required={kind==='odometer'}/></label>
      </div>
      {kind!=='odometer'&&<><div className="form-row"><label>Concepto (opcional)<input name="description" maxLength={200}/></label></div><label className="checkbox-line"><input type="checkbox" name="is_cash"/>Lo pagué en efectivo: súmalo a mis gastos</label></>}
      <button className="primary" disabled={isBusy}>Guardar en el coche</button>
    </form></details>
    <p className="form-hint">Lo pagado con tarjeta no se suma otra vez: se une al cargo del banco del mismo importe.</p>
  </Panel>;
}

function EntryRow({entry,isBusy,write}:{entry:Entry;isBusy:boolean;write:Write}){
  const [isDeleting,setIsDeleting]=useState(false),name=entry.description??ENTRY_KINDS[entry.kind];
  const details=[day(entry.happened_on),entry.amount!==null&&euros.format(entry.amount),entry.liters!==null&&`${number(entry.liters)} l`,entry.odometer!==null&&`${number(entry.odometer)} km`,entry.amount!==null&&(entry.expense_id?'en Finanzas':'sin cargo en el banco todavía')].filter(Boolean).join(' · ');
  return <div className="list-row"><span className="row-main"><strong>{name}</strong><small>{details}</small></span>
    <button className="text-link danger-link" disabled={isBusy} aria-label={`Borrar: ${name}, ${day(entry.happened_on)}`} onClick={()=>isDeleting?void write({action:'delete',id:entry.id},'Borrado.'):setIsDeleting(true)}>{isDeleting?'Confirmar borrado':'Borrar'}</button></div>;
}
