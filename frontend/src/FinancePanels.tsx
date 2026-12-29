import {useState,type FormEvent,type ReactNode} from 'react';
import type {PanelApi} from './ExperiencePanels';
import {Panel,ResourceState,useResource} from './AssistantPanels';

const euro=(value:number)=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(value);
const dayMonth=(date:string)=>new Intl.DateTimeFormat('es-ES',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
const dateTime=(value:string)=>new Intl.DateTimeFormat('es-ES',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Madrid'}).format(new Date(value));
const formValues=(form:HTMLFormElement)=>Object.fromEntries(new FormData(form)) as Record<string,string>;

type Planned={id:number;direction:'in'|'out';description:string;amount:number;planned_on:string;is_monthly:boolean};
type Reserve={id:number;name:string;amount:number};
type Plan={until:string;balance:{amount:number;includesHolds:boolean;fetchedAt:string}|null;items:{date:string;description:string;amount:number;source:string}[];income:number;payments:number;variable:number|null;reserves:number;forecast:number|null;available:number|null;budgetLeft:number|null;purchase:{amount:number;remaining:number|null}|null;notes:string[]};
type MoneyPlan={plan:Plan;planned:Planned[];reserves:Reserve[]};

export function MoneyPlanPanel({api}:{api:PanelApi}){
  const state=useResource<MoneyPlan>(api,'money_plan'),{data,isBusy,run}=state;
  const [simulated,setSimulated]=useState<Plan|null>(null),[simulationError,setSimulationError]=useState('');
  async function simulate(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const {purchase,until}=formValues(e.currentTarget);setSimulationError('');
    try{setSimulated((await api('money_plan','GET',undefined,{purchase,until})).plan)}
    catch(problem){setSimulated(null);setSimulationError(problem instanceof Error?problem.message:'No se pudo calcular.')}
  }
  // Al cambiar lo previsto, la simulación anterior ya no vale.
  const change=(resource:string,payload:object,done:string)=>{setSimulated(null);return run(()=>api(resource,'POST',payload),done)};
  return <Panel title="Dinero disponible">
    <ResourceState state={state} loading="Calculando lo que queda disponible…"/>
    {data&&<>
      <PlanBreakdown plan={data.plan}/>
      <form className="stack-form simulator" onSubmit={simulate}>
        <div className="form-row"><label>¿Y si compro algo de… (€)<input name="purchase" type="number" inputMode="decimal" min="0.01" step="0.01" required/></label><label>Hasta el día<input name="until" type="date" required defaultValue={data.plan.until}/></label></div>
        <button className="secondary">Simular la compra</button>
      </form>
      {simulationError&&<p className="error" role="alert">{simulationError}</p>}
      {simulated&&<PurchaseResult plan={simulated}/>}
      <details className="inner-detail"><summary>Cobros y pagos previstos ({data.planned.length})</summary>
        {data.planned.map(row=><EditableRow key={row.id} title={row.description} detail={`${row.direction==='in'?'Cobro':'Pago'} · ${row.is_monthly?'cada mes desde el':'el'} ${dayMonth(row.planned_on)}`} amount={row.direction==='in'?row.amount:-row.amount} isBusy={isBusy} remove={()=>change('planned_movements',{action:'delete',id:row.id},'Quitado.')}>{close=><PlannedForm saved={row} isBusy={isBusy} save={async values=>{if(await change('planned_movements',{...values,id:row.id},'Guardado.'))close()}}/>}</EditableRow>)}
        <PlannedForm isBusy={isBusy} save={async (values,form)=>{if(await change('planned_movements',values,'Previsto apuntado.'))form.reset()}}/>
      </details>
      <details className="inner-detail"><summary>Dinero reservado ({euro(data.plan.reserves)})</summary>
        <p className="form-hint">Sigue en tu cuenta, pero no lo cuento como disponible. No muevo dinero.</p>
        {data.reserves.map(row=><EditableRow key={row.id} title={row.name} amount={row.amount} isBusy={isBusy} remove={()=>change('reserves',{action:'delete',id:row.id},'Reserva quitada.')}>{close=><ReserveForm saved={row} isBusy={isBusy} save={async values=>{if(await change('reserves',{...values,id:row.id},'Guardado.'))close()}}/>}</EditableRow>)}
        <ReserveForm isBusy={isBusy} save={async (values,form)=>{if(await change('reserves',values,'Reserva apuntada.'))form.reset()}}/>
      </details>
    </>}
  </Panel>;
}

function PlanBreakdown({plan}:{plan:Plan}){
  const rows:[string,number|null][]=plan.balance?[['Saldo del banco',plan.balance.amount],['Cobros previstos',plan.income],['Pagos previstos',-plan.payments],['Día a día (estimado)',plan.variable===null?null:-plan.variable],['Previsto en la cuenta',plan.forecast],['Reservado',-plan.reserves]]:[];
  return <>
    {plan.available!==null?<p className="plan-total"><strong className={plan.available<0?'negative':''}>{euro(plan.available)}</strong><span>disponibles hasta el {dayMonth(plan.until)}</span></p>
      :plan.budgetLeft!==null?<p className="plan-total"><strong>{euro(plan.budgetLeft)}</strong><span>quedan de tu presupuesto de este mes</span></p>
      :<p className="empty">Sin saldo del banco ni presupuestos no puedo calcularlo.</p>}
    {rows.length>0&&<dl className="fact-list">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value===null?'Sin datos':euro(value||0)}</dd></div>)}</dl>}
    {plan.items.length>0&&<details className="inner-detail"><summary>Qué entra en la previsión</summary><dl className="fact-list">{plan.items.map((item,index)=><div key={index}><dt>{dayMonth(item.date)} · {item.description}{item.source==='subscription'&&' (suscripción)'}</dt><dd>{euro(item.amount)}</dd></div>)}</dl></details>}
    <ul className="plan-notes">{plan.balance&&<li>Saldo consultado el {dateTime(plan.balance.fetchedAt)}{plan.balance.includesHolds&&', con las retenciones descontadas'}.</li>}{plan.notes.map(note=><li key={note}>{note}</li>)}</ul>
  </>;
}

