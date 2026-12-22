import {useState,type FormEvent} from 'react';
import type {PanelApi} from './ExperiencePanels';
import {Panel,ResourceState,useResource} from './AssistantPanels';

type Role='owner'|'editor'|'viewer';
type Kind='shopping'|'task'|'expense';
type Member={id:number;name:string;role:Role;isActive:boolean};
type Item={id:number;kind:Kind;text:string;is_done:boolean;amount:number|null;created_by:number};
type Space={id:string;name:string;role:Role;me:number;seesFrom:string|null;members:Member[];items:Item[];balances:{member_id:number;name:string;amount:number}[];invitations:{id:number;role:Role;expires_at:string}[]};
type Write=(changes:object,done:string)=>Promise<boolean>;
const ROLES:Record<Role,string>={owner:'creó el espacio',editor:'puede cambiar cosas',viewer:'solo mira'};
const KINDS:Record<Kind,{title:string;label:string}>={shopping:{title:'Compra',label:'Producto'},task:{title:'Tareas',label:'Tarea'},expense:{title:'Gastos',label:'Gasto'}};
const euros=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'});
const day=(at:string)=>new Intl.DateTimeFormat('es-ES',{day:'numeric',month:'long',timeZone:'Europe/Madrid'}).format(new Date(at));
const balanceText=(amount:number,isMe:boolean)=>amount>0?`${isMe?'te':'le'} deben ${euros.format(amount)}`:`${isMe?'debes':'debe'} ${euros.format(-amount)}`;
const INVITATION='invitacion';

/** El enlace lleva la invitación detrás de «#»: esa parte no se envía a ningún servidor al abrirlo. */
export const invitationInUrl=()=>new URLSearchParams(window.location.hash.slice(1)).get(INVITATION);
const forgetInvitation=()=>window.history.replaceState(null,'',window.location.pathname+window.location.search);

export function SpacesSection({api}:{api:PanelApi}){
  const state=useResource<{canCreate:boolean;spaces:Space[]}>(api,'spaces'),{data,run,isBusy}=state;
  const [invitation,setInvitation]=useState(invitationInUrl);
  const write:Write=(changes,done)=>run(()=>api('spaces','POST',changes),done);
  const closeInvitation=()=>{forgetInvitation();setInvitation(null)};
  async function accept(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(await write({action:'accept',token:invitation,member:new FormData(e.currentTarget).get('member')},'Ya estás dentro.'))closeInvitation();
  }
  async function create(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget;
    if(await write({action:'create',...Object.fromEntries(new FormData(form))},'Espacio creado.'))form.reset();
  }
  return <>
    <Panel title="Espacios compartidos">
      <ResourceState state={state} loading="Cargando tus espacios…"/>
      {invitation&&<form className="stack-form rule-form" onSubmit={accept}><p className="settings-text"><strong>Te han invitado a un espacio.</strong> Las demás personas verán el nombre que pongas y lo que apuntes ahí. Nada más de ti.</p><div className="form-row"><label>Tu nombre<input name="member" required maxLength={40} autoComplete="given-name"/></label></div><div className="button-row"><button className="primary" disabled={isBusy}>Entrar en el espacio</button><button type="button" className="secondary" onClick={closeInvitation}>No, gracias</button></div></form>}
      {data&&!data.spaces.length&&!invitation&&<p className="empty">No estás en ningún espacio.</p>}
      {data?.canCreate&&<details className="inner-detail"><summary>Crear un espacio</summary><form className="stack-form rule-form" onSubmit={create}><div className="form-row"><label>Nombre del espacio<input name="name" required maxLength={60} placeholder="Piso"/></label><label>Tu nombre<input name="member" required maxLength={40}/></label></div><button className="primary" disabled={isBusy}>Crear espacio</button></form></details>}
      <p className="form-hint">Aquí solo se comparte lo que se apunta aquí. Tus finanzas, tareas, correo y memoria siguen siendo solo tuyas.</p>
    </Panel>
    {data?.spaces.map(space=><SpacePanel key={space.id} space={space} api={api} isBusy={isBusy} write={write}/>)}
  </>;
}

