import type {FormEvent} from 'react';
import type {PanelApi} from './ExperiencePanels';
import {Panel,ResourceState,useResource} from './AssistantPanels';

type Kind='order'|'booking'|'invoice'|'flight'|'commitment';
type Candidate={id:number;kind:Kind;sender:string;subject:string;received_on:string;merchant:string|null;reference:string|null;amount:number|null;happens_on:string|null};
type EmailImport={types:{id:Kind;label:string}[];selected:Kind[];candidates:Candidate[]};
/** Qué se crea al aceptar y qué hace falta para ello. */
const KINDS:Record<Kind,{title:string;result:string;name:string;date?:string;hasAmount?:boolean}>={
  order:{title:'Pedido',result:'Guardar pedido',name:'Tienda',hasAmount:true},
  invoice:{title:'Factura',result:'Prever el pago',name:'Concepto',date:'Día del cobro',hasAmount:true},
  booking:{title:'Reserva',result:'Añadir a la agenda',name:'Título',date:'Día'},
  flight:{title:'Vuelo',result:'Añadir a la agenda',name:'Título',date:'Día'},
  commitment:{title:'Compromiso',result:'Crear tarea',name:'Tarea',date:'Día (opcional)'},
};
const day=(date:string)=>new Intl.DateTimeFormat('es-ES',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(`${date}T00:00:00Z`));

/** Lo encontrado en el correo, siempre a la espera de que se revise: nada se guarda sin aceptarlo. */
export function EmailImportPanel({api}:{api:PanelApi}){
  const state=useResource<EmailImport>(api,'email_import'),{data,run,isBusy}=state;
  const write=(changes:object,done:string)=>run(()=>api('email_import','POST',changes),done);
  return <Panel title="Encontrado en tu correo">
    <ResourceState state={state} loading="Cargando lo encontrado…"/>
    {data&&<>
      {data.candidates.map(candidate=><CandidateForm key={candidate.id} candidate={candidate} isBusy={isBusy} write={write}/>)}
      {!data.candidates.length&&<p className="empty">{data.selected.length?'No hay nada por revisar.':'Desactivado: no se mira tu correo.'}</p>}
      {data.selected.length>0&&<button className="secondary" type="button" disabled={isBusy} onClick={()=>void write({action:'scan'},'Correo revisado.')}>{isBusy?'Buscando…':'Buscar en los últimos 30 días'}</button>}
      <details className="inner-detail"><summary>Qué busco en tu correo</summary>
        <form className="stack-form preferences-form" key={data.selected.join()} onSubmit={(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();void write({action:'types',types:new FormData(e.currentTarget).getAll('types')},'Guardado.')}}>
          <fieldset className="topic-list"><legend>Tipos de correo</legend>{data.types.map(type=><label key={type.id}><input type="checkbox" name="types" value={type.id} defaultChecked={data.selected.includes(type.id)}/>{type.label}</label>)}</fieldset>
          <button className="secondary" disabled={isBusy}>Guardar tipos</button>
        </form>
        <p className="form-hint">Solo leo remitente, asunto y fecha, y no se lo mando a nadie. Sin ningún tipo marcado no se busca nada. Para retirar el permiso del todo, desconecta Google en Ajustes.</p>
      </details>
    </>}
  </Panel>;
}

function CandidateForm({candidate,isBusy,write}:{candidate:Candidate;isBusy:boolean;write:(changes:object,done:string)=>Promise<boolean>}){
  const {id,kind,subject}=candidate,{title,result,name,date,hasAmount}=KINDS[kind];
  const suggested=kind==='order'?candidate.merchant:kind==='commitment'?subject:[title,candidate.merchant,candidate.reference].filter(Boolean).join(' · ');
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();void write({action:'accept',id,...Object.fromEntries(new FormData(e.currentTarget))},'Guardado.');
  }
  return <form className="stack-form rule-form email-candidate" onSubmit={submit} aria-label={`${title}: ${subject}`}>
    <p className="settings-text"><strong>{title}{candidate.reference&&` ${candidate.reference}`}</strong><br/><small>«{subject}», de {candidate.sender}, {day(candidate.received_on)}</small></p>
    <div className="form-row">
      <label>{name}<input name="merchant" required maxLength={100} defaultValue={suggested?.slice(0,100)??''}/></label>
      {hasAmount&&<label>Importe{kind==='order'&&' (opcional)'}<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required={kind!=='order'} defaultValue={candidate.amount??''}/></label>}
      {date&&<label>{date}<input name="happens_on" type="date" required={kind!=='commitment'} defaultValue={candidate.happens_on??''}/></label>}
    </div>
    <div className="button-row"><button className="primary" disabled={isBusy}>{result}</button><button type="button" className="secondary" disabled={isBusy} aria-label={`Descartar: ${subject}`} onClick={()=>void write({action:'dismiss',id},'Descartado.')}>Descartar</button></div>
  </form>;
}