function PurchaseResult({plan}:{plan:Plan}){
  const remaining=plan.purchase?.remaining;
  if(remaining==null)return <p className="notice" role="status">Me faltan datos para saber si te llega.</p>;
  const from=plan.available===null?'de tu presupuesto':`hasta el ${dayMonth(plan.until)}`;
  return <p className={remaining<0?'alert':'notice'} role="status">{remaining<0?`Te faltarían ${euro(-remaining)} ${from}.`:`Te quedarían ${euro(remaining)} ${from}.`} Es una simulación: no he apuntado nada.</p>;
}

/** Una fila que se edita en su sitio y se borra con confirmación. */
function EditableRow({title,detail,amount,isBusy,remove,children}:{title:string;detail?:string;amount?:number;isBusy:boolean;remove:()=>Promise<boolean>;children:(close:()=>void)=>ReactNode}){
  const [isEditing,setIsEditing]=useState(false);
  return <div className="editable-row"><div className="list-row"><span className="row-main"><strong>{title}</strong>{detail&&<small>{detail}</small>}</span>{amount!==undefined&&<strong>{euro(amount)}</strong>}
    <button className="text-link" aria-expanded={isEditing} aria-label={`Editar ${title}`} onClick={()=>setIsEditing(!isEditing)}>{isEditing?'Cerrar':'Editar'}</button>
    <button className="text-link danger-link" disabled={isBusy} aria-label={`Quitar ${title}`} onClick={()=>{if(window.confirm(`¿Quitar «${title}»?`))void remove()}}>Quitar</button></div>
    {isEditing&&children(()=>setIsEditing(false))}</div>;
}

