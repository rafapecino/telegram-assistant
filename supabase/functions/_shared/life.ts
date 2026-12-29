import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.117.3';
import { UserFacingError } from './errors.ts';
import { isCalendarDate } from './expense-queries.ts';
import { addDaysToDate, describeDate, madridClock } from './madrid-time.ts';
import { searchEmails, type EmailSummary } from './gmail.ts';

const euro = (n:number)=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(n);
export function textValue(value:unknown,max=200):string {
  if(typeof value!=='string'||!value.trim()||value.trim().length>max)throw new UserFacingError(`Escribe un texto de 1 a ${max} caracteres.`);
  return value.trim();
}
export function amountValue(value:unknown):number {
  const n=typeof value==='number'?value:Number(String(value??'').replace(',','.'));
  if(!Number.isFinite(n)||n<=0||n>100000||Math.abs(n*100-Math.round(n*100))>0.00001)throw new UserFacingError('Indica un importe positivo con un máximo de dos decimales.');
  return n;
}
function idValue(value:unknown):number {const n=Number(value);if(!Number.isSafeInteger(n)||n<=0)throw new UserFacingError('Identificador no válido.');return n;}
export function weekStart(today:string):string {return addDaysToDate(today,-((new Date(today+'T12:00:00Z').getUTCDay()+6)%7));}
const isBlank=(value:unknown)=>value===undefined||value===null||value==='';
/** El plazo es el último día para hacerla; antes del día en que empieza a contar no tendría sentido. */
function taskDueOn(value:unknown,scheduledOn:string):string|null {
  if(isBlank(value))return null;
  if(!isCalendarDate(value))throw new UserFacingError('El plazo de la tarea no es una fecha válida.');
  if(value<scheduledOn)throw new UserFacingError('El plazo no puede ser anterior al día de la tarea.');
  return value;
}
export const MIN_TASK_MINUTES=5,MAX_TASK_MINUTES=480;
function taskDuration(value:unknown):number|null {
  if(isBlank(value))return null;
  const minutes=Number(value);
  if(!Number.isInteger(minutes)||minutes<MIN_TASK_MINUTES||minutes>MAX_TASK_MINUTES)throw new UserFacingError(`La duración de la tarea va de ${MIN_TASK_MINUTES} a ${MAX_TASK_MINUTES} minutos.`);
  return minutes;
}
function taskSavedMessage(values:Record<string,unknown>):string {
  const extras=[values.due_on?`plazo el ${describeDate(String(values.due_on))}`:'',values.duration_minutes?`${values.duration_minutes} min`:''].filter(Boolean);
  return `Tarea guardada, sin hora${extras.length?` (${extras.join(', ')})`:''}. La verás en Inicio hasta completarla.`;
}
export function parseLifeInput(resource:string,input:Record<string,unknown>,today:string):Record<string,unknown>{
  if(resource==='tasks'){
    const scheduled_on=input.scheduled_on??today;
    if(!isCalendarDate(scheduled_on))throw new UserFacingError('Fecha de tarea no válida.');
    return {text:textValue(input.text,300),scheduled_on,due_on:taskDueOn(input.due_on,scheduled_on),duration_minutes:taskDuration(input.duration_minutes)};
  }
  if(resource==='debts'){
    if(input.direction!=='receivable'&&input.direction!=='payable')throw new UserFacingError('Elige si te deben o debes.');
    const incurred_on=input.incurred_on??today;
    if(!isCalendarDate(incurred_on)||incurred_on>today)throw new UserFacingError('La fecha de la deuda no puede ser futura.');
    return {person:textValue(input.person,100),bank_name:input.bank_name?textValue(input.bank_name,150):null,description:textValue(input.description||'Gasto compartido',200),amount:amountValue(input.amount),direction:input.direction,incurred_on};
  }
  if(resource==='consumption_goals'){
    if(input.item!=='tobacco'&&input.item!=='energy')throw new UserFacingError('Objetivo no válido.');
    const weekly_limit=Number(input.weekly_limit);
    if(!Number.isInteger(weekly_limit)||weekly_limit<0||weekly_limit>1000)throw new UserFacingError('El límite debe ser un entero entre 0 y 1000.');
    return {item:input.item,weekly_limit};
  }
  throw new UserFacingError('Operación no válida.');
}
export async function lifeWrite(db:SupabaseClient,resource:string,input:Record<string,unknown>,today:string,operationId?:string){
  let result;
  if(resource==='task_status'){
    if(typeof input.done!=='boolean')throw new UserFacingError('Estado no válido.');
    result=await db.from('tasks').update({completed_at:input.done?new Date().toISOString():null}).eq('id',idValue(input.id)).select('id').single();
  }else if(resource==='debt_status'){
    // Cash settlement is explicit. It does not guess a bank transaction or alter the bank history.
    if(input.status!=='settled'&&input.status!=='open')throw new UserFacingError('Estado no válido.');
    result=await db.from('debts').update({status:input.status,settled_at:input.status==='settled'?new Date().toISOString():null,income_id:null,expense_id:null}).eq('id',idValue(input.id)).select('id').single();
  }else if(resource==='reconcile_debts')return reconcileDebts(db);
  else {
    const payload=parseLifeInput(resource,input,today);
    result=resource==='consumption_goals'?await db.from(resource).upsert(payload,{onConflict:'item'}):await db.from(resource).insert(operationId?{...payload,operation_id:operationId}:payload);
  }
  if(result.error)throw result.error;
  if(resource==='debts')await reconcileDebts(db).catch(error=>console.error('Deuda guardada; conciliación pendiente',error));
  return {ok:true};
}
export async function reconcileDebts(db:SupabaseClient){const {data,error}=await db.rpc('reconcile_personal_debts');if(error)throw error;return {ok:true,matched:data??0};}
async function rows(db:SupabaseClient,table:string){let query=db.from(table).select('*');if(table==='debts')query=query.order('status',{ascending:true});const {data,error}=await query.order('id',{ascending:false}).limit(500);if(error)throw error;return data??[];}
export async function loadLife(db:SupabaseClient,today:string){
 const [tasks,debts,goals,expenses]=await Promise.all([
   db.from('tasks').select('*').order('completed_at',{ascending:false,nullsFirst:true}).order('scheduled_on',{ascending:true}).limit(500).then(r=>{if(r.error)throw r.error;return r.data??[];}),rows(db,'debts'),db.from('consumption_goals').select('*').then(r=>{if(r.error)throw r.error;return r.data??[];}),
   db.from('expenses').select('id,booking_date,description,amount').gte('booking_date',today.slice(0,8)+'01').lte('booking_date',today).limit(1000).then(r=>{if(r.error)throw r.error;return r.data??[];})
 ]);
 return {tasks,debts,goals:consumptionProgress(goals,expenses,today)};
}
// Existing estimates of cans by price are not reliable enough for quantity targets.
export function consumptionUnits(row:{description:string;amount:number|string},item:string):number{
 const s=row.description??'';
 if(item==='tobacco')return /tabac|estanc|expendedur/i.test(s)?1:0;
 const m=s.match(/^ENERG[ÉE]TICA\s*x(\d+)/i);return m?Number(m[1]):0;
}
export function consumptionProgress(goals:any[],expenses:any[],today:string){
 const start=weekStart(today);
 return goals.map(g=>{
  const relevant=expenses.filter(e=>consumptionUnits(e,g.item)>0),week=relevant.filter(e=>e.booking_date>=start);
  const used=week.reduce((s,e)=>s+consumptionUnits(e,g.item),0),units=relevant.reduce((s,e)=>s+consumptionUnits(e,g.item),0),spent=relevant.reduce((s,e)=>s+Number(e.amount),0);
  // Savings against an explicit weekly ceiling, not a fabricated historic spending baseline.
  let allowance=0;for(let d=today.slice(0,8)+'01';d<=today;d=addDaysToDate(d,1))allowance+=Number(g.weekly_limit)/7;
  const estimated_saving=units>0?Math.max(0,(allowance-units)*(spent/units)):0;
  return {...g,used,week_start:start,spent_month:spent,estimated_saving:Math.round(estimated_saving*100)/100};
 });
}
export interface DeliveryNotice {key:string;subject:string;from:string;status:'today'|'transit';reference:string|null;}
export function deliveryNotices(emails:EmailSummary[],today:string):DeliveryNotice[]{
 const normalized=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
 const ref=(s:string)=>{const m=s.match(/(?:pedido|order|env[ií]o|tracking|seguimiento)\s*(?:n[ºo.]|numero|number|#|:)?\s*([a-z0-9][a-z0-9-]{5,})/i)?.[1];return m&&/\d/.test(m)?m.toLowerCase():null;};
 const ordered=[...emails].sort((a,b)=>(b.date?.getTime()??0)-(a.date?.getTime()??0));
 const closed=new Set<string>(),seen=new Set<string>(),result:DeliveryNotice[]=[];
 for(const e of ordered){
  const s=normalized(e.subject),reference=ref(e.subject),key=reference?`${normalized(e.from)}:${reference}`:`${e.from}:${e.subject}:${e.date?.toISOString()}`;
  if(/entregado|delivered|cancelad/.test(s)&&! /no entregado|not delivered|no se ha entregado/.test(s)){if(reference)closed.add(key);continue;}
  if(!/pedido|paquete|envio|order|parcel|delivery/.test(s)||!/llega hoy|entrega hoy|en reparto|out for delivery|en camino|shipped|enviado/.test(s))continue;
  if(closed.has(key)||seen.has(key)||!e.date)continue;
  const date=madridClock(e.date).localDate;
  if(date>today)continue;
  const status=/hoy|en reparto|out for delivery/.test(s)?'today':'transit';
  if(status==='today'&&date!==today)continue;
  seen.add(key);result.push({key,from:e.from,subject:e.subject,status,reference});
 }
 return result.slice(0,8);
}
export async function loadDeliveries(db:SupabaseClient,today:string){
 const {emails}=await searchEmails(db,'newer_than:14d {subject:pedido subject:paquete subject:envío subject:order subject:parcel subject:delivery}',50);
 return {notices:deliveryNotices(emails,today),note:'Detección por asunto y fecha. La entrega solo se concilia si coincide remitente y referencia; no se lee el cuerpo del correo.'};
}
export const LIFE_INTENT_FORMAT='Tareas sin hora: {"intent":"life","resource":"tasks","text":"llamar al banco","scheduled_on":"YYYY-MM-DD","due_on":"YYYY-MM-DD" (último día, solo si dice «antes del…» o «para el…»),"duration_minutes":30 (solo si dice cuánto tarda)}. Deudas: {"intent":"life","resource":"debts","person":"Marta","direction":"receivable" (me debe) o "payable" (debo),"amount":12,"description":"cena"}. Objetivos: {"intent":"life","resource":"consumption_goals","item":"tobacco" o "energy","weekly_limit":2}. Tabaco se mide en compras, no paquetes. Consultar tareas, deudas u objetivos: {"intent":"life","resource":"list"}.';
export async function replyToLife(db:SupabaseClient,input:Record<string,unknown>,now:Date){
 const today=madridClock(now).localDate,resource=String(input.resource);
 if(resource==='list'){
  const data=await loadLife(db,today);const lines=[...data.tasks.filter(t=>!t.completed_at).slice(0,10).map(t=>`• Tarea #${t.id}: ${t.text}`),...data.debts.filter(d=>d.status==='open').slice(0,10).map(d=>`• ${d.person}: ${d.direction==='receivable'?'te debe':'debes'} ${euro(Number(d.amount))}`)];
  return lines.length?['📌 Pendientes',...lines].join('\n'):'📌 No tienes tareas sin hora ni deudas pendientes.';
 }
 if(!['tasks','debts','consumption_goals'].includes(resource))throw new UserFacingError('Pídeme crear una tarea, una deuda o un objetivo.');
 await lifeWrite(db,resource,input,today);return resource==='tasks'?taskSavedMessage(parseLifeInput('tasks',input,today)):resource==='debts'?'Deuda guardada. Solo se salda automáticamente si coinciden nombre bancario, importe y una única deuda pendiente.':'Objetivo semanal guardado. Puedes ver el progreso en Inicio.';
}