function SpacePanel({space,api,isBusy,write}:{space:Space;api:PanelApi;isBusy:boolean;write:Write}){
  const canWrite=space.role!=='viewer',change:Write=(changes,done)=>write({space:space.id,...changes},done);
  return <Panel title={space.name}>
    {space.seesFrom&&<p className="form-hint">Ves lo apuntado desde que entraste.</p>}
    {(Object.keys(KINDS) as Kind[]).map(kind=><ItemList key={kind} kind={kind} space={space} canWrite={canWrite} isBusy={isBusy} change={change}/>)}
    <Balances space={space} canWrite={canWrite} isBusy={isBusy} change={change}/>
    <Members space={space} api={api} isBusy={isBusy} change={change}/>
  </Panel>;
}

function ItemList({kind,space,canWrite,isBusy,change}:{kind:Kind;space:Space;canWrite:boolean;isBusy:boolean;change:Write}){
  const {title,label}=KINDS[kind],items=space.items.filter(item=>item.kind===kind);
  const nameOf=(id:number)=>space.members.find(member=>member.id===id)?.name??'Alguien';
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget;
    if(await change({action:'add_item',kind,...Object.fromEntries(new FormData(form))},'Apuntado.'))form.reset();
  }
  return <section className="space-list" aria-label={title}><h3>{title}</h3>
    {!items.length&&<p className="form-hint">Nada por ahora.</p>}
    {items.map(item=><div className="list-row" key={item.id}>
      {kind!=='expense'&&<input type="checkbox" checked={item.is_done} disabled={!canWrite||isBusy} aria-label={`Hecho: ${item.text}`} onChange={e=>void change({action:'check_item',id:item.id,isDone:e.target.checked},'Guardado.')}/>}
      <span className="row-main"><strong>{item.text}</strong><small>{nameOf(item.created_by)}{item.amount!==null&&` puso ${euros.format(item.amount)}`}</small></span>
      {canWrite&&(kind!=='expense'||item.created_by===space.me||space.role==='owner')&&<button className="text-link danger-link" disabled={isBusy} aria-label={`Borrar: ${item.text}`} onClick={()=>void change({action:'delete_item',id:item.id},'Borrado.')}>Borrar</button>}
    </div>)}
    {canWrite&&<form className="stack-form rule-form" onSubmit={submit}><div className="form-row"><label>{label}<input name="text" required maxLength={200}/></label>{kind==='expense'&&<label>Importe<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required/></label>}</div><button className="secondary" disabled={isBusy}>{kind==='expense'?'Añadir gasto que has pagado':`Añadir a ${title.toLowerCase()}`}</button></form>}
  </section>;
}

function Balances({space,canWrite,isBusy,change}:{space:Space;canWrite:boolean;isBusy:boolean;change:Write}){
  const others=space.members.filter(member=>member.isActive&&member.id!==space.me);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=new FormData(e.currentTarget),target=e.currentTarget;
    if(await change({action:'settle',member:Number(form.get('member')),amount:form.get('amount')},'Pago apuntado.'))target.reset();
  }
  if(!space.balances.length)return null;
  return <section className="space-list" aria-label="Cuentas"><h3>Cuentas</h3>
    <dl className="fact-list">{space.balances.map(({member_id,name,amount})=><div key={member_id}><dt>{member_id===space.me?'Tú':name}</dt><dd>{balanceText(amount,member_id===space.me)}</dd></div>)}</dl>
    {canWrite&&others.length>0&&<details className="inner-detail"><summary>Apuntar un pago que has hecho</summary><form className="stack-form rule-form" onSubmit={submit}><div className="form-row"><label>A quién<select name="member">{others.map(member=><option key={member.id} value={member.id}>{member.name}</option>)}</select></label><label>Importe pagado<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required/></label></div><button className="secondary" disabled={isBusy}>Guardar pago</button></form></details>}
  </section>;
}