type Save=(values:Record<string,unknown>,form:HTMLFormElement)=>Promise<void>;
function PlannedForm({saved,isBusy,save}:{saved?:Planned;isBusy:boolean;save:Save}){
  return <form className="stack-form" onSubmit={e=>{e.preventDefault();const {is_monthly,...values}=formValues(e.currentTarget);void save({...values,is_monthly:is_monthly==='on'},e.currentTarget)}}>
    <div className="form-row"><label>Tipo<select name="direction" defaultValue={saved?.direction??'out'}><option value="out">Pago</option><option value="in">Cobro</option></select></label><label>Concepto<input name="description" maxLength={200} required defaultValue={saved?.description}/></label></div>
    <div className="form-row"><label>Importe (€)<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required defaultValue={saved?.amount}/></label><label>Fecha<input name="planned_on" type="date" required defaultValue={saved?.planned_on}/></label></div>
    <label className="checkbox-line"><input type="checkbox" name="is_monthly" defaultChecked={saved?.is_monthly}/>Se repite cada mes</label>
    <button className="secondary" disabled={isBusy}>{saved?'Guardar cambios':'Añadir previsto'}</button>
  </form>;
}
function ReserveForm({saved,isBusy,save}:{saved?:Reserve;isBusy:boolean;save:Save}){
  return <form className="stack-form" onSubmit={e=>{e.preventDefault();void save(formValues(e.currentTarget),e.currentTarget)}}>
    <div className="form-row"><label>Para qué<input name="name" maxLength={100} required defaultValue={saved?.name}/></label><label>Cuánto (€)<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required defaultValue={saved?.amount}/></label></div>
    <button className="secondary" disabled={isBusy}>{saved?'Guardar cambios':'Reservar'}</button>
  </form>;
}

const PERIOD_LABELS:Record<string,string>={weekly:'cada semana',monthly:'cada mes',quarterly:'cada tres meses',yearly:'cada año'};
type Subscription={id:number;merchant_key:string;name:string;amount:number;period:string;next_renewal_on:string;notice_days:number|null};
type ActiveSubscription=Subscription&{monthlyCost:number;nextOn:string;lastCharge:{date:string;amount:number}|null};
type Candidate={merchantKey:string;name:string;amount:number;period:string;nextRenewalOn:string;charges:number;hasVariableAmount:boolean};
type Subscriptions={active:ActiveSubscription[];cancelled:Subscription[];candidates:Candidate[];monthlyTotal:number};

