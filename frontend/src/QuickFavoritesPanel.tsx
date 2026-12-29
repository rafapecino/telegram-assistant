import {useState,type FormEvent} from 'react';
import type {PanelApi} from './ExperiencePanels';
import {Panel,ResourceState,useResource} from './AssistantPanels';

type Kind='expense'|'task'|'note';
type Favorite={id:number;label:string;kind:Kind;text:string;amount:number|null;category:string|null};
const KIND_NAMES:Record<Kind,string>={expense:'Gasto',task:'Tarea',note:'Nota'};
const CATEGORIES=['Supermercado','Restaurantes','Transporte','Hogar','Suscripciones','Ocio','Salud','Compras','Otros'];
const euro=(value:number)=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(value);

/** Botones de /rapido en Telegram: lo que se repite a menudo, para apuntarlo con un toque y una confirmación. */
export function QuickFavoritesPanel({api}:{api:PanelApi}){
  const state=useResource<Favorite[]>(api,'quick_favorites'),{data,run,isBusy}=state;
  const [kind,setKind]=useState<Kind>('expense'),[deletingId,setDeletingId]=useState<number|null>(null);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget;
    if(await run(()=>api('quick_favorite','POST',{action:'create',kind,...Object.fromEntries(new FormData(form))}),'Favorito guardado. Sale al escribir /rapido en Telegram.'))form.reset();
  }
  return <Panel title="Favoritos de /rapido">
    <ResourceState state={state} loading="Cargando tus favoritos…"/>
    {data&&!data.length&&<p className="empty">Aún no tienes favoritos.</p>}
    {data?.map(favorite=><div className="list-row wrap-row" key={favorite.id}>
      <span className="row-main"><strong>{favorite.label}</strong><small>{KIND_NAMES[favorite.kind]}: {favorite.text}{favorite.amount!==null&&` · ${euro(favorite.amount)}`}{favorite.category&&` · ${favorite.category}`}</small></span>
      <button className="text-link danger-link" disabled={isBusy} aria-label={`Borrar favorito: ${favorite.label}`} onClick={()=>{if(deletingId!==favorite.id)return setDeletingId(favorite.id);setDeletingId(null);void run(()=>api('quick_favorite','POST',{action:'delete',id:favorite.id}),'Favorito borrado.')}}>{deletingId===favorite.id?'Confirmar borrado':'Borrar'}</button>
    </div>)}
    <details className="inner-detail"><summary>Añadir un favorito</summary>
      <form className="stack-form rule-form" onSubmit={submit}>
        <div className="form-row"><label>Nombre del botón<input name="label" required maxLength={40} placeholder="Café, Basura…"/></label>
          <label>Qué apunta<select value={kind} onChange={e=>setKind(e.target.value as Kind)}>{(Object.keys(KIND_NAMES) as Kind[]).map(id=><option key={id} value={id}>{KIND_NAMES[id]}</option>)}</select></label></div>
        <label>{kind==='expense'?'Concepto':kind==='task'?'Tarea':'Nota'}<input name="text" required maxLength={kind==='expense'?100:300}/></label>
        {kind==='expense'&&<div className="form-row"><label>Importe (€)<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required/></label><label>Categoría<select name="category" defaultValue="Otros">{CATEGORIES.map(category=><option key={category}>{category}</option>)}</select></label></div>}
        <button className="primary" disabled={isBusy}>Guardar favorito</button>
      </form>
    </details>
    <p className="form-hint">Hasta 30. En Telegram, /rapido enseña los botones; al pulsar uno te pregunto antes de apuntarlo, así un toque sin querer no duplica nada.</p>
  </Panel>;
}