function Members({space,api,isBusy,change}:{space:Space;api:PanelApi;isBusy:boolean;change:Write}){
  const [link,setLink]=useState(''),[error,setError]=useState(''),isOwner=space.role==='owner';
  async function invite(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=new FormData(e.currentTarget);setError('');
    try{
      const {token}=await api('spaces','POST',{space:space.id,action:'invite',role:form.get('role'),days:Number(form.get('days')),sharesHistory:form.has('sharesHistory')});
      setLink(`${window.location.origin}/#${INVITATION}=${token}`);
    }catch(problem){setError(problem instanceof Error?problem.message:'No se pudo crear el enlace.')}
  }
  return <details className="inner-detail"><summary>Personas y permisos</summary>
    {space.members.filter(member=>member.isActive).map(member=><div className="list-row wrap-row" key={member.id}>
      <span className="row-main"><strong>{member.name}{member.id===space.me&&' (tú)'}</strong><small>{ROLES[member.role]}</small></span>
      {isOwner&&member.role!=='owner'&&<span className="button-row"><button className="text-link" disabled={isBusy} onClick={()=>void change({action:'set_role',member:member.id,role:member.role==='editor'?'viewer':'editor'},'Permiso cambiado.')} aria-label={`${member.role==='editor'?'Dejar solo mirar':'Dejar cambiar cosas'}: ${member.name}`}>{member.role==='editor'?'Dejar solo mirar':'Dejar cambiar cosas'}</button><button className="text-link danger-link" disabled={isBusy} aria-label={`Expulsar: ${member.name}`} onClick={()=>void change({action:'remove_member',member:member.id},'Ya no tiene acceso.')}>Expulsar</button></span>}
    </div>)}
    {isOwner&&<>
      {space.invitations.map(invitation=><div className="list-row" key={invitation.id}><span className="row-main"><strong>Invitación sin usar</strong><small>{ROLES[invitation.role]} · caduca el {day(invitation.expires_at)}</small></span><button className="text-link danger-link" disabled={isBusy} aria-label={`Anular la invitación que caduca el ${day(invitation.expires_at)}`} onClick={()=>void change({action:'revoke_invitation',id:invitation.id},'Invitación anulada.')}>Anular</button></div>)}
      <form className="stack-form rule-form" onSubmit={invite}><div className="form-row"><label>Quien entre<select name="role"><option value="editor">{ROLES.editor}</option><option value="viewer">{ROLES.viewer}</option></select></label><label>Días que vale<input name="days" type="number" min={1} max={30} defaultValue={7} required/></label></div><label className="checkbox-line"><input type="checkbox" name="sharesHistory"/>Que vea también lo apuntado antes de entrar</label><button className="secondary" disabled={isBusy}>Crear enlace de invitación</button></form>
      {error&&<p className="form-hint" role="alert">{error}</p>}
      {link&&<label>Enlace, solo se muestra ahora<input readOnly value={link} onFocus={e=>e.currentTarget.select()}/></label>}
      <DeleteSpace isBusy={isBusy} change={change}/>
    </>}
    {!isOwner&&<button className="text-link danger-link" disabled={isBusy} onClick={()=>void change({action:'leave'},'Has salido del espacio.')}>Salir del espacio</button>}
  </details>;
}

function DeleteSpace({isBusy,change}:{isBusy:boolean;change:Write}){
  return <form className="stack-form rule-form" onSubmit={e=>{e.preventDefault();void change({action:'delete',confirm:new FormData(e.currentTarget).get('confirm')},'Espacio borrado.')}}><div className="form-row"><label>Borrar el espacio para todos: escribe BORRAR<input name="confirm" required autoComplete="off"/></label></div><button className="secondary danger-link" disabled={isBusy}>Borrar espacio</button></form>;
}