export function SubscriptionsPanel({api}:{api:PanelApi}){
  const state=useResource<Subscriptions>(api,'subscriptions'),{data,isBusy,run}=state;
  const write=(payload:object,done:string)=>run(()=>api('subscriptions','POST',payload),done);
  const fromCandidate=(row:Candidate)=>({merchant_key:row.merchantKey,name:row.name,amount:row.amount,period:row.period,next_renewal_on:row.nextRenewalOn});
  return <Panel title="Suscripciones">
    <ResourceState state={state} loading="Buscando pagos que se repiten…"/>
    {data&&<>
      {data.active.length>0&&<p className="plan-total"><strong>{euro(data.monthlyTotal)}</strong><span>al mes en total</span></p>}
      {!data.active.length&&!data.candidates.length&&<p className="empty">No veo pagos que se repitan. Puedes añadir una a mano.</p>}
      {data.active.map(row=><EditableRow key={row.id} title={row.name} detail={`${PERIOD_LABELS[row.period]} · próxima el ${dayMonth(row.nextOn)}${row.period==='monthly'?'':` · ${euro(row.monthlyCost)} al mes`}${row.notice_days===null?' · sin aviso':` · aviso ${row.notice_days} días antes`}`} amount={row.amount} isBusy={isBusy} remove={()=>write({action:'delete',id:row.id},'Quitada. Si se sigue cobrando, te la volveré a proponer.')}>{close=><>
        <SubscriptionForm saved={{...row,next_renewal_on:row.nextOn}} isBusy={isBusy} save={async values=>{if(await write({...values,action:'edit',id:row.id},'Guardado.'))close()}}/>
        <button className="secondary" disabled={isBusy} onClick={()=>void write({action:'cancel',id:row.id},'Ya no cuenta en tus previsiones. Recuerda darte de baja en el servicio.')}>La he cancelado</button></>}</EditableRow>)}
      {data.candidates.length>0&&<><h3>¿Son suscripciones?</h3>{data.candidates.map(row=><div className="list-row wrap-row" key={row.merchantKey}><span className="row-main"><strong>{row.name}</strong><small>{euro(row.amount)} {PERIOD_LABELS[row.period]} · {row.charges} cargos vistos{row.hasVariableAmount&&' · el importe cambia'}</small></span><button className="secondary" disabled={isBusy} aria-label={`Sí, ${row.name} es una suscripción`} onClick={()=>void write({...fromCandidate(row),action:'confirm',notice_days:3},'Confirmada. Te avisaré 3 días antes; puedes cambiarlo en Editar.')}>Sí</button><button className="secondary" disabled={isBusy} aria-label={`No, ${row.name} no es una suscripción`} onClick={()=>void write({...fromCandidate(row),action:'reject'},'Anotado: no te la vuelvo a proponer.')}>No</button></div>)}</>}
      {data.cancelled.length>0&&<details className="inner-detail"><summary>Canceladas ({data.cancelled.length})</summary>{data.cancelled.map(row=><div className="list-row" key={row.id}><span className="row-main"><strong>{row.name}</strong></span><button className="text-link" disabled={isBusy} aria-label={`Reactivar ${row.name}`} onClick={()=>void write({action:'reactivate',id:row.id},'Vuelve a contar en tus previsiones.')}>Reactivar</button></div>)}</details>}
      <details className="inner-detail"><summary>Añadir a mano</summary><SubscriptionForm isBusy={isBusy} save={async (values,form)=>{if(await write({...values,action:'confirm'},'Suscripción añadida.'))form.reset()}}/></details>
    </>}
  </Panel>;
}
function SubscriptionForm({saved,isBusy,save}:{saved?:Subscription;isBusy:boolean;save:Save}){
  return <form className="stack-form" onSubmit={e=>{e.preventDefault();void save(formValues(e.currentTarget),e.currentTarget)}}>
    <div className="form-row"><label>Nombre<input name="name" maxLength={200} required defaultValue={saved?.name}/></label><label>Importe (€)<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required defaultValue={saved?.amount}/></label></div>
    <div className="form-row"><label>Se paga<select name="period" defaultValue={saved?.period??'monthly'}>{Object.entries(PERIOD_LABELS).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label>Próxima renovación<input name="next_renewal_on" type="date" required defaultValue={saved?.next_renewal_on}/></label></div>
    <label>Avisar con días de antelación (vacío: sin aviso)<input name="notice_days" type="number" min={0} max={60} defaultValue={saved?saved.notice_days??'':3}/></label>
    <button className="secondary" disabled={isBusy}>{saved?'Guardar cambios':'Añadir suscripción'}</button>
  </form>;
}

type Goal={id:number;kind:'savings'|'weight'|'habit';name:string;target:number;start_value:number|null;due_on:string|null;status:'active'|'done';current:number|null;progress:number|null;isReached:boolean;summary:string};
const TARGET_LABELS={savings:'Meta (€)',weight:'Peso que quieres (kg)',habit:'Veces por semana'};

export function GoalsSection({api,habits,goToBudgets}:{api:PanelApi;habits:{id:number;name:string}[];goToBudgets:()=>void}){
  const state=useResource<Goal[]>(api,'goals'),{data,isBusy,run}=state;
  const write=(payload:object,done:string)=>run(()=>api('goals','POST',payload),done);
  const active=(data??[]).filter(goal=>goal.status==='active'),finished=(data??[]).filter(goal=>goal.status==='done');
  return <>
    <ResourceState state={state} loading="Cargando tus objetivos…"/>
    {data&&<Panel title="En marcha">
      {!active.length&&<p className="empty">Aún no tienes ningún objetivo.</p>}
      {active.map(goal=><div key={goal.id}><EditableRow title={goal.name} detail={`${goal.summary}${goal.due_on?` · hasta el ${dayMonth(goal.due_on)}`:''}`} isBusy={isBusy} remove={()=>write({action:'delete',id:goal.id},'Objetivo quitado.')}>{close=><GoalEditor goal={goal} isBusy={isBusy} write={async (payload,done)=>{if(await write({...payload,id:goal.id},done))close()}}/>}</EditableRow><GoalProgress goal={goal} isBusy={isBusy} finish={()=>void write({action:'finish',id:goal.id},'¡Objetivo cumplido!')}/></div>)}
      <p className="form-hint">Los límites de gasto se ponen en los presupuestos. <button className="text-link" onClick={goToBudgets}>Ir a Finanzas →</button></p>
    </Panel>}
    {data&&<Panel title="Nuevo objetivo"><NewGoalForm habits={habits} isBusy={isBusy} create={values=>write({...values,action:'create'},'Objetivo creado.')}/></Panel>}
    {finished.length>0&&<Panel title="Cumplidos">{finished.map(goal=><div className="list-row" key={goal.id}><span className="row-main"><strong>{goal.name}</strong><small>{goal.summary}</small></span><button className="text-link" disabled={isBusy} aria-label={`Reabrir ${goal.name}`} onClick={()=>void write({action:'reopen',id:goal.id},'Vuelve a estar en marcha.')}>Reabrir</button></div>)}</Panel>}
  </>;
}
function GoalProgress({goal,isBusy,finish}:{goal:Goal;isBusy:boolean;finish:()=>void}){
  const percent=Math.round((goal.progress??0)*100);
  return <div className="goal-progress"><progress max={100} value={percent} aria-label={`Progreso de ${goal.name}`}/><span>{percent} %</span>{goal.isReached&&goal.kind!=='habit'&&<button className="habit-answer done" disabled={isBusy} onClick={finish}>Dar por cumplido</button>}</div>;
}
function GoalEditor({goal,isBusy,write}:{goal:Goal;isBusy:boolean;write:(payload:object,done:string)=>Promise<void>}){
  return <>
    {goal.kind==='savings'&&<form className="stack-form" onSubmit={e=>{e.preventDefault();void write({action:'saved',saved:formValues(e.currentTarget).saved},'Ahorro actualizado.')}}><label>Llevo ahorrado (€)<input name="saved" type="number" inputMode="decimal" min="0" step="0.01" required defaultValue={goal.current??0}/></label><button className="secondary" disabled={isBusy}>Actualizar lo ahorrado</button></form>}
    <form className="stack-form" onSubmit={e=>{e.preventDefault();const {target,due_on}=formValues(e.currentTarget);void write({action:'edit',target:Number(target),due_on:due_on||null},'Guardado.')}}>
      <div className="form-row"><label>{TARGET_LABELS[goal.kind]}<TargetInput kind={goal.kind} value={goal.target}/></label><label>Fecha límite (opcional)<input name="due_on" type="date" defaultValue={goal.due_on??''}/></label></div>
      <button className="secondary" disabled={isBusy}>Guardar cambios</button>
    </form>
  </>;
}
const TargetInput=({kind,value}:{kind:Goal['kind'];value?:number})=>kind==='habit'
  ?<input name="target" type="number" min={1} max={7} required defaultValue={value}/>
  :<input name="target" type="number" inputMode="decimal" min="0.01" step={kind==='weight'?0.1:0.01} required defaultValue={value}/>;
function NewGoalForm({habits,isBusy,create}:{habits:{id:number;name:string}[];isBusy:boolean;create:(values:object)=>Promise<boolean>}){
  const [kind,setKind]=useState<Goal['kind']>('savings');
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget,{target,habit_id,...values}=formValues(form);
    if(await create({...values,kind,target:Number(target),...(habit_id?{habit_id:Number(habit_id)}:{})}))form.reset();
  }
  return <form className="stack-form" onSubmit={submit}>
    <label>De qué<select value={kind} onChange={e=>setKind(e.target.value as Goal['kind'])}><option value="savings">Ahorro</option><option value="weight">Peso</option><option value="habit">Un hábito, veces por semana</option></select></label>
    {kind==='savings'&&<div className="form-row"><label>Para qué<input name="name" maxLength={100} required/></label><label>Ya tengo (€, opcional)<input name="saved" type="number" inputMode="decimal" min="0" step="0.01"/></label></div>}
    {kind==='habit'&&<label>Hábito<select name="habit_id" required>{habits.map(habit=><option key={habit.id} value={habit.id}>{habit.name}</option>)}</select></label>}
    <div className="form-row"><label>{TARGET_LABELS[kind]}<TargetInput key={kind} kind={kind}/></label><label>Fecha límite (opcional)<input name="due_on" type="date"/></label></div>
    <button className="primary" disabled={isBusy||(kind==='habit'&&!habits.length)}>Crear objetivo</button>
  </form>;
}

