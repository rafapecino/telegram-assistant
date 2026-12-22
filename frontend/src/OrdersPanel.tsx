import {useState,type FormEvent} from 'react';
import type {PanelApi} from './ExperiencePanels';
import {Panel,ResourceState,useResource} from './AssistantPanels';

type Status='open'|'received'|'returning'|'returned';
type Order={id:number;merchant:string;item:string|null;amount:number|null;ordered_on:string;return_by:string|null;status:Status;expense_id:number|null};
const STATUS_NAMES:Record<Status,string>={open:'En camino',received:'Recibido',returning:'Devolución en marcha',returned:'Devuelto'};
const euros=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'});
const day=(date:string)=>new Intl.DateTimeFormat('es-ES',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(`${date}T00:00:00Z`));

/** Pedidos apuntados por el usuario. No crean gastos: se unen al cargo que trae el banco. */
export function OrdersPanel({api}:{api:PanelApi}){
  const state=useResource<Order[]>(api,'orders'),{data,run,isBusy}=state;
  const write=(changes:object,done:string)=>run(()=>api('orders','POST',changes),done);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget;
    if(await write({action:'create',...Object.fromEntries(new FormData(form))},'Pedido guardado.'))form.reset();
  }
  return <Panel title="Mis pedidos y devoluciones">
    <ResourceState state={state} loading="Cargando tus pedidos…"/>
    {data&&!data.length&&<p className="empty">Aún no has apuntado ningún pedido.</p>}
    {data?.map(order=><OrderRow key={order.id} order={order} isBusy={isBusy} write={write}/>)}
    <details className="inner-detail"><summary>Añadir un pedido</summary><form className="stack-form rule-form" onSubmit={submit}>
      <OrderFields/>
      <button className="primary" disabled={isBusy}>Guardar pedido</button>
    </form></details>
    <p className="form-hint">Un pedido no suma ningún gasto: se une al cargo del banco cuando coinciden la tienda y el importe. Para que te avise del fin del plazo, activa «Pedidos y plazos de devolución» en Automatizaciones.</p>
  </Panel>;
}

function OrderFields({order}:{order?:Order}){
  return <>
    <div className="form-row"><label>Tienda<input name="merchant" required maxLength={100} defaultValue={order?.merchant}/></label><label>Qué has pedido (opcional)<input name="item" maxLength={200} defaultValue={order?.item??''}/></label></div>
    <div className="form-row"><label>Importe (opcional)<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" defaultValue={order?.amount??''}/></label><label>Fecha del pedido<input name="ordered_on" type="date" defaultValue={order?.ordered_on}/></label><label>Se puede devolver hasta<input name="return_by" type="date" defaultValue={order?.return_by??''}/></label></div>
  </>;
}

function OrderRow({order,isBusy,write}:{order:Order;isBusy:boolean;write:(changes:object,done:string)=>Promise<boolean>}){
  const [isEditing,setIsEditing]=useState(false),[isDeleting,setIsDeleting]=useState(false);
  const name=order.item??order.merchant,setStatus=(status:Status,done:string)=>void write({action:'status',id:order.id,status},done);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(await write({action:'edit',id:order.id,...Object.fromEntries(new FormData(e.currentTarget))},'Pedido actualizado.'))setIsEditing(false);
  }
  if(isEditing)return <form className="stack-form rule-form" onSubmit={submit}><OrderFields order={order}/><div className="button-row"><button className="primary" disabled={isBusy}>Guardar cambios</button><button type="button" className="secondary" onClick={()=>setIsEditing(false)}>Cancelar</button></div></form>;
  const details=[order.item&&order.merchant,`pedido el ${day(order.ordered_on)}`,order.amount!==null&&euros.format(order.amount),order.expense_id&&'cargado en el banco',order.return_by&&order.status!=='returned'&&`devolución hasta el ${day(order.return_by)}`].filter(Boolean).join(' · ');
  return <div className="list-row wrap-row">
    <span className="row-main"><strong>{name}</strong><small>{STATUS_NAMES[order.status]} · {details}</small></span>
    <span className="button-row">
      {order.status==='open'&&<button className="secondary" disabled={isBusy} aria-label={`Recibido: ${name}`} onClick={()=>setStatus('received','Marcado como recibido.')}>Recibido</button>}
      {(order.status==='open'||order.status==='received')&&<button className="secondary" disabled={isBusy} aria-label={`Lo devuelvo: ${name}`} onClick={()=>setStatus('returning','Apuntado. Buscaré el reembolso en tus ingresos.')}>Lo devuelvo</button>}
      {order.status==='returning'&&<><button className="secondary" disabled={isBusy} aria-label={`Reembolsado: ${name}`} onClick={()=>setStatus('returned','Devolución terminada.')}>Reembolsado</button><button className="secondary" disabled={isBusy} aria-label={`Me lo quedo: ${name}`} onClick={()=>setStatus('received','Devolución anulada.')}>Me lo quedo</button></>}
      <button className="text-link" disabled={isBusy} aria-label={`Editar: ${name}`} onClick={()=>setIsEditing(true)}>Editar</button>
      <button className="text-link danger-link" disabled={isBusy} aria-label={`Borrar: ${name}`} onClick={()=>isDeleting?void write({action:'delete',id:order.id},'Pedido borrado.'):setIsDeleting(true)}>{isDeleting?'Confirmar borrado':'Borrar'}</button>
    </span>
  </div>;
}