type DuplicateExpense={id:number;booking_date:string;amount:number;description:string};
type DuplicatePair={manual:DuplicateExpense;bank:DuplicateExpense;isSameDay:boolean};
type DuplicateReview={pairs:DuplicatePair[];linked:DuplicatePair[];days:number};

/** Un gasto apuntado a mano y el mismo cargo del banco cuentan dos veces: aquí se enlazan para que cuente uno solo. */
export function DuplicateExpensesPanel({api,onChanged}:{api:PanelApi;onChanged:()=>void}){
  const state=useResource<DuplicateReview>(api,'expense_duplicates'),{data,isBusy,run}=state;
  async function decide(pair:DuplicatePair,decision:'link'|'unlink'|'dismiss',done:string){
    // Enlazar o deshacer cambia lo que suman Inicio y Finanzas: se vuelven a pedir los datos del panel.
    if(await run(()=>api('expense_duplicate','POST',{manual_id:pair.manual.id,bank_id:pair.bank.id,decision}),done)&&decision!=='dismiss')onChanged();
  }
  if(data&&!data.pairs.length&&!data.linked.length&&!state.error&&!state.message)return null;
  return <Panel title="Gastos que quizá cuentan dos veces">
    <ResourceState state={state} loading="Buscando gastos repetidos…"/>
    {data&&<>
      {data.pairs.length>0&&<p className="form-hint">Apuntaste estos gastos a mano y el banco trae un cargo igual. Si es el mismo, cuéntalo una sola vez; el apuntado no se borra y puedes deshacerlo.</p>}
      {data.pairs.map(pair=><div className="list-row wrap-row" key={`${pair.manual.id}-${pair.bank.id}`}>
        <span className="row-main"><strong>{euro(pair.manual.amount)}</strong>
          <small>Lo apuntaste: {pair.manual.description} · {dayMonth(pair.manual.booking_date)}</small>
          <small>Banco: {pair.bank.description} · {dayMonth(pair.bank.booking_date)}</small></span>
        <span className="button-row">
          <button className="secondary" disabled={isBusy} aria-label={`Es el mismo gasto: ${pair.manual.description}`} onClick={()=>void decide(pair,'link','Enlazados: ahora cuenta una sola vez.')}>Es el mismo gasto</button>
          <button className="secondary" disabled={isBusy} aria-label={`No es el mismo gasto: ${pair.manual.description}`} onClick={()=>void decide(pair,'dismiss','Anotado: no te lo vuelvo a proponer.')}>No es el mismo</button>
        </span>
      </div>)}
      {data.linked.length>0&&<details className="inner-detail"><summary>Ya enlazados ({data.linked.length})</summary>
        {data.linked.map(pair=><div className="list-row wrap-row" key={`${pair.manual.id}-${pair.bank.id}`}>
          <span className="row-main"><strong>{euro(pair.manual.amount)} · {pair.manual.description}</strong><small>Cuenta con el cargo del banco del {dayMonth(pair.bank.booking_date)}</small></span>
          <button className="text-link" disabled={isBusy} aria-label={`Deshacer el enlace: ${pair.manual.description}`} onClick={()=>void decide(pair,'unlink','Enlace deshecho: vuelven a contar los dos.')}>Deshacer</button>
        </div>)}
      </details>}
    </>}
  </Panel>;
}
