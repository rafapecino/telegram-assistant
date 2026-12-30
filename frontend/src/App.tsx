import { LifePanels, DeliveriesPanel } from './LifePanels';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createClient, type Session } from '@supabase/supabase-js';
import { SecondStepScreen, SecurityCard } from './SecurityPanels';
import { isSecondStepPending } from './second-step';
import { LayoutDashboard, Wallet, Bell, ShoppingBasket, Cake, Flame, CalendarDays, LogOut, Plus, Trash2, RefreshCw, ArrowUpRight, ArrowDownRight, Menu, PanelLeftClose, PanelLeftOpen, X, Check, AlertCircle, Send, Scale, Mic, Square, Brain, CloudSun, AlertTriangle, Settings, Download, ChevronLeft, ChevronRight, Newspaper, Search, TrendingUp, Tag, FileText, Pencil, Bus, Sunrise, CalendarRange, Clock, ListTodo, Sparkles, Target, Camera, Car, Users, BookOpen } from 'lucide-react';
import { trapFocus } from './focus-trap';
import { sectionFromSearch, sectionSearch, initialSection, isRestoredPage, readLastSeen, markLastSeen, hasBeenAway, type Section } from './navigation';
import { readSidebarHidden, writeSidebarHidden, scrollToReveal } from './sidebar';
import { madridNow, nextHourInMadrid, periodStart } from './form-time';
import {DataFreshness,FinanceInsights,NotesPanel,ProposalConfirm,ProposalEditor,UndoTray,useUndoQueue} from './ExperiencePanels';
import {DayPlanPanel} from './DayPlanPanel';
import {SectionErrorBoundary} from './SectionErrorBoundary';
import {SpacesSection,invitationInUrl} from './SpacesSection';
import {DocumentsSection} from './DocumentsSection';
import {OrdersPanel} from './OrdersPanel';
import {EmailImportPanel} from './EmailImportPanel';
import {PatternsPanel} from './PatternsPanel';
import {RulesPanel} from './RulesPanel';
import {QuickFavoritesPanel} from './QuickFavoritesPanel';
import {AttentionCard,AutomationsSection,type HomeData,type Resolution} from './AssistantPanels';
import {DuplicateExpensesPanel,GoalsSection,MoneyPlanPanel,SubscriptionsPanel} from './FinancePanels';
import {DocumentCapture} from './DocumentCapture';
import {dayFocus,isDraftCandidate,splitChatHistory,type Draft} from './experience';
import {contextualGreeting} from './greetings';
import { selectHomeWeather } from './home-weather';
import chatbotLogo from './assets/chatbot-logo.png';
import CloudSky from './CloudSky';
import {SKY_PRESETS, skyPhase} from './sky';
import {energyDrinkCans,isTobaccoShop} from './spending';
import {weekRangeTitle} from './agenda-title';
import {BootSplash,GreetingPlaceholder,Loading,TypedTitle} from './Loading';
import {Emoji} from './Emoji';
import {ChatAvatar,FestiveCorner,FestiveSky} from './FestiveDecor';
import {readOutgoing,withoutSaved,writeOutgoing,type OutgoingMessage} from './chat-outgoing';
import {festiveTheme,type FestiveTheme} from './festive';
import {HabitRing} from './HabitRing';

type Row = Record<string, any>;

// La clave publicable de Supabase está pensada para ir en el navegador; los permisos los decide panel-api.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL ?? 'https://znzyzstvfqsrilhzyqub.supabase.co';
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_8ryCdPQQEVxc2rZVWN0rDQ_5yPUskbh';
const apiUrl = import.meta.env.VITE_PANEL_API_URL ?? `${supabaseUrl}/functions/v1/panel-api`;
const supabase = createClient(supabaseUrl, supabaseKey, {auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});

const chartColors = ['#1779db','#f08143','#32ad91','#8a66d7','#e6b33e','#ea7091','#5277a6','#69b27b'];
const navigation: {id:Section; label:string; icon:typeof LayoutDashboard; emoji:string}[] = [
  {id:'overview',label:'Inicio',icon:LayoutDashboard,emoji:'🏠'},{id:'finances',label:'Finanzas',icon:Wallet,emoji:'💳'},{id:'reminders',label:'Recordatorios',icon:Bell,emoji:'🔔'},
  {id:'shopping_items',label:'Lista de la compra',icon:ShoppingBasket,emoji:'🛒'},{id:'deliveries',label:'Pedidos',icon:ShoppingBasket,emoji:'📦'},
  {id:'birthdays',label:'Cumpleaños',icon:Cake,emoji:'🎂'},{id:'habits',label:'Hábitos',icon:Flame,emoji:'🔥'},{id:'weight',label:'Peso',icon:Scale,emoji:'⚖️'},{id:'goals',label:'Objetivos',icon:Target,emoji:'🎯'},{id:'calendar',label:'Agenda',icon:CalendarDays,emoji:'📅'},{id:'weather',label:'Tiempo',icon:CloudSun,emoji:'🌤️'},{id:'news',label:'Noticias',icon:Newspaper,emoji:'📰'},{id:'markets',label:'Mercados',icon:TrendingUp,emoji:'📈'},{id:'prices',label:'Precios',icon:Tag,emoji:'🏷️'},{id:'transit',label:'Transporte',icon:Bus,emoji:'🚌'},{id:'word',label:'Palabra del día',icon:BookOpen,emoji:'💡'},
  {id:'documents',label:'Documentos y coche',icon:Car,emoji:'🚗'},{id:'spaces',label:'Compartido',icon:Users,emoji:'👥'},{id:'notes',label:'Notas',icon:FileText,emoji:'📝'},{id:'memory',label:'Memoria',icon:Brain,emoji:'🧠'},{id:'automations',label:'Automatizaciones',icon:Sparkles,emoji:'✨'},{id:'settings',label:'Ajustes',icon:Settings,emoji:'⚙️'}
];
/** Lo de cada día, siempre a la vista; el resto va en grupos plegados para que el menú quepa sin desplazarse. */
const MAIN_SECTIONS:Section[]=['overview','calendar','finances'];
// Alto del difuminado inferior del menú en el móvil: lo que cae dentro no se lee bien.
const NAV_FADE=36;
const NAV_GROUPS:{label:string;sections:Section[]}[]=[
  {label:'Personal',sections:['reminders','habits','birthdays','weight','notes','goals','documents']},
  {label:'Compras',sections:['shopping_items','deliveries','prices']},
  {label:'Información',sections:['weather','transit','news','markets','word']},
  {label:'Asistente',sections:['memory','automations','spaces','settings']}
];
const resources = ['expenses','incomes','budgets','reminders','shopping_items','birthdays','habits','habit_checks','weight_entries','calendar','bank_connection','memory','weather','weather_alerts','debt_settlements','bank_balance','home','features'] as const;
const euro = (v:number) => new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(v);
const dateTime = (v:string) => new Intl.DateTimeFormat('es-ES',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Madrid'}).format(new Date(v));
const todayInMadrid = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid'}).format(new Date());

async function api(resource:string, token:string, method='GET', data?:object, params?:Record<string,string>, isRetry=false):Promise<any> {
  const url = new URL(apiUrl); url.searchParams.set('resource',resource);
  Object.entries(params??{}).forEach(([key,value])=>url.searchParams.set(key,value));
  let response:Response;
  // keepalive: un borrado pendiente se envía al recargar o cerrar la página, y sin esto el navegador lo cancela.
  try{response = await fetch(url,{method,keepalive:method==='DELETE',headers:{Authorization:`Bearer ${token}`,...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined})}
  catch{throw Object.assign(new Error('No hay conexión con el asistente. Revisa tu conexión a internet y vuelve a intentarlo.'),{status:0})}
  const result = await response.json().catch(()=>({}));
  // Un 429 sin mensaje nuestro es el límite de Supabase para ráfagas: se espera un momento y se reintenta una vez.
  if (response.status===429&&!result.error&&!isRetry){await new Promise(resolve=>setTimeout(resolve,1500));return api(resource,token,method,data,params,true)}
  if (!response.ok) throw Object.assign(new Error(result.error??(response.status===429?'Demasiadas peticiones a la vez. Espera un momento y reintenta.':'No se pudo conectar con el asistente.')),{status:response.status});
  return result;
}
const canUseSpaces=(token:string):Promise<boolean>=>api('spaces',token).then(({spaces})=>spaces.length>0||invitationInUrl()!==null).catch(()=>false);
/** Sin conexión o con un fallo del servidor tiene sentido reintentar; con un dato no válido, no. */
const isRetryable=(error:unknown)=>{const status=(error as {status?:number}).status;return status===0||(status??0)>=500};

/** Lo máximo que espera el título del Inicio a la frase del asistente; pasado ese tiempo sale el saludo fijo y ya no cambia. */
const GREETING_PATIENCE_MS=4000;
const matches=(query:string)=>typeof window!=='undefined'&&!!window.matchMedia?.(query).matches;
/**
 * Cielo animado de fondo de la zona de contenido, siempre en movimiento (lo pidió así el usuario). En el móvil se
 * dibuja a resolución normal y a 30 fotogramas: unas 8 veces menos trabajo para la GPU, sin diferencia visible en
 * unas nubes difuminadas.
 */
function SkyBackground({now,theme,weatherCode}:{now:Date;theme:FestiveTheme|null;weatherCode:number|null}){
  const isMobile=matches('(max-width: 850px), (pointer: coarse)');
  const performance=isMobile?{maxPixelRatio:1,maxFps:30}:{};
  return <div className="sky-background" aria-hidden="true"><CloudSky {...SKY_PRESETS[skyPhase(now)]} {...performance} style={{minWidth:0,minHeight:0}}/><FestiveSky theme={theme} now={now} weatherCode={weatherCode}/></div>;
}
function Card({title,aside,children,className=''}:{title:ReactNode;aside?:ReactNode;children:ReactNode;className?:string}) {return <section className={`card ${className}`}><div className="card-heading"><h2>{title}</h2>{aside}</div>{children}</section>}
function SectionLink({target,goTo,className,children}:{target:Section;goTo:(section:Section)=>void;className?:string;children:ReactNode}) {
  return <a href={sectionSearch(window.location.search,target)} className={className} onClick={e=>{if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();goTo(target)}}>{children}</a>;
}
function Empty({children}:{children:ReactNode}) {return <p className="empty">{children}</p>}
type BankBalance={available:number|null;booked:number|null;fetchedAt:string};
/** Con las retenciones descontadas, como el «disponible» de la app del banco; si el banco no lo da, el contable. */
const accountBalance=(balance?:BankBalance|null)=>balance?balance.available??balance.booked:null;
// Sin el disponible se enseña el contable, y hay que decirlo: si no, parece que no cuadra con la app del banco.
const balanceLabel=(balance:BankBalance)=>balance.available===null?'Saldo sin retenciones':'Saldo en cuenta';
/** El saldo que da el banco: la suma de los movimientos importados no cuadra con la cuenta. */
function BankBalanceTile({balance}:{balance?:BankBalance|null}) {
  const amount=accountBalance(balance);
  if(!balance||amount===null)return null;
  return <div className="finance-metrics account-balance"><div className="metric balance-tile"><span>{balanceLabel(balance)}</span><strong className={amount>=0?'positive':'negative'}>{euro(amount)}</strong><small>Lo que hay ahora en la cuenta. {balance.available!==null&&balance.booked!==null&&`Sin retenciones: ${euro(balance.booked)} · `}Consultado el {dateTime(balance.fetchedAt)}</small></div></div>;
}
/** En el móvil, Finanzas era muy larga: lo secundario empieza plegado. En pantallas anchas se enseña abierto y sin envoltorio, como siempre. */
function MobileFold({summary,children}:{summary:string;children:ReactNode}) {
  const [isNarrow,setIsNarrow]=useState(()=>matches('(max-width: 850px)'));
  useEffect(()=>{
    const query=window.matchMedia?.('(max-width: 850px)');if(!query)return;
    const update=()=>setIsNarrow(query.matches);
    query.addEventListener('change',update);return ()=>query.removeEventListener('change',update);
  },[]);
  return isNarrow?<details className="finance-detail"><summary>{summary}</summary>{children}</details>:<>{children}</>;
}
function InlineForm({label,placeholder,onSubmit,type='text'}:{label:string;placeholder:string;onSubmit:(text:string)=>Promise<boolean>;type?:string}) {
  const [value,setValue]=useState(''),[busy,setBusy]=useState(false);
  async function submit(e:FormEvent){e.preventDefault();if(!value.trim())return;setBusy(true);try{if(await onSubmit(value.trim())!==false)setValue('')}finally{setBusy(false)}}
  return <form className="inline-form" onSubmit={submit}><label className="sr-only" htmlFor={`input-${label}`}>{label}</label><input id={`input-${label}`} type={type} value={value} placeholder={placeholder} onChange={e=>setValue(e.target.value)} required/><button className="primary icon-button" type="submit" disabled={busy} aria-label={label}><Plus size={19}/></button></form>
}

// En el gráfico, tabaco y energéticas van aparte de la categoría que les puso el banco, para ver cuánto suponen.
function chartCategory(r:Row):string{
  if(isTobaccoShop(String(r.description??'')))return 'Tabaco';
  if(energyDrinkCans(r)>0)return 'Energéticas';
  return r.category||'Otros';
}

function SpendingChart({expenses,period}:{expenses:Row[];period:number}) {
  const today=madridNow().date, first=periodStart(period), bars=period===7?7:period===30?10:13, daysPerBar=period===7?1:period===30?3:7;
  // 13 barras de 7 días son 91: la primera se recorta para empezar el mismo día que los datos y el filtro.
  const buckets=Array.from({length:bars},(_,i)=>{
    const to=addDays(today,-(bars-1-i)*daysPerBar), start=addDays(to,1-daysPerBar), from=start<first?first:start;
    return {from,to,value:expenses.filter(r=>r.booking_date>=from&&r.booking_date<=to).reduce((n,r)=>n+Number(r.amount),0)};
  });
  const highest=Math.max(1,...buckets.map(b=>b.value)), total=expenses.reduce((n,r)=>n+Number(r.amount),0);
  const categories=Object.entries(expenses.reduce((acc:Record<string,number>,r)=>{const c=chartCategory(r);acc[c]=(acc[c]||0)+Number(r.amount);return acc},{})).sort((a,b)=>b[1]-a[1]);
  const tobaccoPurchases=expenses.filter(r=>chartCategory(r)==='Tabaco').length, cans=expenses.reduce((n,r)=>n+energyDrinkCans(r),0);
  const quantity:Record<string,string>={Tabaco:tobaccoPurchases===1?'1 compra':`${tobaccoPurchases} compras`,'Energéticas':cans===1?'1 lata':`${cans} latas`};
  let start=0;
  const slices=categories.map(([,value],i)=>{const end=start+value/total*100;const slice=`${chartColors[i%chartColors.length]} ${start}% ${end}%`;start=end;return slice});
  return <div className="finance-visuals"><div className="chart-heading"><div><span className="eyebrow">EVOLUCIÓN</span><h3>Gasto en el periodo</h3></div><strong>{euro(total)}</strong></div>
    {total>0?<><div className="spending-bars" role="img" aria-label={`Gráfico de gastos de los últimos ${period} días`}>{buckets.map((b,i)=><div className="bar-slot" key={i} title={`${dayMonthYear(b.from)} – ${dayMonthYear(b.to)}: ${euro(b.value)}`}><span className={`bar-fill ${b.value===highest?'highest':''}`} style={{height:`${b.value?Math.max(5,b.value/highest*100):0}%`}}/></div>)}</div>
    <div className="chart-axis"><span>{dayMonthYear(buckets[0].from)}</span><span>Hoy</span></div>
    <div className="category-summary"><div className="donut" style={{background:`conic-gradient(${slices.join(',')})`}} role="img" aria-label="Distribución de gastos por categoría"><span>{categories.length}<small>categorías</small></span></div><div className="category-legend">{categories.map(([name,value],i)=><div key={name}><i style={{background:chartColors[i%chartColors.length]}}/><span>{name}{quantity[name]?` · ${quantity[name]}`:''}</span><strong>{euro(value)}</strong></div>)}</div></div></>
    :<p className="empty">Todavía no hay gastos en este periodo.</p>}</div>
}

// Con repetición no se pospone: la siguiente vez se calcula desde la hora guardada y se movería toda la serie.
// «Mañana 9:00» solo se ofrece a los de hoy o atrasados: en uno de pasado mañana lo adelantaría (el servidor también lo rechaza).
function ReminderPostpone({reminder,postpone}:{reminder:Row;postpone:(id:number,when:'1h'|'tomorrow')=>Promise<boolean>}){
  if(reminder.repeat)return null;
  const isDueTodayOrEarlier=madridDateOf(reminder.remind_at)<=madridNow().date;
  return <span className="reminder-postpone" role="group" aria-label={`Posponer ${reminder.text}`}>
    <button className="secondary" onClick={()=>void postpone(reminder.id,'1h')}>+1 h</button>
    {isDueTodayOrEarlier&&<button className="secondary" onClick={()=>void postpone(reminder.id,'tomorrow')}>Mañana 9:00</button>}
  </span>;
}
function ReminderForm({save}:{save:(data:object)=>Promise<boolean>}) {
  const [when,setWhen]=useState(nextHourInMadrid),[busy,setBusy]=useState(false),[repeat,setRepeat]=useState(''),[weekdays,setWeekdays]=useState<number[]>([]);
  const {date,time}=when,isWeekly=repeat==='weekly';
  function toggleWeekday(day:number){setWeekdays(days=>days.includes(day)?days.filter(d=>d!==day):[...days,day].sort())}
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget,data=new FormData(form);
    if(isWeekly&&!weekdays.length){window.alert('Elige al menos un día de la semana.');return}
    setBusy(true);
    // Cada semana no pide fecha: se manda hoy y el servidor la lleva al primer día elegido que aún no haya pasado.
    const payload={text:data.get('text'),notes:data.get('notes'),local_datetime:`${isWeekly?madridNow().date:date}T${time}`,repeat:repeat||null,advance_minutes:data.get('advance')?Number(data.get('advance')):null,...(isWeekly?{repeat_weekdays:weekdays}:{})};
    try{if(await save(payload)){form.reset();setWhen(nextHourInMadrid());setRepeat('');setWeekdays([])}}
    finally{setBusy(false)}
  }
  return <form className="stack-form" onSubmit={submit}><input name="text" required maxLength={500} placeholder="¿Qué quieres recordar?" aria-label="Texto del recordatorio"/>
    <textarea name="notes" maxLength={1000} rows={2} placeholder="Indicaciones, opcional (por ejemplo: ir en ayunas, llevar las gafas)" aria-label="Indicaciones del recordatorio"/>
    <div className="form-row">{!isWeekly&&<label>Fecha<input type="date" value={date} onChange={e=>setWhen({...when,date:e.target.value})} required/></label>}<label>Hora<input type="time" value={time} onChange={e=>setWhen({...when,time:e.target.value})} required/></label>
    <label>Repetición<select name="repeat" value={repeat} onChange={e=>{setRepeat(e.target.value);if(e.target.value==='weekly'&&!weekdays.length)setWeekdays([isoWeekday(date)])}}><option value="">Una vez</option><option value="daily">Cada día</option><option value="weekdays">Lunes a viernes</option><option value="weekly">Cada semana</option><option value="monthly">Cada mes</option></select></label>
    <label>Aviso previo<select name="advance"><option value="">Automático</option><option value="0">Sin aviso previo</option><option value="30">30 minutos antes</option><option value="1440">Un día antes</option></select></label>
    <button className="primary" type="submit" disabled={busy}><Plus size={17}/> Crear recordatorio</button></div>
    {isWeekly&&<div className="habit-days" role="group" aria-label="Días de la semana en que avisa">{DAY_INITIALS.map((initial,i)=><button type="button" key={initial} className={weekdays.includes(i+1)?'selected':''} aria-pressed={weekdays.includes(i+1)} onClick={()=>toggleWeekday(i+1)}><span aria-hidden="true">{initial}</span><span className="sr-only">{WEEKDAY_NAMES[i+1]}</span></button>)}</div>}
    <p className="form-hint">{isWeekly?'Te aviso esos días a esa hora, empezando por el primero que llegue (hora de Madrid).':'Proponemos la próxima hora en punto (hora de Madrid). Revisa la fecha y la hora antes de guardar.'}</p></form>
}

function EventForm({save}:{save:(data:object)=>Promise<boolean>}) {
  const [date,setDate]=useState(()=>madridNow().date),[time,setTime]=useState(()=>madridNow().time),[hasTime,setHasTime]=useState(false),[busy,setBusy]=useState(false);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget,title=new FormData(form).get('title');setBusy(true);
    try{if(await save(hasTime?{title,local_datetime:`${date}T${time}`,duration_minutes:60}:{title,date})){form.reset();setDate(madridNow().date);setTime(madridNow().time);setHasTime(false)}}
    finally{setBusy(false)}
  }
  return <form className="stack-form" onSubmit={submit}><div className="form-row"><label>Evento<input name="title" required placeholder="Título del evento"/></label><label>Fecha<input type="date" value={date} onChange={e=>setDate(e.target.value)} required/></label>{hasTime&&<label>Hora<input type="time" value={time} onChange={e=>setTime(e.target.value)} required/></label>}<button className="primary" type="submit" disabled={busy}><Plus size={17}/> Crear evento</button></div>
    <label className="optional-time"><input type="checkbox" checked={hasTime} onChange={e=>setHasTime(e.target.checked)}/> Añadir hora (si no, será todo el día)</label></form>
}

const DAY_MS = 86_400_000;

// Los enlaces de autorización (banco, Google) llegan en el texto: se abren en otra pestaña para no perder el panel.
function linkify(text:string):ReactNode[]{
  return text.split(/(https?:\/\/\S+)/).map((part,i)=>i%2?<a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a>:part);
}

// Los mensajes guardados vuelven sin botones: los de una respuesta antigua ya no valdrían.
type ChatMessage = {role:'user'|'assistant'; text:string; buttons?:{text:string;callback_data:string}[][]; created_at?:string; request_id?:string};
// Igual que en el bot de Telegram, las notas de voz no pasan de 2 minutos.
const MAX_RECORDING_MS = 120_000;

/** Empieza a grabar del micrófono; al parar (o a los 2 minutos) entrega el audio y suelta el micrófono. */
async function startRecording(onDone:(audio:Blob)=>void):Promise<MediaRecorder>{
  const stream=await navigator.mediaDevices.getUserMedia({audio:true});
  const recorder=new MediaRecorder(stream),chunks:Blob[]=[];
  const timer=setTimeout(()=>{if(recorder.state==='recording')recorder.stop()},MAX_RECORDING_MS);
  recorder.ondataavailable=e=>chunks.push(e.data);
  recorder.onstop=()=>{clearTimeout(timer);stream.getTracks().forEach(track=>track.stop());onDone(new Blob(chunks,{type:recorder.mimeType}))};
  recorder.start();
  return recorder;
}

async function transcribe(audio:Blob, token:string):Promise<string>{
  const url=new URL(apiUrl);url.searchParams.set('resource','transcribe');
  const response=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':audio.type||'audio/webm'},body:audio});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error??'No se pudo transcribir la nota de voz.');
  return String(result.text??'').trim();
}

/** La foto va tal cual en el cuerpo: el servidor comprueba el formato, saca los datos y no la guarda. */
async function uploadDocument(file:File, token:string){
  const url=new URL(apiUrl);url.searchParams.set('resource','capture');
  const response=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/octet-stream'},body:file});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(result.error??'No se pudo subir el archivo.');
  return result;
}

// Resúmenes que el servidor monta sin pasar por Groq (planning.ts). La pregunta es la que queda en la conversación.
const CHAT_SHORTCUTS=[
  {id:'tomorrow',label:'Mañana',question:'¿Qué tengo mañana?',Icon:Sunrise},
  {id:'rest_of_week',label:'Esta semana',question:'¿Qué me queda esta semana?',Icon:CalendarDays},
  {id:'next_week',label:'Próxima semana',question:'Resumen de la próxima semana',Icon:CalendarRange},
  {id:'free_slots',label:'Huecos libres',question:'Huecos libres en los próximos 7 días',Icon:Clock},
  {id:'pending',label:'Pendientes',question:'¿Qué tengo pendiente?',Icon:ListTodo},
] as const;

function AssistantChat({token,onChange,theme}:{token:string;onChange:()=>Promise<void>;theme:FestiveTheme|null}) {
  const avatar=<ChatAvatar theme={theme}/>;
  const [messages,setMessages]=useState<ChatMessage[]>([]),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[chatError,setChatError]=useState(''),[proposal,setProposal]=useState<{draft:Draft;message:string}|null>(null),[isEditingProposal,setIsEditingProposal]=useState(false),[proposalNotice,setProposalNotice]=useState('');
  const [outgoing,setOutgoing]=useState<OutgoingMessage[]>(readOutgoing),loadSequence=useRef(0);
  const chatLog=useRef<HTMLDivElement>(null),recorder=useRef<MediaRecorder|null>(null),[recording,setRecording]=useState(false),[isExpanded,setIsExpanded]=useState(false);
  const fileInput=useRef<HTMLInputElement>(null),[file,setFile]=useState<File|null>(null),upload=useCallback((chosen:File)=>uploadDocument(chosen,token),[token]);
  // Desplaza solo el historial: scrollIntoView también arrastraba la página de Inicio. Una respuesta más alta que el
  // historial (un resumen de la semana) se enseña desde su principio, no desde el final.
  useEffect(()=>{const log=chatLog.current;if(!log)return;const last=log.lastElementChild;
    if(!busy&&last&&last.getBoundingClientRect().height>log.clientHeight)log.scrollTop+=last.getBoundingClientRect().top-log.getBoundingClientRect().top;
    else log.scrollTop=log.scrollHeight},[messages,outgoing,busy,proposal,isExpanded]);
  // La conversación se guarda en el servidor: al volver al panel sigue donde se dejó.
  // Solo vale la última lectura: una más lenta, pedida antes, devolvería la conversación sin lo último y lo borraría de la vista.
  async function reloadMessages(){const sequence=++loadSequence.current;const loaded:ChatMessage[]=await api('chat_messages',token);if(sequence===loadSequence.current)setMessages(loaded)}
  useEffect(()=>{reloadMessages().catch(e=>setChatError(e instanceof Error?e.message:'No se pudo cargar la conversación.'))},[token]);
  // Lo pendiente que el servidor ya guardó (por ejemplo, tras perderse la respuesta) deja de estar pendiente.
  useEffect(()=>{setOutgoing(current=>{const pending=withoutSaved(current,messages);return pending.length===current.length?current:pending})},[messages]);
  useEffect(()=>writeOutgoing(outgoing),[outgoing]);
  // Tras cada respuesta se relee la conversación: un «sí» escrito o un botón también cambian la pregunta que contestan.
  async function ask(payload:object){
    setBusy(true);setChatError('');
    try{await api('chat',token,'POST',payload);await reloadMessages();await onChange()}
    catch(e){setChatError(e instanceof Error?e.message:'No se pudo hablar con el asistente.')}
    finally{setBusy(false)}
  }
  async function send(text:string){
    const message=text.trim();if(!message||busy)return;
    setBusy(true);setChatError('');setProposalNotice('');setProposal(null);
    try{if(isDraftCandidate(message)){const prepared=await api('chat_draft',token,'POST',{message});
      if(prepared.proposal){setProposal({draft:prepared.proposal,message});setIsEditingProposal(false);setDraft('');return}}
      // El identificador viaja con cada reintento: si el servidor ya lo atendió, devuelve su respuesta en vez de repetir la acción.
      const entry:OutgoingMessage={requestId:crypto.randomUUID(),text:message,status:'sending',canRetry:true};
      setDraft('');setOutgoing(current=>[...current,entry]);await deliver(entry);
    }catch(e){setChatError(e instanceof Error?e.message:'No se pudo preparar el mensaje. No se ha enviado.')}finally{setBusy(false)}
  }
  // Si falla, el mensaje se queda en pantalla con su error y un «Reintentar»; no se pierde ni vuelve a empezar de cero.
  async function deliver(entry:OutgoingMessage){
    setChatError('');setOutgoing(current=>current.map(item=>item.requestId===entry.requestId?{...item,status:'sending'}:item));
    let reply:{text:string;buttons?:ChatMessage['buttons']};
    try{reply=await api('chat',token,'POST',{message:entry.text,request_id:entry.requestId})}
    catch(e){
      const status=(e as {status?:number}).status;
      setOutgoing(current=>current.map(item=>item.requestId===entry.requestId?{...item,status:'failed',error:e instanceof Error?e.message:'No se pudo hablar con el asistente.',canRetry:status!==400}:item));
      return;
    }
    // Ya está en el servidor: se enseña con su respuesta aunque falle releer la conversación.
    setMessages(current=>[...current,{role:'user',text:entry.text,request_id:entry.requestId},{role:'assistant',text:reply.text,...(reply.buttons&&{buttons:reply.buttons})}]);
    setOutgoing(current=>current.filter(item=>item.requestId!==entry.requestId));
    try{await reloadMessages();await onChange()}
    catch(e){setChatError(e instanceof Error?e.message:'No se pudo actualizar la conversación.')}
  }
  async function retry(entry:OutgoingMessage){setBusy(true);try{await deliver(entry)}finally{setBusy(false)}}
  // Lo dicho se manda como si se hubiera escrito, así se ve lo que ha entendido.
  async function sendAudio(audio:Blob){
    recorder.current=null;setRecording(false);setBusy(true);setChatError('');
    let text='';
    try{text=await transcribe(audio,token)}
    catch(e){setChatError(e instanceof Error?e.message:'No se pudo transcribir la nota de voz.')}
    finally{setBusy(false)}
    if(text)await send(text);else setChatError(current=>current||'No he entendido la nota de voz.');
  }
  async function toggleRecording(){
    if(recorder.current){recorder.current.stop();return}
    try{setChatError('');recorder.current=await startRecording(audio=>void sendAudio(audio));setRecording(true)}
    catch{setChatError('No puedo usar el micrófono. Revisa el permiso del navegador.')}
  }
  async function proposalSaved(){setProposal(null);setIsEditingProposal(false);setProposalNotice('Guardado. Puedes verlo en su sección.');await onChange()}
  // Los resúmenes son largos: el historial crece para leerlos sin hacer scroll en una caja pequeña.
  async function sendShortcut(shortcut:typeof CHAT_SHORTCUTS[number]){
    if(busy)return;
    setChatError('');setProposalNotice('');setProposal(null);setIsExpanded(true);
    setMessages(m=>[...m,{role:'user',text:shortcut.question}]);setBusy(true);
    try{await api('chat',token,'POST',{shortcut:shortcut.id});await reloadMessages()}
    catch(e){setChatError(e instanceof Error?e.message:'No se pudo preparar el resumen.')}
    finally{setBusy(false)}
  }
  // Como en Telegram, pulsar un botón actualiza el mensaje que lo contenía (por ejemplo, tachar de la compra).
  async function press(data:string){await ask({button:data})}
  async function clear(){
    setChatError('');
    try{await api('chat_messages',token,'DELETE');setMessages([]);setOutgoing([]);setProposal(null);setIsExpanded(false)}
    catch(e){setChatError(e instanceof Error?e.message:'No se pudo borrar la conversación.')}
  }
  const history=splitChatHistory(messages,todayInMadrid());
  const chatRow=(m:ChatMessage,i:number)=><div key={i} className={`chat-row ${m.role}`}>{m.role==='assistant'&&avatar}<div className={`chat-message ${m.role}`}><p>{linkify(m.text)}</p>{m.buttons&&<div className="chat-buttons">{m.buttons.flat().map(b=><button key={b.callback_data} className="secondary" onClick={()=>void press(b.callback_data)} disabled={busy}>{b.text}</button>)}</div>}</div></div>;
  return <><Card title="Pregúntale a tu asistente" aside={messages.length?<button className="text-link" onClick={()=>void clear()} disabled={busy}>Nueva conversación</button>:undefined} className="chat-card"><FestiveCorner theme={theme}/>
    <div ref={chatLog} className={`chat-log ${isExpanded?'is-expanded':''}`} aria-live="polite">
      {!history.recent.length&&!proposal&&!outgoing.length&&<div className="chat-welcome"><ChatAvatar theme={theme} isLarge/><p>Dime, que para eso estoy.</p></div>}
      {history.olderCount>0&&<details className="chat-older"><summary>Días anteriores · {history.olderCount} {history.olderCount===1?'mensaje':'mensajes'}</summary>{history.days.map(day=><div key={day.date} role="group" aria-label={longDay(day.date)}><p className="chat-day">{longDay(day.date)}</p>{day.messages.map(chatRow)}</div>)}</details>}
      {history.recent.map(chatRow)}
      {proposal&&<><div className="chat-row user"><div className="chat-message user"><p>{proposal.message}</p></div></div><div className="chat-row assistant">{avatar}<div className="chat-message assistant"><ProposalConfirm draft={proposal.draft} api={(r,m,d,p)=>api(r,token,m,d,p)} onEdit={()=>setIsEditingProposal(true)} onSaved={proposalSaved} onDismiss={()=>{setProposal(null);setProposalNotice('Vale, no guardo nada.')}}/></div></div></>}
      {withoutSaved(outgoing,messages).map(item=><div key={item.requestId} className="chat-row user"><div className={`chat-message user ${item.status==='failed'?'is-failed':''}`}><p>{item.text}</p>{item.status==='failed'&&<div className="chat-failed" role="alert"><span>No se ha podido enviar. {item.error}</span><span className="chat-failed-actions">{item.canRetry&&<button type="button" className="secondary" onClick={()=>void retry(item)} disabled={busy}>Reintentar</button>}<button type="button" className="text-link" onClick={()=>setOutgoing(current=>current.filter(other=>other.requestId!==item.requestId))} disabled={busy}>Descartar</button></span></div>}</div></div>)}
      {busy&&<div className="chat-row assistant">{avatar}<div className="chat-message assistant typing"><span className="sr-only">Pensando…</span><i/><i/><i/></div></div>}
    </div>
    {proposalNotice&&<p className="inline-success" role="status">{proposalNotice}</p>}
    {chatError&&<p className="error" role="alert">{chatError}</p>}
    <div className="chat-shortcuts" role="group" aria-label="Resúmenes rápidos">{CHAT_SHORTCUTS.map(shortcut=><button key={shortcut.id} type="button" className="chat-shortcut" onClick={()=>void sendShortcut(shortcut)} disabled={busy||recording} title={shortcut.question}><shortcut.Icon size={16} aria-hidden="true"/>{shortcut.label}</button>)}</div>
    <form className="inline-form chat-form" onSubmit={e=>{e.preventDefault();void send(draft)}}><label className="sr-only" htmlFor="chat-input">Mensaje para el asistente</label><input id="chat-input" value={draft} maxLength={1000} placeholder={recording?'Grabando… pulsa ■ para enviar':'Escribe un mensaje…'} disabled={recording} onChange={e=>setDraft(e.target.value)} autoComplete="off"/><input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden onChange={e=>{setFile(e.target.files?.[0]??null);e.target.value=''}} aria-label="Foto de un ticket o un cartel"/><button className="icon-button secondary chat-extra" type="button" onClick={()=>fileInput.current?.click()} disabled={busy||recording} aria-label="Subir un ticket o un cartel"><Camera size={18}/></button><button className={`icon-button chat-extra ${recording?'primary recording':'secondary'}`} type="button" onClick={()=>void toggleRecording()} disabled={busy} aria-label={recording?'Parar y enviar la nota de voz':'Grabar una nota de voz'}>{recording?<Square size={16}/>:<Mic size={18}/>}</button><button className="primary icon-button chat-send" type="submit" disabled={busy||recording||!draft.trim()} aria-label="Enviar mensaje"><Send size={18}/></button></form>
  </Card>{file&&<DocumentCapture file={file} upload={upload} api={(r,m,d,p)=>api(r,token,m,d,p)} onClose={()=>setFile(null)} onSaved={async message=>{setProposalNotice(message);await onChange()}}/>}{proposal&&isEditingProposal&&<ProposalEditor draft={proposal.draft} api={(r,m,d,p)=>api(r,token,m,d,p)} onClose={()=>setIsEditingProposal(false)} onSaved={proposalSaved}/>}</>;
}

const ALERT_LEVEL_EMOJI:Record<string,string>={amarillo:'🟡',naranja:'🟠',rojo:'🔴'};
// Mismos grupos que describeWeatherCode del servidor (códigos WMO de Open-Meteo).
function weatherEmoji(code:number):string{
  if(code===0)return '☀️';if(code<=2)return '🌤️';if(code===3)return '☁️';if(code===45||code===48)return '🌫️';
  if(code>=71&&code<=77||code===85||code===86)return '❄️';if(code>=95)return '⛈️';if(code>=51)return '🌧️';return '🌥️';
}
const weekday=(date:string)=>new Intl.DateTimeFormat('es-ES',{weekday:'long',day:'numeric',timeZone:'UTC'}).format(new Date(`${date}T00:00:00Z`));
function dayLabel(date:string){const today=todayInMadrid();if(date===today)return 'Hoy';if(date===new Date(Date.parse(`${today}T00:00:00Z`)+DAY_MS).toISOString().slice(0,10))return 'Mañana';const name=weekday(date);return name.charAt(0).toUpperCase()+name.slice(1)}
const rainText=(day:Row)=>day.rainProbability!=null?` · ${day.rainProbability} % lluvia`:'';

/** Solo el lugar que toca hoy, sin mostrar una previsión de otro día o ubicación. */
function TodayWeather({forecasts,alerts,goTo,date=todayInMadrid()}:{forecasts:Row[];alerts:Row[];goTo:(section:Section)=>void;date?:string}) {
  const {place,day}=selectHomeWeather(forecasts as {place:string;days:(Row & {date:string})[]}[],date);
  return <div className="today-weather-wrap"><SectionLink target="weather" goTo={goTo} className="today-weather">
    <span className="today-weather-icon"><Emoji>{day?weatherEmoji(Number(day.code)):'🌤️'}</Emoji></span>
    <span><strong>{place}</strong><small>{day?`${day.description??'Previsión'}${rainText(day)}`:`Previsión de ${date===todayInMadrid()?'hoy':'mañana'} no disponible`}</small></span>
    {day&&<strong className="today-weather-temperature">{Math.round(Number(day.min))}° / {Math.round(Number(day.max))}°</strong>}<ArrowUpRight size={16} aria-hidden="true"/>
  </SectionLink>{alerts.length>0&&<SectionLink target="weather" goTo={goTo} className="today-weather-alert"><AlertTriangle size={16} aria-hidden="true"/>{alerts.length===1?'Hay un aviso meteorológico':'Hay avisos meteorológicos'} · Ver detalles</SectionLink>}</div>;
}

// Sin datos aún puede ser que estén llegando o que haya fallado: mientras carga no se enseña el error.
function WeatherSection({forecasts,alerts,isLoading}:{forecasts?:Row[];alerts?:Row[];isLoading:boolean}) {
  return <>
    <Card title="Avisos de AEMET">{alerts?alerts.length?alerts.map(a=><div className="list-row" key={a.id}><span className="row-symbol peach"><Emoji>⚠️</Emoji></span><span className="row-main"><strong>{ALERT_LEVEL_EMOJI[a.level]} {a.event}</strong><small>{a.zone} · {dateTime(a.onset)} – {dateTime(a.expires)}</small></span></div>):<Empty>Sin avisos en Madrid ni en Villanueva de la Cañada.</Empty>:isLoading?<Loading text="Cargando los avisos…"/>:<Empty>No he podido consultar los avisos de AEMET.</Empty>}</Card>
    {forecasts?<div className="two-cols">{forecasts.map(f=><Card key={f.place} title={f.place}>{f.days.map((day:Row)=><div className="list-row" key={day.date}><span className="row-symbol warm weather-emoji"><Emoji>{weatherEmoji(day.code)}</Emoji></span><span className="row-main"><strong>{dayLabel(day.date)}</strong><small>{day.description}{rainText(day)}</small></span><strong className="weather-temps">{Math.round(day.min)}° / {Math.round(day.max)}°</strong></div>)}</Card>)}</div>:<Card title="Previsión">{isLoading?<Loading text="Cargando la previsión…"/>:<Empty>No he podido consultar la previsión.</Empty>}</Card>}
  </>;
}

function LoginScreen({error,setError}:{error:string;setError:(text:string)=>void}) {
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false);
  async function submit(e:FormEvent){
    e.preventDefault();setBusy(true);setError('');
    const {error:authError}=await supabase.auth.signInWithPassword({email,password});
    setBusy(false);setPassword('');
    if(authError)setError('No se pudo iniciar sesión. Revisa el correo y la contraseña.');
  }
  // Sin registro: el panel es de una sola persona y su cuenta ya existe.
  return <div className="login-screen"><div className="login-intro"><img src={chatbotLogo} alt="Mi asistente"/><span className="eyebrow">TU ESPACIO PERSONAL</span><h1>Un lugar para tenerlo <em>todo claro.</em></h1><p>Finanzas, agenda y tareas. Tu información real, organizada en un panel fácil de consultar.</p><div className="login-pills"><span>Finanzas</span><span>Recordatorios</span><span>Agenda</span></div></div>
    <div className="login-card"><span className="eyebrow">ACCESO SEGURO</span><h2>Bienvenido de nuevo</h2><p>Entra con tu correo y contraseña para ver tu dashboard.</p>
      <form onSubmit={submit}><label htmlFor="email">Correo electrónico</label><input id="email" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="tu@correo.com"/><label htmlFor="password">Contraseña</label><input id="password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required placeholder="Tu contraseña"/><button className="primary full" disabled={busy}>{busy?'Un momento…':'Entrar al panel'} <ArrowUpRight size={18}/></button></form>
      {error&&<p className="error" role="alert">{error}</p>}
    </div></div>
}

const kilos = (v:number) => `${v.toFixed(1).replace('.',',')} kg`;
/** Ni subir ni bajar es bueno o malo de por sí: solo se indica el sentido. */
const kiloChange = (from:number,to:number) => {const d=Math.round((to-from)*10)/10;return d===0?'Sin cambios':`${d>0?'+':'−'}${kilos(Math.abs(d))}`};

function WeightChart({entries}:{entries:Row[]}) {
  if(entries.length<2)return <Empty>Apunta al menos dos pesos para ver la gráfica.</Empty>;
  const width=600,height=190,pad=28,values=entries.map(e=>Number(e.kg));
  const min=Math.min(...values)-0.5,max=Math.max(...values)+0.5;
  const points=values.map((kg,i)=>[pad+i*(width-2*pad)/(values.length-1),height-pad-(kg-min)/(max-min)*(height-2*pad)]);
  return <svg className="weight-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Evolución del peso">
    <text x={4} y={pad}>{kilos(max-0.5)}</text><text x={4} y={height-pad+4}>{kilos(min+0.5)}</text>
    <polyline points={points.map(p=>p.join(',')).join(' ')}/>{points.map(([x,y],i)=><circle key={entries[i].date} cx={x} cy={y} r={4}><title>{`${entries[i].date}: ${kilos(values[i])}`}</title></circle>)}
  </svg>;
}

const MAX_MEMORY_LENGTH = 4000;
function MemorySection({content,save}:{content:string;save:(content:string)=>Promise<boolean>}) {
  const [draft,setDraft]=useState(content);
  useEffect(()=>setDraft(content),[content]);
  return <Card title="Tu memoria" aside={<span className="count">{draft.length}/{MAX_MEMORY_LENGTH}</span>}><form className="memory-form" onSubmit={e=>{e.preventDefault();void save(draft)}}><label className="sr-only" htmlFor="memory">Lo que sabe de ti</label><textarea id="memory" value={draft} maxLength={MAX_MEMORY_LENGTH} onChange={e=>setDraft(e.target.value)} placeholder="Cuéntale cosas de ti: a qué te dedicas, tu tesis, tus manías…"/><button className="primary" type="submit" disabled={draft===content}>Guardar</button></form></Card>;
}

function WeightSection({entries,save,remove}:{entries:Row[];save:(payload:object)=>Promise<boolean>;remove:(id:number)=>void}) {
  const [date,setDate]=useState(todayInMadrid()),[kg,setKg]=useState(''),[busy,setBusy]=useState(false);
  const ordered=[...entries].sort((a,b)=>a.date.localeCompare(b.date)), last=ordered.at(-1), previous=ordered.at(-2), first=ordered[0];
  async function submit(e:FormEvent){e.preventDefault();setBusy(true);try{if(await save({date,kg:Number(kg.replace(',','.'))}))setKg('')}finally{setBusy(false)}}
  return <>
    <div className="summary-grid finance-metrics"><div className="metric balance-tile"><span>Último peso</span><strong>{last?kilos(Number(last.kg)):'—'}</strong><small>{last?dayMonthYear(last.date):'Sin registros'}</small></div><div className="metric"><span>Desde la vez anterior</span><strong>{last&&previous?kiloChange(Number(previous.kg),Number(last.kg)):'—'}</strong><small>{previous?`Desde el ${dayMonthYear(previous.date)}`:'Necesitas dos registros'}</small></div><div className="metric"><span>Desde el principio</span><strong>{last&&first&&first!==last?kiloChange(Number(first.kg),Number(last.kg)):'—'}</strong><small>{first?`Desde el ${dayMonthYear(first.date)}`:'Sin registros'}</small></div></div>
    <Card title="Apunta tu peso"><form className="stack-form" onSubmit={submit}><div className="form-row"><label>Fecha<input type="date" value={date} max={todayInMadrid()} onChange={e=>setDate(e.target.value)} required/></label><label>Peso (kg)<input inputMode="decimal" value={kg} placeholder="72,5" onChange={e=>setKg(e.target.value)} required pattern="[0-9]+([.,][0-9])?"/></label><button className="primary" type="submit" disabled={busy}><Plus size={17}/> Guardar</button></div><p className="form-hint">Una vez por semana basta, mejor a la misma hora. Si repites un día, se sustituye. También puedes decírselo al asistente: «peso 72,5».</p></form></Card>
    <Card title="Evolución" aside={<span className="count">{ordered.length} registros</span>}><WeightChart entries={ordered.slice(-20)}/>{[...ordered].reverse().map((r,i,list)=><div className="list-row" key={r.id}><span className="row-symbol mint"><Emoji>⚖️</Emoji></span><span className="row-main"><strong>{kilos(Number(r.kg))}</strong><small>{dayMonthYear(r.date)}{list[i+1]?` · ${kiloChange(Number(list[i+1].kg),Number(r.kg))}`:''}</small></span><button className="delete icon-button" aria-label={`Eliminar el peso del ${dayMonthYear(r.date)}`} onClick={()=>remove(r.id)}><Trash2 size={17}/></button></div>)}{!ordered.length&&<Empty>Apunta tu peso para empezar a ver cómo evoluciona.</Empty>}</Card>
  </>;
}

/** El banco describe los Bizum como «BIZUM A FAVOR DE <persona> CONCEPTO…» (enviados) o «BIZUM DE <persona> CONCEPTO…» (recibidos). */
function parseBizum(description:string):{person:string;concept:string}|null {
  const match=description.match(/^BIZUM\s+(?:A FAVOR DE|DE)\s+(.+?)(?:\s+CONCEPTO:?\s*(.*))?$/i);
  if(!match)return null;
  const concept=(match[2]??'').trim();
  return {person:match[1].trim(),concept:/^sin concepto$/i.test(concept)?'':concept};
}

function BizumCard({expenses,incomes,period}:{expenses:Row[];incomes:Row[];period:number}) {
  const bizums:Row[]=[...expenses.map(r=>({...r,sent:true})),...incomes.map(r=>({...r,sent:false}))]
    .map((r:Row):Row=>({...r,bizum:parseBizum(String(r.description??''))})).filter(r=>r.bizum)
    .sort((a,b)=>b.booking_date.localeCompare(a.booking_date));
  const total=(sent:boolean)=>bizums.filter(r=>r.sent===sent).reduce((n,r)=>n+Number(r.amount),0);
  return <Card title="Bizums" aside={<span className="count">Últimos {period} días</span>}>
    <div className="bizum-totals"><div><span>Enviados</span><strong>{euro(total(true))}</strong></div><div><span>Recibidos</span><strong className="positive">{euro(total(false))}</strong></div></div>
    {bizums.map((r,i)=><div className="list-row" key={`${r.sent}-${r.id}-${i}`}><span className={`row-symbol ${r.sent?'peach':'mint'}`}>{r.sent?<ArrowUpRight size={17}/>:<ArrowDownRight size={17}/>}</span><span className="row-main"><strong>{r.sent?'A':'De'} {r.bizum.person}</strong><small>{dayMonthYear(r.booking_date)}{r.bizum.concept?` · ${r.bizum.concept}`:''}</small></span><strong className={r.sent?'':'positive'}>{r.sent?'−':'+'}{euro(Number(r.amount))}</strong></div>)}
    {!bizums.length&&<Empty>No hay Bizums en este periodo.</Empty>}
  </Card>;
}


function TobaccoCard({expenses,period}:{expenses:Row[];period:number}) {
  const purchases=expenses.filter(r=>isTobaccoShop(String(r.description??''))).sort((a,b)=>b.booking_date.localeCompare(a.booking_date));
  const total=tobaccoTotal(purchases);
  return <Card title="Tabaco" aside={<span className="count">Últimos {period} días</span>}>
    <div className="bizum-totals"><div><span>Gastado en estancos</span><strong>{euro(total)}</strong></div><div><span>Compras</span><strong>{purchases.length}</strong></div></div>
    {purchases.map(r=><div className="list-row" key={r.id}><span className="row-symbol peach"><Emoji>🚬</Emoji></span><span className="row-main"><strong>{String(r.description).replace(/^(PAGO MOVIL|TRANSACCION CONTACTLESS|COMPRA) EN /i,'').split(',')[0]}</strong><small>{dayMonthYear(r.booking_date)}</small></span><strong>−{euro(Number(r.amount))}</strong></div>)}
    {!purchases.length&&<Empty>No has comprado en estancos en este periodo.</Empty>}
  </Card>;
}

const tobaccoTotal=(expenses:Row[])=>expenses.filter(r=>isTobaccoShop(String(r.description??''))).reduce((n,r)=>n+Number(r.amount),0);

function EnergyDrinkCard({expenses,period}:{expenses:Row[];period:number}) {
  const purchases=expenses.filter(r=>energyDrinkCans(r)>0).sort((a,b)=>b.booking_date.localeCompare(a.booking_date));
  const cans=purchases.reduce((n,r)=>n+energyDrinkCans(r),0);
  return <Card title="Energéticas" aside={<span className="count">Últimos {period} días</span>}>
    <div className="bizum-totals"><div><span>Latas</span><strong>{cans}</strong></div><div><span>Gastado</span><strong>{euro(purchases.reduce((n,r)=>n+Number(r.amount),0))}</strong></div></div>
    {purchases.map(r=><div className="list-row" key={r.id}><span className="row-symbol mint"><Emoji>🥤</Emoji></span><span className="row-main"><strong>{String(r.description).replace(/^(PAGO MOVIL|TRANSACCION CONTACTLESS|COMPRA) EN /i,'').split(',')[0]}</strong><small>{dayMonthYear(r.booking_date)} · {energyDrinkCans(r)===1?'1 lata':`${energyDrinkCans(r)} latas`}</small></span><strong>−{euro(Number(r.amount))}</strong></div>)}
    {!purchases.length&&<Empty>No has comprado energéticas en este periodo.</Empty>}
  </Card>;
}

// Con text-transform: capitalize salía «9 De Diciembre De 2026»: solo va en mayúscula la primera letra.
const capitalizeFirst=(text:string)=>text.charAt(0).toUpperCase()+text.slice(1);
const dayMonthYear=(v:string)=>new Intl.DateTimeFormat('es-ES',{dateStyle:'long',timeZone:'Europe/Madrid'}).format(new Date(v));

/** Descarga un objeto como fichero .json sin pasar por el servidor otra vez. */
function downloadJson(data:unknown,fileName:string){
  const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  link.download=fileName;link.click();URL.revokeObjectURL(link.href);
}

function SettingsSection({token,onChange}:{token:string;onChange:()=>Promise<void>}) {
  const [accounts,setAccounts]=useState<Row|null>(null),[summary,setSummary]=useState<Row[]|null>(null);
  const [selected,setSelected]=useState<string[]>([]),[confirmText,setConfirmText]=useState('');
  const [busy,setBusy]=useState(''),[message,setMessage]=useState(''),[problem,setProblem]=useState('');
  // Se pide al abrir la sección y no con el resto del panel: consulta a Google qué permisos tiene.
  const load=useCallback(async()=>{
    const [loadedAccounts,loadedSummary]=await Promise.allSettled([api('connected_accounts',token),api('data_summary',token)]);
    if(loadedAccounts.status==='fulfilled')setAccounts(loadedAccounts.value);else setProblem(loadedAccounts.reason.message);
    if(loadedSummary.status==='fulfilled')setSummary(loadedSummary.value);else setProblem(current=>current||loadedSummary.reason.message);
  },[token]);
  useEffect(()=>{void load()},[load]);
  async function run(task:string,work:()=>Promise<string>){
    setBusy(task);setMessage('');setProblem('');
    try{setMessage(await work());await load();await onChange()}
    catch(e){setProblem(e instanceof Error?e.message:'No se pudo completar. Inténtalo de nuevo.')}
    finally{setBusy('')}
  }
  async function connect(resource:'calendar_link'|'bank_link'){
    setBusy(resource);setProblem('');
    try{window.location.assign((await api(resource,token,'POST',{})).url)}
    catch(e){setProblem(e instanceof Error?e.message:'No se pudo preparar la conexión.');setBusy('')}
  }
  function disconnect(resource:'google_connection'|'bank_connection',warning:string){
    if(!window.confirm(warning))return;
    void run(resource,async()=>{await api(resource,token,'DELETE');return resource==='google_connection'?'Google desconectado: he retirado el permiso del calendario y de Gmail.':'Banco desconectado: he pedido al banco que retire el permiso.'});
  }
  const exportData=()=>run('export',async()=>{downloadJson(await api('data_export',token),`mi-asistente-${todayInMadrid()}.json`);return 'Copia descargada.'});
  const deleteData=()=>run('delete',async()=>{
    const result=await api('personal_data',token,'DELETE',undefined,{categories:selected.join(','),confirm:'BORRAR'});
    setSelected([]);setConfirmText('');return `Borrado: ${result.deleted.join(', ')}.`;
  });
  const chosen=(summary??[]).filter(c=>selected.includes(c.id)), canDelete=chosen.length>0&&confirmText.trim().toUpperCase()==='BORRAR';
  const google=accounts?.google, bank:Row[]=accounts?.bank??[];
  return <>
    {problem&&<div className="alert" role="alert"><AlertCircle size={18}/><span>{problem}</span></div>}
    {message&&<div className="notice" role="status"><Check size={17}/>{message}</div>}
    <div className="two-cols">
      <Card title="Google" aside={google?.connected?google.problem?<span className="connected needs-reconnect">Hay que volver a conectar</span>:<span className="connected"><span className="status-dot"/> Conectado</span>:undefined}>
        {!accounts?<Loading text="Cargando…"/>:google?.connected?<>
          <p className="settings-text">Conectado desde el {dayMonthYear(google.since)}.</p>
          {google.problem?<><p className="error">{google.problem}</p><button className="primary reconnect-button" disabled={!!busy} onClick={()=>void connect('calendar_link')}>Volver a conectar Google <ArrowUpRight size={16}/></button></>:<><p className="settings-text"><strong>Permisos concedidos:</strong></p><ul className="settings-list">{google.permissions.map((p:string)=><li key={p}>{p}</li>)}</ul></>}
          <button className="secondary danger" disabled={!!busy} onClick={()=>disconnect('google_connection','Desconectar Google retira en Google el permiso del calendario y de Gmail. Dejaré de ver tus eventos y tu correo. ¿Seguro?')}>Desconectar Google</button>
        </>:<><p className="settings-text">Sin conectar. Al conectarlo podré ver y crear eventos del calendario y leer el remitente y el asunto de tus correos.</p><button className="primary" disabled={!!busy} onClick={()=>void connect('calendar_link')}>Conectar Google <ArrowUpRight size={16}/></button></>}
      </Card>
      <Card title="Banco" aside={bank.length?<span className="connected"><span className="status-dot"/> Conectado</span>:undefined}>
        {!accounts?<Loading text="Cargando…"/>:bank.length?<>
          {bank.map((access,i)=><p className="settings-text" key={i}>{access.accounts===1?'1 cuenta':`${access.accounts} cuentas`} · {new Date(access.validUntil)>new Date()?`acceso hasta el ${dayMonthYear(access.validUntil)}`:`el acceso caducó el ${dayMonthYear(access.validUntil)}`}.</p>)}
          <p className="settings-text"><strong>Permisos concedidos:</strong></p><ul className="settings-list"><li>Leer los movimientos y el saldo (no puede hacer pagos)</li></ul>
          <button className="secondary danger" disabled={!!busy} onClick={()=>disconnect('bank_connection','Desconectar el banco cierra el acceso en Enable Banking y pide al banco que retire el permiso. Dejaré de importar tus gastos; los que ya tengo se quedan. ¿Seguro?')}>Desconectar banco</button>
        </>:<><p className="settings-text">Sin conectar. Al conectarlo importaré tus gastos e ingresos cada día.</p><button className="primary" disabled={!!busy} onClick={()=>void connect('bank_link')}>Conectar banco <ArrowUpRight size={16}/></button></>}
      </Card>
    </div>
    <Card title="Qué datos salen a servicios externos">
      <p className="settings-text">Solo lo imprescindible para cada función. Los números de tarjeta se ocultan antes de enviar nada.</p>
      <ul className="settings-list">
        <li><strong>Groq</strong> (con OpenRouter de respaldo, con el mismo contenido): el texto de tus mensajes y las últimas respuestas del chat, las notas de voz para transcribirlas, las descripciones de tus gastos para clasificarlos, tus notas cuando preguntas por ellas, tu memoria y, en Precios, el nombre del producto con los títulos, precios y tiendas de las ofertas. La voz solo va a Groq.</li>
        <li><strong>SerpApi</strong> (Google Shopping): el nombre del producto que comparas o vigilas, y el identificador de una oferta para pedir su enlace directo. Nada de tus gastos ni de tus datos personales.</li>
        <li><strong>Google</strong>: los eventos que creas, las fechas que consultas y las búsquedas de Gmail. Del correo solo se leen remitente, asunto y fecha, nunca el contenido.</li>
      </ul>
    </Card>
    <Card title="Descargar mis datos">
      <p className="settings-text">Un fichero .json con todo lo que guarda el asistente: finanzas, recordatorios, notas, hábitos, memoria y conversación. No incluye las claves de conexión con Google ni con el banco.</p>
      <button className="secondary" disabled={!!busy} onClick={()=>void exportData()}><Download size={16}/> {busy==='export'?'Preparando…':'Descargar copia'}</button>
    </Card>
    <Card title="Borrar datos">
      <p className="settings-text">Elige qué quieres borrar. Se borra para siempre y no se puede deshacer, así que descarga antes una copia si la quieres. Las conexiones con Google y el banco se quitan desde arriba.</p>
      {!summary?<Loading text="Cargando…"/>:<fieldset className="delete-choices"><legend className="sr-only">Datos que se borrarán</legend>
        {summary.map(c=><label key={c.id} className="checkbox-row"><input type="checkbox" checked={selected.includes(c.id)} onChange={e=>setSelected(current=>e.target.checked?[...current,c.id]:current.filter(id=>id!==c.id))}/><span>{c.label}</span><small>{c.count} {c.count===1?'registro':'registros'}</small></label>)}
        <button type="button" className="text-link" onClick={()=>setSelected(selected.length===summary.length?[]:summary.map(c=>c.id))}>{selected.length===summary.length?'Quitar todo':'Seleccionar todo'}</button>
      </fieldset>}
      {chosen.length>0&&<div className="delete-summary">
        <p><strong>Se borrará para siempre:</strong></p>
        <ul className="settings-list">{chosen.map(c=><li key={c.id}>{c.label} ({c.count} {c.count===1?'registro':'registros'})</li>)}</ul>
        {selected.includes('finances')&&bank.length>0&&<p>El banco sigue conectado: los movimientos de los últimos días se volverán a importar en la próxima sincronización.</p>}
        <form onSubmit={e=>{e.preventDefault();if(canDelete)void deleteData()}}>
          <label className="settings-text" htmlFor="confirm-delete">Escribe <strong>BORRAR</strong> para confirmar</label>
          <div className="form-row"><input id="confirm-delete" value={confirmText} onChange={e=>setConfirmText(e.target.value)} autoComplete="off"/><button className="primary danger-fill" disabled={!canDelete||!!busy}>{busy==='delete'?'Borrando…':'Borrar para siempre'}</button></div>
        </form>
      </div>}
    </Card>
  </>;
}

type AddType='reminder'|'expense'|'income'|'event'|'habit';
const ADD_TYPES:{id:AddType;label:string}[]=[{id:'reminder',label:'Recordatorio'},{id:'expense',label:'Gasto'},{id:'income',label:'Ingreso'},{id:'event',label:'Evento'},{id:'habit',label:'Hábito'}];
const ADD_DONE:Record<AddType,string>={reminder:'Recordatorio creado.',expense:'Gasto apuntado.',income:'Ingreso apuntado.',event:'Evento creado en tu calendario.',habit:'Hábito creado.'};
const madridDateOf=(v:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid'}).format(new Date(v));
// 1 = lunes … 7 = domingo, como scheduled_days en el servidor.
const isoWeekday=(date:string)=>new Date(`${date}T12:00:00Z`).getUTCDay()||7;

function MoneyForm({kind,categories,save}:{kind:'expense'|'income';categories:string[];save:(data:object)=>Promise<boolean>}) {
  const [amount,setAmount]=useState(''),[description,setDescription]=useState(''),[category,setCategory]=useState(''),[date,setDate]=useState(todayInMadrid),[busy,setBusy]=useState(false);
  async function submit(e:FormEvent){e.preventDefault();setBusy(true);try{await save({amount:amount.replace(',','.'),description,date,...(kind==='expense'?{category}:{})})}finally{setBusy(false)}}
  return <form className="stack-form" onSubmit={submit}><div className="form-row">
    <label>Importe (€)<input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} required pattern="[0-9]+([.,][0-9]{1,2})?" placeholder="12,50" autoFocus/></label>
    <label>Descripción<input value={description} onChange={e=>setDescription(e.target.value)} required maxLength={200} placeholder={kind==='expense'?'Cena con amigos':'Bizum de Ana'}/></label>
    {kind==='expense'&&<label>Categoría<select value={category} onChange={e=>setCategory(e.target.value)} required><option value="">Elige…</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>}
    <label>Fecha<input type="date" value={date} max={todayInMadrid()} onChange={e=>setDate(e.target.value)} required/></label>
    <button className="primary" type="submit" disabled={busy}><Plus size={17}/> {busy?'Guardando…':kind==='expense'?'Apuntar gasto':'Apuntar ingreso'}</button>
  </div></form>;
}

const ALL_DAYS=[1,2,3,4,5,6,7];
const DAY_INITIALS=['L','M','X','J','V','S','D'];
// Índice = día ISO (1 lunes … 7 domingo), como repeat_weekdays.
const WEEKDAY_NAMES=['','lunes','martes','miércoles','jueves','viernes','sábado','domingo'];
const REPEAT_LABELS:Record<string,string>={daily:'cada día',weekdays:'de lunes a viernes',weekly:'cada semana',monthly:'cada mes'};
function repeatLabel(reminder:Row):string{
  const days:number[]=reminder.repeat==='weekly'?reminder.repeat_weekdays??[]:[];
  if(!days.length)return REPEAT_LABELS[reminder.repeat]??reminder.repeat;
  const names=days.map(day=>WEEKDAY_NAMES[day]);
  return `cada ${names.length===1?names[0]:`${names.slice(0,-1).join(', ')} y ${names.at(-1)}`}`;
}
const pad2=(n:number)=>String(n).padStart(2,'0');
const addDays=(date:string,days:number)=>new Date(Date.parse(`${date}T12:00:00Z`)+days*DAY_MS).toISOString().slice(0,10);
const mondayOf=(date:string)=>addDays(date,1-isoWeekday(date));
const shortDay=(date:string)=>new Intl.DateTimeFormat('es-ES',{weekday:'short',day:'numeric',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
const longDay=(date:string)=>new Intl.DateTimeFormat('es-ES',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
const timeOf=(v:string)=>new Intl.DateTimeFormat('es-ES',{timeStyle:'short',timeZone:'Europe/Madrid'}).format(new Date(v));

/** Siguiente vez de un recordatorio que se repite, con las mismas reglas que el servidor (reminders.ts). */
function nextRepeat(date:string,repeat:string,monthDay:number,weekdays:number[]|null):string{
  if(repeat==='daily')return addDays(date,1);
  if(repeat==='weekly'&&weekdays?.length){let next=addDays(date,1);while(!weekdays.includes(isoWeekday(next)))next=addDays(next,1);return next}
  if(repeat==='weekly')return addDays(date,7);
  if(repeat==='weekdays'){let next=addDays(date,1);while(isoWeekday(next)>5)next=addDays(next,1);return next}
  const [year,month]=date.split('-').map(Number),nextYear=month===12?year+1:year,nextMonth=month%12+1;
  return `${nextYear}-${pad2(nextMonth)}-${pad2(Math.min(monthDay,new Date(Date.UTC(nextYear,nextMonth,0)).getUTCDate()))}`;
}
/** Días entre `from` y `to` en los que salta un recordatorio, contando sus repeticiones. */
function reminderDates(reminder:Row,from:string,to:string):string[]{
  const first=madridDateOf(reminder.remind_at),dates:string[]=[];
  if(!reminder.repeat)return first>=from&&first<=to?[first]:[];
  for(let date=first,count=0;date<=to&&count<400;date=nextRepeat(date,reminder.repeat,Number(first.slice(8)),reminder.repeat_weekdays??null),count++){if(date>=from)dates.push(date)}
  return dates;
}

type HabitStatus='done'|'missed'|'unanswered'|'pending'|'upcoming'|'rest'|'before';
const HABIT_STATUS:Record<HabitStatus,{label:string;mark:string}>={done:{label:'Hecho',mark:'✓'},missed:{label:'No hecho',mark:'✗'},unanswered:{label:'Sin apuntar',mark:'?'},pending:{label:'Pendiente hoy',mark:'·'},upcoming:{label:'Toca',mark:''},rest:{label:'Descanso',mark:''},before:{label:'Aún no existía',mark:''}};
/** Los días de descanso no cuentan ni como fallo ni para la racha. */
function habitStatus(habit:Row,checks:Row[],date:string,today:string):HabitStatus{
  if(habit.created_at&&date<madridDateOf(habit.created_at))return 'before';
  if(!(habit.scheduled_days??ALL_DAYS).includes(isoWeekday(date)))return 'rest';
  if(date>today)return 'upcoming';
  const check=checks.find(c=>c.habit_id===habit.id&&c.date===date);
  if(check)return check.done?'done':'missed';
  return date===today?'pending':'unanswered';
}
/** Racha actual (como en el servidor: hoy cuenta si ya está apuntado), mejor racha y % de las últimas 4 semanas. */
function habitStats(habit:Row,checks:Row[],today:string){
  const statusOf=(date:string)=>habitStatus(habit,checks,date,today);
  let current=0;
  for(let date=statusOf(today)==='done'||statusOf(today)==='missed'?today:addDays(today,-1),i=0;i<366;date=addDays(date,-1),i++){
    const status=statusOf(date);if(status==='rest')continue;if(status!=='done')break;current++;
  }
  let best=0,run=0,done=0,counted=0;
  for(let date=addDays(today,-119);date<=today;date=addDays(date,1)){
    const status=statusOf(date);if(status==='rest'||status==='before'||status==='pending')continue;
    run=status==='done'?run+1:0;best=Math.max(best,run);
    if(date>addDays(today,-28)){counted++;if(status==='done')done++}
  }
  return {current,best,percent:counted?Math.round(done/counted*100):null};
}

function HabitsSection({habits,checks,action}:{habits:Row[];checks:Row[];action:(resource:string,method:string,payload?:object,params?:Record<string,string>,done?:string)=>Promise<boolean>}) {
  const today=todayInMadrid(),thisMonday=mondayOf(today),oldest=addDays(today,-120);
  const weeks=[0,1,2,3].map(n=>addDays(thisMonday,-7*n));
  const weekName=(n:number)=>n===0?'Esta semana':n===1?'Semana pasada':`Hace ${n} semanas`;
  function toggleDay(habit:Row,day:number){
    const days:number[]=habit.scheduled_days??ALL_DAYS,next=days.includes(day)?days.filter(d=>d!==day):[...days,day].sort();
    if(next.length)void action('habits','POST',{id:habit.id,scheduled_days:next},undefined,'Días guardados.');
  }
  // La hora y el aviso van siempre juntos: el servidor no acepta el aviso previo sin hora ni antes de las 00:30.
  function saveTime(habit:Row,askTime:string,isAdvanceWanted:boolean){
    const canAdvance=askTime>='00:30';
    void action('habits','POST',{id:habit.id,ask_time:askTime||null,advance_reminder:isAdvanceWanted&&canAdvance},undefined,'Hora guardada.');
  }
  return <Card title="Mis hábitos" aside={<span className="count">{habits.length} hábitos</span>}>
    <InlineForm label="Crear hábito" placeholder="Por ejemplo: leer 20 minutos…" onSubmit={name=>action('habits','POST',{name},undefined,'Hábito creado.')}/>
    <p className="habit-legend" aria-hidden="true">{(['done','missed','unanswered','rest'] as HabitStatus[]).map(status=><span key={status}><span className={`habit-cell ${status}`}>{HABIT_STATUS[status].mark}</span> {HABIT_STATUS[status].label}</span>)}</p>
    {habits.map(habit=>{const stats=habitStats(habit,checks,today),days:number[]=habit.scheduled_days??ALL_DAYS;return <article className="habit-block" key={habit.id} aria-label={habit.name}>
      <div className="habit-head"><span className="row-symbol warm"><Emoji>🔥</Emoji></span><div className="row-main"><strong>{habit.name}</strong><small>Racha: {stats.current} {stats.current===1?'día':'días'} · Mejor: {stats.best} · Últimas 4 semanas: {stats.percent===null?'—':`${stats.percent} %`}</small></div><button className="delete icon-button" aria-label={`Eliminar hábito ${habit.name}`} onClick={()=>{if(window.confirm(`¿Eliminar «${habit.name}» y todo su historial?`))void action('habits','DELETE',undefined,{id:String(habit.id)},'Hábito eliminado.')}}><Trash2 size={17}/></button></div>
      <div className="habit-days" role="group" aria-label={`Días en que toca ${habit.name}`}>{DAY_INITIALS.map((initial,i)=><button key={initial} className={days.includes(i+1)?'selected':''} aria-pressed={days.includes(i+1)} disabled={days.length===1&&days.includes(i+1)} title={days.length===1&&days.includes(i+1)?'Tiene que tocar al menos un día':undefined} onClick={()=>toggleDay(habit,i+1)}><span aria-hidden="true">{initial}</span><span className="sr-only">{['lunes','martes','miércoles','jueves','viernes','sábado','domingo'][i]}</span></button>)}</div>
      <div className="habit-time"><label>Hora de la pregunta <input type="time" defaultValue={habit.ask_time?.slice(0,5)??''} onBlur={e=>{const askTime=e.currentTarget.value;if(askTime!==(habit.ask_time?.slice(0,5)??''))saveTime(habit,askTime,Boolean(habit.advance_reminder))}}/></label><small>{habit.ask_time?'':'Sin hora: te pregunto a las 21:00.'}</small>
        <label className="habit-advance"><input type="checkbox" checked={Boolean(habit.advance_reminder)} disabled={!habit.ask_time||habit.ask_time.slice(0,5)<'00:30'} onChange={e=>saveTime(habit,habit.ask_time.slice(0,5),e.currentTarget.checked)}/> Avisarme 30 minutos antes</label></div>
      {weeks.map((monday,n)=><div className="habit-week" key={monday}><span className="habit-week-name">{weekName(n)}</span><div className="habit-cells">{Array.from({length:7},(_,i)=>{const date=addDays(monday,i),status=habitStatus(habit,checks,date,today),canMark=date<=today&&date>=oldest&&status!=='rest'&&status!=='before';const label=`${longDay(date)}: ${HABIT_STATUS[status].label}`;
        return canMark?<button key={date} className={`habit-cell ${status}`} aria-label={`${label}. Pulsa para marcar como ${status==='done'?'no hecho':'hecho'}`} title={label} onClick={()=>void action('habit_checks','POST',{habit_id:habit.id,date,done:status!=='done'},undefined,status==='done'?'Marcado como no hecho.':'Hábito apuntado. ¡Bien!')}>{HABIT_STATUS[status].mark}</button>:<span key={date} className={`habit-cell ${status}`} role="img" aria-label={label} title={label}>{HABIT_STATUS[status].mark}</span>})}</div></div>)}
    </article>})}
    {!habits.length&&<Empty>Empieza con un hábito pequeño que quieras mantener.</Empty>}
  </Card>;
}

type AgendaItem={kind:'special'|'event'|'reminder'|'birthday'|'habit';title:string;time:string|null;status?:HabitStatus};
const AGENDA_KINDS={special:{label:'Día señalado',emoji:'🎉'},event:{label:'Evento',emoji:'📅'},reminder:{label:'Recordatorio',emoji:'🔔'},birthday:{label:'Cumpleaños',emoji:'🎂'},habit:{label:'Hábito',emoji:'🔥'}};
const monthTitle=(date:string)=>{const name=new Intl.DateTimeFormat('es-ES',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));return name.charAt(0).toUpperCase()+name.slice(1)};

function AgendaDay({items}:{items:AgendaItem[]}){
  if(!items.length)return <p className="today-empty">Nada este día.</p>;
  return <ul className="agenda-items">{items.map((item,i)=>{const {label,emoji}=AGENDA_KINDS[item.kind];return <li key={i} className={`agenda-item ${item.kind} ${item.status??''}`}><Emoji>{emoji}</Emoji><span className="sr-only">{label}:</span>{item.time&&<strong>{item.time}</strong>}<span className="agenda-title">{item.title}</span>{item.status&&<small>{HABIT_STATUS[item.status].label}</small>}</li>})}</ul>;
}

/** Festivos y días señalados, eventos de Google, recordatorios (con sus repeticiones), cumpleaños y hábitos de cada día, por semanas o por meses. */
function AgendaSection({token,reminders,birthdays,habits,checks,calendar,saveEvent,goToSettings}:{token:string;reminders:Row[];birthdays:Row[];habits:Row[];checks:Row[];calendar?:Row;saveEvent:(data:object)=>Promise<boolean>;goToSettings:()=>void}) {
  const today=todayInMadrid();
  const [view,setView]=useState<'week'|'month'>('week'),[anchor,setAnchor]=useState(today),[selected,setSelected]=useState(today);
  const [eventsByMonth,setEventsByMonth]=useState<Record<string,Row[]>>({}),[problem,setProblem]=useState('');
  const from=view==='week'?mondayOf(anchor):mondayOf(anchor.slice(0,7)+'-01');
  const firstOfMonth=(date:string,step=0)=>{const [year,month]=date.split('-').map(Number);return new Date(Date.UTC(year,month-1+step,1)).toISOString().slice(0,10)};
  const lastOfMonth=addDays(firstOfMonth(anchor,1),-1);
  const to=view==='week'?addDays(from,6):addDays(mondayOf(lastOfMonth),6);
  const days=useMemo(()=>{const list:string[]=[];for(let d=from;d<=to;d=addDays(d,1))list.push(d);return list},[from,to]);
  const months=[...new Set(days.map(d=>d.slice(0,7)))].join(',');
  const isConnected=!!calendar?.connected&&!calendar?.problem;
  // Al guardar un evento el panel recarga el calendario: entonces se vuelven a pedir los meses.
  useEffect(()=>setEventsByMonth({}),[calendar]);
  useEffect(()=>{
    if(!isConnected)return;
    for(const month of months.split(',').filter(m=>!(m in eventsByMonth))){
      api('calendar',token,'GET',undefined,{month}).then(r=>setEventsByMonth(current=>({...current,[month]:r.events??[]}))).catch(e=>setProblem(e instanceof Error?e.message:'No se pudieron cargar los eventos.'));
    }
  },[months,isConnected,token,eventsByMonth]);
  const itemsByDay=useMemo(()=>{
    const byDay:Record<string,AgendaItem[]>=Object.fromEntries(days.map(d=>[d,[]]));
    for(const e of Object.values(eventsByMonth).flat()){const date=e.date??madridDateOf(e.start);byDay[date]?.push({kind:e.isSpecialDay?'special':'event',title:e.title,time:e.start?timeOf(e.start):null})}
    for(const r of reminders)for(const date of reminderDates(r,from,to))byDay[date]?.push({kind:'reminder',title:r.text,time:timeOf(r.remind_at)});
    for(const d of days){for(const b of birthdays)if(Number(d.slice(5,7))===b.month&&Number(d.slice(8))===b.day)byDay[d].push({kind:'birthday',title:b.name,time:null});
      for(const h of habits){const status=habitStatus(h,checks,d,today);if(status!=='rest'&&status!=='before')byDay[d].push({kind:'habit',title:h.name,time:h.ask_time?.slice(0,5)??null,status})}
      byDay[d].sort((a,b)=>(a.kind==='habit'?1:0)-(b.kind==='habit'?1:0)||(a.time??'').localeCompare(b.time??''))}
    return byDay;
  },[days,eventsByMonth,reminders,birthdays,habits,checks,from,to,today]);
  function move(step:number){
    if(view==='week'){setAnchor(addDays(anchor,7*step));return}
    const month=firstOfMonth(anchor,step);setAnchor(month);setSelected(month.slice(0,7)===today.slice(0,7)?today:month);
  }
  const title=view==='week'?weekRangeTitle(from,to,today):monthTitle(anchor);
  return <>
    {problem&&<div className="alert" role="alert"><AlertCircle size={18}/><span>{problem}</span></div>}
    <Card title="Agenda" aside={<div className="segmented" role="group" aria-label="Vista"><button className={view==='week'?'selected':''} aria-pressed={view==='week'} onClick={()=>setView('week')}>Semana</button><button className={view==='month'?'selected':''} aria-pressed={view==='month'} onClick={()=>setView('month')}>Mes</button></div>}>
      <div className="agenda-toolbar"><button className="icon-button" aria-label={view==='week'?'Semana anterior':'Mes anterior'} onClick={()=>move(-1)}><ChevronLeft size={18}/></button><h3 aria-live="polite">{title}</h3><button className="icon-button" aria-label={view==='week'?'Semana siguiente':'Mes siguiente'} onClick={()=>move(1)}><ChevronRight size={18}/></button><button className="secondary" onClick={()=>{setAnchor(today);setSelected(today)}}>Hoy</button></div>
      <p className="agenda-legend">{(Object.keys(AGENDA_KINDS) as AgendaItem['kind'][]).map(kind=>{const {label,emoji}=AGENDA_KINDS[kind];return <span key={kind} className={`agenda-key ${kind}`}><Emoji>{emoji}</Emoji> {label}</span>})}{calendar?.problem?<span className="today-empty">{calendar.problem} <button className="text-link" onClick={goToSettings}>Ir a Ajustes</button></span>:!isConnected&&<span className="today-empty">Sin eventos: <button className="text-link" onClick={goToSettings}>conecta Google en Ajustes</button>.</span>}</p>
      {view==='week'?<div className="agenda-week">{days.map(d=><section key={d} className={`agenda-day ${d===today?'is-today':''}`} aria-label={longDay(d)}><h4>{shortDay(d)}{d===today&&<span className="today-tag">Hoy</span>}</h4><AgendaDay items={itemsByDay[d]}/></section>)}</div>
      :<><div className="agenda-month" role="grid" aria-label={monthTitle(anchor)}>{DAY_INITIALS.map(d=><span key={d} className="agenda-weekday" aria-hidden="true">{d}</span>)}{days.map(d=>{const items=itemsByDay[d],isOtherMonth=d.slice(0,7)!==anchor.slice(0,7);return <button key={d} role="gridcell" className={`agenda-cell ${isOtherMonth?'other-month':''} ${d===today?'is-today':''} ${d===selected?'is-selected':''}`} aria-label={`${longDay(d)}: ${items.length?`${items.length} cosas`:'nada'}`} aria-selected={d===selected} onClick={()=>setSelected(d)}><span className="agenda-number">{Number(d.slice(8))}</span><span className="agenda-dots" aria-hidden="true">{items.slice(0,4).map((item,i)=><i key={i} className={item.kind}/>)}</span><span className="agenda-chips" aria-hidden="true">{items.slice(0,3).map((item,i)=><span key={i} className={`agenda-chip ${item.kind}`}>{item.title}</span>)}{items.length>3&&<span className="agenda-more">+{items.length-3}</span>}</span></button>})}</div>
        <div className="agenda-detail"><h4>{longDay(selected)}</h4><AgendaDay items={itemsByDay[selected]??[]}/></div></>}
    </Card>
    {isConnected&&<Card title="Nuevo evento en Google Calendar"><EventForm save={saveEvent}/></Card>}
  </>;
}

// Formato de la fecha de los titulares.
function timeAgo(v:string|null):string{
  if(!v)return '';const minutes=Math.max(1,Math.round((Date.now()-Date.parse(v))/60000));
  if(minutes<60)return `hace ${minutes} min`;const hours=Math.round(minutes/60);if(hours<24)return `hace ${hours} h`;
  const days=Math.round(hours/24);return days===1?'ayer':`hace ${days} días`;
}

/** La noticia de IA y tecnología que cuentan más medios. Es un extra: si falla no se enseña nada (queda en la consola). */
function TopStory({token,onMore}:{token:string;onMore:()=>void}) {
  const [story,setStory]=useState<Row|null>(null);
  useEffect(()=>{api('top_story',token).then(setStory).catch(e=>console.error('No se pudo cargar la noticia principal',e))},[token]);
  if(!story?.url)return null;
  return <section className="card top-story" aria-labelledby="top-story-title"><h2 id="top-story-title"><Emoji>📰</Emoji> Lo más importante en IA y tecnología</h2><a href={story.url} target="_blank" rel="noopener noreferrer">{story.title}</a>{story.summary&&<p>{story.summary}</p>}<div className="top-story-foot"><small>{story.source} · {timeAgo(story.publishedAt)}</small><button className="text-link" onClick={onMore}>Más noticias →</button></div></section>;
}

function NewsSection({token}:{token:string}) {
  const [topics,setTopics]=useState<Row[]>([]),[topic,setTopic]=useState('ia'),[items,setItems]=useState<Row[]|null>(null),[problem,setProblem]=useState('');
  useEffect(()=>{api('news_topics',token).then(setTopics).catch(e=>setProblem(e instanceof Error?e.message:'No se pudieron cargar los temas.'))},[token]);
  const load=useCallback(()=>{setItems(null);setProblem('');api('news',token,'GET',undefined,{topic,limit:'20'}).then(setItems).catch(e=>{setItems([]);setProblem(e instanceof Error?e.message:'No se pudieron cargar las noticias.')})},[token,topic]);
  useEffect(()=>{load()},[load]);
  return <>
    <div className="news-topics" role="group" aria-label="Temas">{topics.map(t=><button key={t.id} className={topic===t.id?'selected':''} aria-pressed={topic===t.id} onClick={()=>setTopic(t.id)}>{t.label}</button>)}</div>
    {problem&&<div className="alert" role="alert"><AlertCircle size={18}/><span>{problem}</span><button className="retry" onClick={load}>Reintentar</button></div>}
    <Card title={topics.find(t=>t.id===topic)?.label??'Noticias'}>
      {items===null?<Loading text="Cargando titulares…"/>:items.length?<ul className="news-list">{items.map(n=><li key={n.url}><a href={n.url} target="_blank" rel="noopener noreferrer">{n.title}</a><small>{n.source}{n.publishedAt?` · ${timeAgo(n.publishedAt)}`:''}</small>{n.summary&&<p>{n.summary}</p>}</li>)}</ul>:!problem&&<Empty>No hay titulares recientes de este tema. Prueba con otro.</Empty>}
    </Card>
  </>;
}

/** Buscar gastos e ingresos por texto, categoría y fechas. Los filtros los aplica el servidor, sin límite de periodo. */
function MovementSearch({token}:{token:string}) {
  const today=todayInMadrid();
  const [visibleCount,setVisibleCount]=useState(10);
  const [text,setText]=useState(''),[category,setCategory]=useState(''),[from,setFrom]=useState(()=>periodStart(90)),[to,setTo]=useState(today);
  const [categories,setCategories]=useState<string[]>([]),[results,setResults]=useState<{items:Row[];totals:Row}|null>(null),[busy,setBusy]=useState(false),[problem,setProblem]=useState(''),[saved,setSaved]=useState('');
  useEffect(()=>{api('expense_categories',token).then(setCategories).catch(e=>setProblem(e instanceof Error?e.message:'No se pudieron cargar las categorías.'))},[token]);
  const search=useCallback(async()=>{
    setBusy(true);setProblem('');
    try{setResults(await api('movements',token,'GET',undefined,{q:text,category,from,to}));setVisibleCount(10)}
    catch(e){setProblem(e instanceof Error?e.message:'No se pudo buscar.')}
    finally{setBusy(false)}
  },[token,text,category,from,to]);
  // El servidor cambia la categoría de ese gasto y la recuerda para su comercio: los próximos que lleguen del banco la llevarán.
  const changeCategory=useCallback(async(row:Row,category:string)=>{
    setProblem('');setSaved('');
    try{await api('expense_category',token,'POST',{id:row.id,category});setSaved(`Categoría guardada: «${row.description}» pasa a ${category}. La usaré en los próximos gastos de ese comercio.`);await search()}
    catch(e){setProblem(e instanceof Error?e.message:'No se pudo cambiar la categoría.')}
  },[token,search]);
  // La primera vez enseña los últimos 90 días; después, solo al pulsar Buscar (los filtros se quedan si falla).
  useEffect(()=>{void search()},[token]);
  // Los totales los calcula el servidor sobre todo el periodo: la lista solo trae los 300 más recientes.
  const items=results?.items??[],spent=results?.totals.spent??0,earned=results?.totals.earned??0,movementCount=(results?.totals.expense_count??0)+(results?.totals.income_count??0);
  const hasFilters=text||category||from!==periodStart(90)||to!==today;
  return <Card title="Movimientos">
    <form className="stack-form" onSubmit={e=>{e.preventDefault();void search()}} role="search" aria-label="Buscar movimientos">
      <div className="form-row"><label>Texto<input value={text} onChange={e=>setText(e.target.value)} maxLength={100} placeholder="Mercadona, Bizum, Netflix…"/></label>
        <label>Categoría<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">Todas</option><option>Ingresos</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label></div>
      <div className="form-row"><label>Desde<input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)} required/></label><label>Hasta<input type="date" value={to} min={from} max={today} onChange={e=>setTo(e.target.value)} required/></label>
        <button className="primary" type="submit" disabled={busy}><Search size={16}/> {busy?'Buscando…':'Buscar'}</button>
        {hasFilters&&<button className="secondary" type="button" onClick={()=>{setText('');setCategory('');setFrom(periodStart(90));setTo(today)}}>Quitar filtros</button>}</div>
    </form>
    {problem&&<div className="alert" role="alert"><AlertCircle size={18}/><span>{problem}</span><button className="retry" onClick={()=>void search()}>Reintentar</button></div>}
    {saved&&<p className="form-hint" role="status">{saved}</p>}
    {results===null?<Empty>{busy?'Buscando…':'Elige los filtros y pulsa Buscar.'}</Empty>:<>
      <p className="search-summary" role="status"><strong>{movementCount===1?'1 movimiento':`${movementCount} movimientos`}</strong> · Gastos {euro(spent)} · Ingresos <span className="positive">{euro(earned)}</span> · Balance <span className={earned-spent>=0?'positive':'negative'}>{euro(earned-spent)}</span>{movementCount>items.length&&` · Los totales cuentan todos; la lista enseña los ${items.length} más recientes: acota las fechas para ver el resto.`}</p>
      {items.length?<div className="table-wrap" tabIndex={0} role="region" aria-label="Resultados (desliza para ver todas las columnas)"><table className="movements-table"><thead><tr><th>Fecha</th><th>Concepto</th><th>Categoría</th><th>Importe</th></tr></thead><tbody>{items.slice(0,visibleCount).map(r=><tr key={`${r.kind}-${r.id}`}><td>{dayMonthYear(r.booking_date)}</td><td>{r.description}</td><td>{r.kind==='expense'?<select value={r.category} aria-label={`Categoría de ${r.description}`} onChange={e=>void changeCategory(r,e.target.value)}>{(categories.includes(r.category)?categories:[r.category,...categories]).map(c=><option key={c}>{c}</option>)}</select>:r.category}</td><td className={r.kind==='income'?'positive':''}>{r.kind==='income'?'+':'−'}{euro(r.amount)}</td></tr>)}</tbody></table></div>
      :<Empty>No hay movimientos con esos filtros. Prueba a ampliar las fechas o a quitar la categoría.</Empty>}
      {items.length>visibleCount&&<button className="secondary" onClick={()=>setVisibleCount(n=>n+10)}>Ver más movimientos · {Math.min(visibleCount,items.length)} de {items.length}</button>}
    </>}
  </Card>;
}

/** Estado de un presupuesto en palabras, para no depender solo del color de la barra. */
function budgetState(spent:number,limit:number):{level:'ok'|'near'|'over';text:string}{
  const percent=Math.round(spent/limit*100);
  if(spent>limit)return {level:'over',text:`Superado en ${euro(spent-limit)} (${percent} %)`};
  if(percent>=80)return {level:'near',text:`Al ${percent} %: cerca del límite, te quedan ${euro(limit-spent)}`};
  return {level:'ok',text:`Te quedan ${euro(limit-spent)} (${percent} %)`};
}

type SearchTarget={section:Section;label:string;detail:string;Icon:typeof Bell};
/** Busca en recordatorios, eventos, hábitos, compra y movimientos. Al elegir un resultado lleva a su sección. */
function SearchDialog({token,onClose,goTo}:{token:string;onClose:()=>void;goTo:(section:Section)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null),[text,setText]=useState(''),[results,setResults]=useState<Row|null>(null),[busy,setBusy]=useState(false),[problem,setProblem]=useState('');
  // showModal lleva el foco al primer botón (Cerrar): se pasa al campo para poder escribir sin más.
  useEffect(()=>{dialog.current?.showModal();input.current?.focus()},[]);
  useEffect(()=>{
    const query=text.trim();if(query.length<2){setResults(null);setProblem('');return}
    // Espera a que se deje de escribir para no buscar con cada letra.
    let active=true;setResults(null);
    const timer=setTimeout(()=>{setBusy(true);setProblem('');api('search',token,'GET',undefined,{q:query}).then(r=>{if(active)setResults(r)}).catch(e=>{if(active)setProblem(e instanceof Error?e.message:'No se pudo buscar.')}).finally(()=>{if(active)setBusy(false)})},300);
    return ()=>{active=false;clearTimeout(timer)};
  },[text,token]);
  const groups:{title:string;items:SearchTarget[]}[]=results?[
    {title:'Recordatorios',items:results.reminders.map((r:Row)=>({section:'reminders',label:r.text,detail:dateTime(r.remind_at),Icon:Bell}))},
    {title:'Eventos',items:results.events.map((e:Row)=>({section:'calendar',label:e.title,detail:e.start?dateTime(e.start):`${e.date} · Todo el día`,Icon:CalendarDays}))},
    {title:'Cumpleaños',items:(results.birthdays??[]).map((b:Row)=>({section:'birthdays',label:b.name,detail:`${b.day} de ${new Intl.DateTimeFormat('es-ES',{month:'long'}).format(new Date(2024,b.month-1,1))}`,Icon:Cake}))},
    {title:'Hábitos',items:results.habits.map((h:Row)=>({section:'habits',label:h.name,detail:'Hábito',Icon:Flame}))},
    {title:'Lista de la compra',items:results.shopping.map((i:Row)=>({section:'shopping_items',label:i.text,detail:'Por comprar',Icon:ShoppingBasket}))},
    {title:'Notas',items:(results.notes??[]).map((n:Row)=>({section:'notes',label:n.text,detail:dateTime(n.created_at),Icon:FileText}))},
    {title:'Movimientos',items:results.movements.map((m:Row)=>({section:'finances',label:m.description,detail:`${m.booking_date} · ${m.kind==='income'?'+':'−'}${euro(m.amount)} · ${m.category}`,Icon:Wallet}))},
  ].filter(g=>g.items.length):[];
  return <dialog ref={dialog} className="add-dialog search-dialog" aria-labelledby="search-title" onClose={onClose}>
    <div className="card-heading"><h2 id="search-title">Buscar</h2><button className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18}/></button></div>
    <label className="sr-only" htmlFor="global-search">Buscar en tu panel</label>
    <input ref={input} id="global-search" className="search-input" type="search" value={text} onChange={e=>setText(e.target.value)} placeholder="Recordatorios, notas, eventos, hábitos, movimientos…" autoComplete="off"/>
    <div aria-live="polite">
      {problem&&<p className="error" role="alert">{problem}</p>}
      {results?.eventsProblem&&<p className="form-hint">{results.eventsProblem}</p>}
      {text.trim().length<2?<p className="form-hint">Escribe al menos dos letras.</p>:busy&&!results?<p className="form-hint">Buscando…</p>:results&&!groups.length?<p className="form-hint">Sin resultados para «{text.trim()}».</p>:null}
      {groups.map(g=><section key={g.title} className="search-group"><h3>{g.title}</h3>{g.items.map((item,i)=><button key={i} className="search-result" onClick={()=>goTo(item.section)}><item.Icon size={16} aria-hidden="true"/><span><strong>{item.label}</strong><small>{item.detail}</small></span></button>)}</section>)}
    </div>
  </dialog>;
}

type MarketKind='stock'|'crypto'|'currency';
const MARKET_GROUPS:{kind:MarketKind;title:string;add:string;placeholder:string}[]=[
  {kind:'stock',title:'Índices y empresas',add:'Empresa o índice',placeholder:'AMD, Netflix, S&P 500…'},
  {kind:'crypto',title:'Criptomonedas',add:'Criptomoneda',placeholder:'Cardano, Polkadot…'},
  {kind:'currency',title:'Divisas (frente al euro)',add:'Divisa',placeholder:'Código de 3 letras: JPY, MXN…'},
];
/** Igual que formatPrice en el servidor (markets.ts). */
function marketPrice(q:Row):string{
  if(q.kind==='currency')return `1 € = ${q.price.toLocaleString('es-ES',{maximumFractionDigits:4})} ${q.currency}`;
  if(String(q.symbol).startsWith('^'))return q.price.toLocaleString('es-ES',{maximumFractionDigits:2});
  return new Intl.NumberFormat('es-ES',{style:'currency',currency:q.currency}).format(q.price);
}
/** El cambio con signo y flecha, no solo con color. */
function MarketChange({value}:{value:number|null}){
  if(value===null)return <small className="market-change">—</small>;
  const isUp=value>0,isDown=value<0;
  return <small className={`market-change ${isUp?'up':isDown?'down':''}`}>{isUp?'▲ +':isDown?'▼ −':''}{Math.abs(value).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})} %</small>;
}

type Departure={line:string;destination:string;at:string;isScheduled:boolean};
type TransitStop={name:string;label:string;departures:Departure[]};
// Horarios oficiales del CRTM (copiados de redtransporte.com): distinguen días y épocas mejor que el GTFS.
const OFFICIAL_TIMETABLES:Record<string,{src:string;alt:string}[]>={
  '627':[{src:'/horarios/627-desde-moncloa.jpg',alt:'Horario oficial del 627 desde Moncloa hacia Villanueva de la Cañada y Brunete'},{src:'/horarios/627-desde-brunete.jpg',alt:'Horario oficial del 627 desde Brunete hacia Moncloa'}],
  N907:[{src:'/horarios/n907-desde-moncloa.jpg',alt:'Horario oficial del N907 desde Moncloa (calle Princesa) hacia Brunete'},{src:'/horarios/n907-desde-brunete.jpg',alt:'Horario oficial del N907 desde Brunete hacia Moncloa'}],
};
const busTime=(iso:string)=>new Intl.DateTimeFormat('es-ES',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'}).format(new Date(iso));
/** La palabra la elige el servidor por fecha, así el panel y el chat dicen la misma. */
function WordSection({token}:{token:string}) {
  const [word,setWord]=useState<Row|null>(null),[problem,setProblem]=useState('');
  const load=useCallback(()=>{setWord(null);setProblem('');api('word_of_day',token).then(setWord).catch(e=>setProblem(e instanceof Error?e.message:'No se pudo cargar la palabra del día.'))},[token]);
  useEffect(()=>{load()},[load]);
  if(problem)return <div className="alert" role="alert"><AlertCircle size={18}/><span>{problem}</span><button className="retry" onClick={load}>Reintentar</button></div>;
  if(!word)return <Card title="Palabra del día"><Loading text="Buscando la palabra de hoy…"/></Card>;
  return <section className="card word-card" aria-labelledby="word-title"><div className="card-heading"><h2 id="word-title">Palabra de hoy</h2></div><p className="word-term">{word.word}</p><p className="word-meaning">{word.meaning}</p><p className="word-example"><span>Ejemplo</span> {word.example}</p></section>;
}

function TransitSection({token}:{token:string}) {
  const [data,setData]=useState<{stops:TransitStop[]}|null>(null),[problem,setProblem]=useState(''),[loading,setLoading]=useState(false),[line,setLine]=useState('627');
  const load=useCallback(async()=>{setLoading(true);setProblem('');try{setData(await api('transit',token))}catch(e){setProblem(e instanceof Error?e.message:'No se pudieron cargar los autobuses.')}finally{setLoading(false)}},[token]);
  useEffect(()=>{void load()},[load]);
  if(problem)return <div className="alert" role="alert"><AlertCircle size={18}/><span>{problem}</span><button className="retry" onClick={()=>void load()}>Reintentar</button></div>;
  if(!data)return <Card title="Próximos buses"><Loading text="Cargando…"/></Card>;
  if(!data.stops.length)return <Card title="Próximos buses"><Empty>No tienes paradas de interurbanos guardadas. Díselo al chat, por ejemplo «la de Moncloa es la 06002 del interurbano».</Empty></Card>;
  const minutesLeft=(iso:string)=>Math.round((Date.parse(iso)-Date.now())/60000);
  return <>
    <Card title="Próximos buses" aside={<button className="icon-button" onClick={()=>void load()} disabled={loading} aria-label="Actualizar próximos buses"><RefreshCw size={17} className={loading?'spin':''}/></button>}>
      <div className="transit-stops">{data.stops.map(stop=><div key={stop.name} className="transit-stop"><h3>{stop.label}</h3>{stop.departures.length?stop.departures.map((d,i)=><div className="list-row" key={i}><span className={`line-badge ${d.line.startsWith('N')?'night':''}`}>{d.line}</span><span className="row-main"><strong>{busTime(d.at)}{minutesLeft(d.at)<60&&<> · {minutesLeft(d.at)<1?'llegando':`en ${minutesLeft(d.at)} min`}</>}</strong><small>→ {d.destination}</small></span><span className={`transit-source ${d.isScheduled?'':'live'}`}>{d.isScheduled?'Horario':'Tiempo real'}</span></div>):<Empty>No hay próximos pasos.</Empty>}</div>)}</div>
    </Card>
    <Card title="Horarios oficiales" aside={<div className="segmented transit-days" role="group" aria-label="Línea">{Object.keys(OFFICIAL_TIMETABLES).map(name=><button key={name} className={name===line?'active':''} aria-pressed={name===line} onClick={()=>setLine(name)}>{name}</button>)}</div>}>
      <div className="timetable-images">{OFFICIAL_TIMETABLES[line].map(image=><a key={image.src} href={image.src} target="_blank" rel="noopener noreferrer"><img src={image.src} alt={image.alt} loading="lazy"/></a>)}</div>
      <p className="form-hint">Horarios oficiales del Consorcio Regional de Transportes de Madrid (vía redtransporte.com). Pulsa una imagen para verla a tamaño completo.</p>
    </Card>
  </>;
}
function MarketsSection({token}:{token:string}) {
  const [data,setData]=useState<Row|null>(null),[problem,setProblem]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const [kind,setKind]=useState<MarketKind>('stock'),[query,setQuery]=useState('');
  const load=useCallback(async()=>{setProblem('');try{setData(await api('markets',token))}catch(e){setProblem(e instanceof Error?e.message:'No se pudieron cargar los mercados.')}},[token]);
  useEffect(()=>{void load()},[load]);
  async function change(work:()=>Promise<string>){
    setBusy(true);setProblem('');setNotice('');
    try{setNotice(await work());await load()}catch(e){setProblem(e instanceof Error?e.message:'No se pudo guardar.')}finally{setBusy(false)}
  }
  const follow=(e:FormEvent)=>{e.preventDefault();void change(async()=>{const {asset}=await api('market_watchlist',token,'POST',{kind,query});setQuery('');return `Ahora sigues ${asset.label} (${asset.symbol}).`})};
  const quotes:Row[]=data?.quotes??[],assets:Row[]=data?.assets??[];
  return <>
    {problem&&<div className="alert" role="alert"><AlertCircle size={18}/><span>{problem}</span><button className="retry" onClick={()=>void load()}>Reintentar</button></div>}
    {notice&&<div className="notice" role="status"><Check size={17}/>{notice}</div>}
    {data?.problems?.map((p:string)=><p key={p} className="form-hint">{p}</p>)}
    {MARKET_GROUPS.map(group=>{const items=assets.filter(a=>a.kind===group.kind);return <Card key={group.kind} title={group.title} aside={<span className="count">{items.length}</span>}>
      {!data?<Loading text="Cargando cotizaciones…"/>:items.length?items.map(asset=>{const q=quotes.find(x=>x.id===asset.id);return <div className="list-row" key={asset.id}><span className="row-main"><strong>{asset.label}</strong><small>{asset.symbol}</small></span><span className="market-price"><strong>{q?marketPrice(q):'Sin datos ahora'}</strong>{q&&<MarketChange value={q.changePercent}/>}</span><button className="delete icon-button" aria-label={`Dejar de seguir ${asset.label}`} disabled={busy} onClick={()=>void change(async()=>{await api('market_watchlist',token,'DELETE',undefined,{id:String(asset.id)});return `Ya no sigues ${asset.label}.`})}><Trash2 size={16}/></button></div>}):<Empty>No sigues nada aquí. Añádelo abajo.</Empty>}
    </Card>})}
    <Card title="Seguir algo más"><form className="stack-form" onSubmit={follow}><div className="form-row">
      <label>Tipo<select value={kind} onChange={e=>setKind(e.target.value as MarketKind)}>{MARKET_GROUPS.map(g=><option key={g.kind} value={g.kind}>{g.add}</option>)}</select></label>
      <label>Nombre o símbolo<input value={query} onChange={e=>setQuery(e.target.value)} required maxLength={60} placeholder={MARKET_GROUPS.find(g=>g.kind===kind)!.placeholder}/></label>
      <button className="primary" type="submit" disabled={busy}><Plus size={16}/> {busy?'Buscando…':'Seguir'}</button></div>
      <p className="form-hint">También desde el chat: «sigue AMD», «deja de seguir Tesla» o «¿cómo va el bitcoin?». Los precios se actualizan cada 5 minutos; las acciones, en horario de bolsa.</p></form></Card>
  </>;
}

/** En Finanzas, las primeras cotizaciones de un vistazo. Es un extra: si falla, no se enseña (queda en la consola). */
function MarketsStrip({token,onMore}:{token:string;onMore:()=>void}) {
  const [quotes,setQuotes]=useState<Row[]>([]);
  useEffect(()=>{api('markets',token).then(r=>setQuotes((r.quotes??[]).slice(0,4))).catch(e=>console.error('No se pudieron cargar los mercados',e))},[token]);
  if(!quotes.length)return null;
  return <aside className="markets-strip" aria-label="Mercados">{quotes.map(q=><span key={q.id}><strong>{q.label}</strong> {marketPrice(q)} <MarketChange value={q.changePercent}/></span>)}<button className="text-link" onClick={onMore}>Ver mercados →</button></aside>;
}

/** Un suceso de un día como hoy. Si falla, no se enseña. */
function CuriosityCard({token}:{token:string}) {
  const [curiosity,setCuriosity]=useState<Row|null>(null);
  useEffect(()=>{api('curiosity',token).then(setCuriosity).catch(e=>console.error('No se pudo cargar la curiosidad del día',e))},[token]);
  if(!curiosity)return null;
  return <section className="card curiosity-card" aria-labelledby="curiosity-title"><div className="card-heading"><h2 id="curiosity-title"><Emoji>💡</Emoji> Un día como hoy, en {curiosity.year}</h2></div><p>{curiosity.text}</p>{curiosity.url&&<a href={curiosity.url} target="_blank" rel="noopener noreferrer">Leer más en Wikipedia →</a>}</section>;
}

/** Ofertas de una condición (nuevo o segunda mano) con su «Ver tienda», que abre el anuncio y no una búsqueda de Google. */
function OfferGroup({title,offers,emptyText,openingKey,onOpen}:{title:string,offers:Row[],emptyText:string,openingKey:string,onOpen:(offer:Row)=>void}) {
  return <section aria-label={title}><h3 className="offer-group-title">{title}</h3>
    {offers.length?<ul className="offer-list">{offers.map((o:Row,i:number)=><li key={o.url}><span className="offer-rank">{i+1}</span><span className="row-main"><strong>{o.title}</strong><small>{o.source}{o.delivery?` · ${o.delivery}`:''}{o.rating?` · ★ ${o.rating}`:''}</small></span><span className="offer-price"><strong>{euro(o.price)}</strong>{o.pageToken?<button type="button" className="offer-link" disabled={openingKey===o.url} onClick={()=>onOpen(o)}>{openingKey===o.url?'Abriendo…':'Ver tienda →'}</button>:<a href={o.url} target="_blank" rel="noopener noreferrer">Ver tienda →</a>}</span></li>)}</ul>:<p className="empty offer-empty">{emptyText}</p>}
  </section>;
}

/** Una oferta vigilada («Nueva: 399 € en PcComponentes»), con la tienda enlazada al anuncio si se conoce. */
function WatchOffer({label,price,source,link}:{label:string,price:number,source:string|null,link:string|null}) {
  return <>{label}: {euro(Number(price))} en {link?<a href={link} target="_blank" rel="noopener noreferrer">{source}</a>:source}</>;
}

/** Comparar precios en tiendas (Google Shopping vía SerpApi) y vigilar productos para que avise cuando bajen. */
function PricesSection({token}:{token:string}) {
  const [query,setQuery]=useState(''),[result,setResult]=useState<Row|null>(null),[watches,setWatches]=useState<Row[]|null>(null);
  const [openingKey,setOpeningKey]=useState('');
  const [watchQuery,setWatchQuery]=useState(''),[maxPrice,setMaxPrice]=useState(''),[busy,setBusy]=useState(''),[problem,setProblem]=useState(''),[notice,setNotice]=useState(''),[watchEdit,setWatchEdit]=useState<number|null>(null);
  const watchRemoval=useUndoQueue(setProblem);
  const loadWatches=useCallback(async()=>{try{setWatches(await api('price_watches',token))}catch(e){setProblem(e instanceof Error?e.message:'No se pudieron cargar los productos vigilados.')}},[token]);
  useEffect(()=>{void loadWatches()},[loadWatches]);
  async function run(task:string,work:()=>Promise<void>){setBusy(task);setProblem('');setNotice('');try{await work()}catch(e){setProblem(e instanceof Error?e.message:'No se pudo completar.')}finally{setBusy('')}}
  /** La pestaña se abre dentro del clic, antes de esperar al servidor: si no, el navegador la bloquearía como ventana emergente. */
  async function openOffer(offer:Row){
    const tab=window.open('','_blank');
    if(!tab){setProblem('El navegador ha bloqueado la pestaña. Permite las ventanas emergentes de este sitio e inténtalo de nuevo.');return}
    tab.opener=null;setOpeningKey(offer.url);setProblem('');
    try{const {url}=await api('price_link',token,'GET',undefined,{token:offer.pageToken,source:offer.source,price:String(offer.price)});tab.location.href=url}
    catch(e){tab.close();setProblem(e instanceof Error?e.message:'No se pudo abrir la tienda.')}
    finally{setOpeningKey('')}
  }
  const search=(e:FormEvent)=>{e.preventDefault();void run('search',async()=>{const found=await api('prices',token,'GET',undefined,{q:query});setResult(found);setWatchQuery(found.query);setWatchEdit(null)})};
  const watch=(e:FormEvent)=>{e.preventDefault();void run('watch',async()=>{const {watch:saved}=await api('price_watches',token,'POST',{query:watchQuery,max_price:maxPrice.replace(',','.')||null});setNotice(`Vigilo «${saved.query}» cada día a las 10:00.`);setMaxPrice('');setWatchQuery('');setWatchEdit(null);await loadWatches()})};
  return <>
    {problem&&<div className="alert" role="alert"><AlertCircle size={18}/><span>{problem}</span></div>}
    {notice&&<div className="notice" role="status"><Check size={17}/>{notice}</div>}
    <Card title="Comparar precios">
      <form className="stack-form" role="search" aria-label="Comparar precios" onSubmit={search}><div className="form-row"><label>Producto<input value={query} onChange={e=>setQuery(e.target.value)} required minLength={2} maxLength={100} placeholder="PS5, AirPods Pro 2, Roomba…"/></label><button className="primary" type="submit" disabled={!!busy}><Search size={16}/> {busy==='search'?'Buscando…':'Comparar'}</button></div>
        <p className="form-hint">Busca en Google Shopping de España. Cada búsqueda gasta una de las 250 gratis del mes, y abrir una tienda, otra.</p></form>
      {result&&<>{result.offers.length?<>
          <OfferGroup title="Nuevo" offers={result.offers.filter((o:Row)=>!o.isSecondHand)} emptyText="Ninguna oferta nueva en esta búsqueda." openingKey={openingKey} onOpen={openOffer}/>
          <OfferGroup title="Segunda mano" offers={result.offers.filter((o:Row)=>o.isSecondHand)} emptyText="Ninguna oferta de segunda mano en esta búsqueda." openingKey={openingKey} onOpen={openOffer}/>
        </>:<Empty>No he encontrado «{result.query}» en sí, solo accesorios u otros productos. Prueba con marca y modelo, por ejemplo «consola PS5 Slim».</Empty>}
        <p className="form-hint">Busqué «{result.searchQuery}» y me quedé solo con el producto (sin juegos ni accesorios), lo nuevo por un lado y lo de segunda mano por otro. «Ver tienda» abre el anuncio de la tienda y gasta otra búsqueda. Quedan {result.left} búsquedas este mes.</p></>}
    </Card>
    <Card title="Vigilar un producto" aside={watches&&<span className="count">{watches.length} de 5</span>}>
      <form className="stack-form" onSubmit={watch}><div className="form-row"><label>Producto<input id="watch-product" disabled={watchEdit!==null} value={watchQuery} onChange={e=>setWatchQuery(e.target.value)} required minLength={2} maxLength={100} placeholder="PS5"/></label><label>Avísame si baja de (€, opcional)<input inputMode="decimal" value={maxPrice} onChange={e=>setMaxPrice(e.target.value)} pattern="[0-9]+([.,][0-9]{1,2})?" placeholder="400"/></label><button className="primary" type="submit" disabled={!!busy}><Tag size={16}/> {busy==='watch'?'Guardando…':watchEdit!==null?'Guardar objetivo':'Vigilar'}</button>{watchEdit!==null&&<button type="button" className="secondary" onClick={()=>{setWatchEdit(null);setWatchQuery('');setMaxPrice('')}}>Cancelar edición</button>}</div>
        <p className="form-hint">Lo miro cada día a las 10:00 y te aviso por Telegram. Sin precio, te aviso si baja un 5 % o más.</p></form>
      {watches===null?<Loading text="Cargando…"/>:watches.length?watches.filter(w=>!watchRemoval.pending.some(p=>p.id===`watch:${w.id}`)).map(w=><div className="list-row" key={w.id}><span className="row-symbol warm"><Emoji>🏷️</Emoji></span><span className="row-main"><strong>{w.query}</strong><span className={`watch-status ${!w.checked_at||Date.now()-Date.parse(w.checked_at)>36*3600000?'is-stale':''}`}>{!w.checked_at?'Sin revisar':Date.now()-Date.parse(w.checked_at)>36*3600000?'Revisión pendiente':'Revisión al día'}</span><small>{w.best_price!=null?(w.new_price!=null||w.used_price!=null?<>{w.new_price!=null&&<WatchOffer label="Nueva" price={w.new_price} source={w.new_source} link={w.new_link}/>}{w.new_price!=null&&w.used_price!=null&&' · '}{w.used_price!=null&&<WatchOffer label="2ª mano" price={w.used_price} source={w.used_source} link={w.used_link}/>}</>:<WatchOffer label="Mejor" price={w.best_price} source={w.best_source} link={w.best_link}/>):'Aún sin revisar'} · {w.max_price!=null?`Aviso por debajo de ${euro(Number(w.max_price))}`:'Aviso si baja un 5 %'}{w.checked_at?` · Revisado ${dateTime(w.checked_at)}`:''}</small></span><button className="icon-button" aria-label={`Editar objetivo de ${w.query}`} onClick={()=>{setWatchEdit(w.id);setWatchQuery(w.query);setMaxPrice(w.max_price==null?'':String(w.max_price));document.getElementById('watch-product')?.closest('form')?.scrollIntoView({block:'center',behavior:'smooth'})}}><Pencil size={16}/></button><button className="delete icon-button" aria-label={`Dejar de vigilar ${w.query}`} disabled={!!busy} onClick={()=>watchRemoval.schedule(`watch:${w.id}`,'Seguimiento pendiente de eliminar',async()=>{await api('price_watches',token,'DELETE',undefined,{id:String(w.id)});setWatches(current=>current?.filter(item=>item.id!==w.id)??null);await loadWatches()})}><Trash2 size={16}/></button></div>):<Empty>No vigilas ningún producto. Compara uno arriba y pulsa Vigilar, o dile al chat «avísame si la PS5 baja de 400 €».</Empty>}
    </Card>
  <UndoTray queue={watchRemoval}/></>;
}

/** Ventana para crear cualquier cosa. Si falla, lo escrito se queda y se puede volver a enviar. */
function AddDialog({type,setType,token,isCalendarConnected,onClose,onSaved,goToSettings}:{type:AddType;setType:(type:AddType)=>void;token:string;isCalendarConnected:boolean;onClose:()=>void;onSaved:(message:string)=>Promise<void>;goToSettings:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null),[problem,setProblem]=useState(''),[categories,setCategories]=useState<string[]>([]);
  // showModal lleva el foco al botón Cerrar: se pasa al primer campo para empezar a escribir.
  useEffect(()=>{dialog.current?.showModal();dialog.current?.querySelector<HTMLElement>('form input, form select')?.focus()},[]);
  useEffect(()=>{if(type==='expense'&&!categories.length)api('expense_categories',token).then(setCategories).catch(e=>setProblem(e instanceof Error?e.message:'No se pudieron cargar las categorías.'))},[type,token,categories.length]);
  async function save(resource:string,payload:object):Promise<boolean>{
    setProblem('');
    try{await api(resource,token,'POST',payload);await onSaved(ADD_DONE[type]);return true}
    catch(e){setProblem(`${e instanceof Error?e.message:'No se ha podido guardar.'} Lo que has escrito sigue aquí: corrígelo o vuelve a enviarlo.`);return false}
  }
  return <dialog ref={dialog} className="add-dialog" aria-labelledby="add-title" onClose={onClose}>
    <div className="card-heading"><h2 id="add-title">Añadir</h2><button className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18}/></button></div>
    <div className="segmented add-types" role="group" aria-label="Qué quieres añadir">{ADD_TYPES.map(t=><button key={t.id} className={type===t.id?'selected':''} aria-pressed={type===t.id} onClick={()=>{setProblem('');setType(t.id)}}>{t.label}</button>)}</div>
    {problem&&<p className="error" role="alert">{problem}</p>}
    {type==='reminder'&&<ReminderForm save={payload=>save('reminders',payload)}/>}
    {(type==='expense'||type==='income')&&<MoneyForm key={type} kind={type} categories={categories} save={payload=>save(type==='expense'?'expenses':'incomes',payload)}/>}
    {type==='event'&&(isCalendarConnected?<EventForm save={payload=>save('calendar',payload)}/>:<div className="empty">Para crear eventos conecta Google en Ajustes.<br/><button className="text-link" onClick={goToSettings}>Ir a Ajustes →</button></div>)}
    {type==='habit'&&<InlineForm label="Crear hábito" placeholder="Por ejemplo: leer 20 minutos…" onSubmit={name=>save('habits',{name})}/>}
  </dialog>;
}

/** Lo de hoy, primero: recordatorios y eventos del día, hábitos sin contestar y atajos para añadir. */
function TodaySummary({data,isLoading,onAdd,answerHabit,goTo}:{data:Record<string,any>;isLoading:boolean;onAdd:(type:AddType)=>void;goTo:(section:Section)=>void;answerHabit:(habitId:number,done:boolean)=>void}) {
  const [clock,setClock]=useState(()=>new Date());
  useEffect(()=>{const timer=setInterval(()=>setClock(new Date()),60000);return ()=>clearInterval(timer)},[]);
  const focus=dayFocus(data,clock),today=focus.date, list=(key:string):Row[]=>Array.isArray(data[key])?data[key]:[];
  const reminders=list('reminders').filter(r=>madridDateOf(r.remind_at)===today);
  const events:Row[]=data.calendar?.connected?data.calendar.events.filter((e:Row)=>e.date===today||(e.start&&madridDateOf(e.start)===today)):[];
  const birthdays=list('birthdays').filter(b=>Number(b.month)===Number(today.slice(5,7))&&Number(b.day)===Number(today.slice(8,10)));
  const answered=new Set(list('habit_checks').filter(c=>c.date===today).map(c=>c.habit_id));
  // Lo que ya sale en «Requiere tu atención» no se repite aquí.
  const home:HomeData|undefined=data.home,shown=new Set((home?.items??[]).map(item=>item.key));
  const habits=list('habits').filter(h=>(h.scheduled_days??[1,2,3,4,5,6,7]).includes(isoWeekday(today))&&!answered.has(h.id)&&!shown.has(`habit:${h.id}:${today}`));
  const tasks=focus.isTomorrow?[]:(home?.tasks??[]).filter(task=>!shown.has(`task:${task.id}`));
  const hasData='reminders' in data;
  const hasItems=reminders.length+events.length+habits.length+birthdays.length+tasks.length>0;
  return <section className="card today-card" aria-labelledby="today-title">
    <div className="card-heading"><h2 id="today-title">{focus.isTomorrow?'Mañana, de un vistazo':'Tu día de hoy'}</h2><button className="text-link" onClick={()=>onAdd('reminder')}>Añadir…</button></div>
    <TodayWeather date={today} forecasts={Array.isArray(data.weather)?data.weather:[]} alerts={Array.isArray(data.weather_alerts)?data.weather_alerts:[]} goTo={goTo}/>
    {focus.overdue>0&&<div className="daily-focus"><SectionLink target="reminders" goTo={goTo}><strong>{focus.overdue===1?'Tienes un recordatorio pendiente de una hora anterior':`Tienes ${focus.overdue} recordatorios de horas anteriores`}</strong>Revisar recordatorios →</SectionLink></div>}
    {focus.next&&<div className="daily-focus"><strong>Lo próximo · {dateTime(focus.next.at)}</strong><SectionLink target={focus.next.section as Section} goTo={goTo}>{focus.next.text} →</SectionLink></div>}
    {data.calendar?.problem&&<div className="daily-focus"><SectionLink target="settings" goTo={goTo}><strong>{data.calendar.problem}</strong>Volver a conectar en Ajustes →</SectionLink></div>}
    {!hasData&&isLoading?<Loading text="Cargando lo de hoy…"/>:hasItems&&<div className="today-grid">
      {reminders.length>0&&<div><h3><SectionLink target="reminders" goTo={goTo}><Emoji>🔔</Emoji> Recordatorios <ArrowUpRight size={14} aria-hidden="true"/></SectionLink></h3>{reminders.slice(0,3).map(r=><p key={r.id} className="today-item"><strong>{dateTime(r.remind_at).split(', ').at(-1)}</strong> {r.text}</p>)}</div>}
      {tasks.length>0&&<div><h3><SectionLink target="reminders" goTo={goTo}><Emoji>✅</Emoji> Tareas <ArrowUpRight size={14} aria-hidden="true"/></SectionLink></h3>{tasks.slice(0,3).map(t=><p key={t.id} className="today-item">{t.text}</p>)}{tasks.length>3&&<p className="today-item">y {tasks.length-3} más</p>}</div>}
      {events.length>0&&<div><h3><SectionLink target="calendar" goTo={goTo}><Emoji>📅</Emoji> Calendario <ArrowUpRight size={14} aria-hidden="true"/></SectionLink></h3>{events.slice(0,3).map((e,i)=><p key={i} className="today-item"><strong>{e.start?dateTime(e.start).split(', ').at(-1):'Todo el día'}</strong> {e.title}</p>)}</div>}
      {habits.length>0&&<div><h3><SectionLink target="habits" goTo={goTo}><Emoji>🔥</Emoji> Hábitos pendientes <ArrowUpRight size={14} aria-hidden="true"/></SectionLink></h3>{habits.slice(0,3).map(h=><div key={h.id} className="today-habit"><span>{h.name}</span><button className="habit-answer done" onClick={()=>answerHabit(h.id,true)} aria-label={`Hecho: ${h.name}`}>Hecho</button><button className="habit-answer" onClick={()=>answerHabit(h.id,false)} aria-label={`Hoy no: ${h.name}`}>Hoy no</button></div>)}</div>}
      {birthdays.length>0&&<div><h3><SectionLink target="birthdays" goTo={goTo}><Emoji>🎂</Emoji> Cumpleaños <ArrowUpRight size={14} aria-hidden="true"/></SectionLink></h3>{birthdays.map(b=><p className="today-item" key={b.id}>{b.name}</p>)}</div>}
    </div>}
  </section>;
}

export function App(){
  const [token,setToken]=useState(''),[authReady,setAuthReady]=useState(false),[isAskingSecondStep,setIsAskingSecondStep]=useState(false),[isGuest,setIsGuest]=useState(false);
  const panelApi=useCallback((resource:string,method='GET',payload?:object,params?:Record<string,string>)=>api(resource,token,method,payload,params),[token]);
  const [section,updateSection]=useState<Section>(()=>invitationInUrl()?'spaces':initialSection(window.location.search,isRestoredPage(),readLastSeen(),Date.now())),[mobileOpen,setMobileOpen]=useState(false);
  const contentRef=useRef<HTMLElement>(null),sidebarNavRef=useRef<HTMLElement>(null),sidebarRef=useRef<HTMLElement>(null);
  const setSection=useCallback((target:Section)=>{
    if(sectionFromSearch(window.location.search)!==target){
      window.history.pushState(null,'',`${window.location.pathname}${sectionSearch(window.location.search,target)}`);
    }
    updateSection(target);setMobileOpen(false);setNotice('');setError('');setRetry(null);
    window.scrollTo({top:0,left:0,behavior:'instant'});
  },[]);
  useEffect(()=>{const restore=()=>{updateSection(sectionFromSearch(window.location.search));setMobileOpen(false);setNotice('');setError('');setRetry(null);window.scrollTo({top:0})};window.addEventListener('popstate',restore);return ()=>window.removeEventListener('popstate',restore)},[]);
  useEffect(()=>{if(token){document.title=`${navigation.find(n=>n.id===section)!.label} · Mi asistente`;contentRef.current?.focus({preventScroll:true})}},[section,token]);
  const [data,setData]=useState<Record<string,any>>({}),[loading,setLoading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [refreshProblem,setRefreshProblem]=useState(false),[updatedAt,setUpdatedAt]=useState<number|null>(null),requestSequence=useRef(0),tokenLatest=useRef(''),refreshLatest=useRef<()=>Promise<void>>(async()=>{});
  const removalQueue=useUndoQueue(setError);
  useEffect(()=>{if(!token){setIsGuest(false);removalQueue.clear();setData({});setUpdatedAt(null);setIsFirstLoadDone(false)}},[token,removalQueue.clear]);
  const [greetingNow,setGreetingNow]=useState(()=>new Date());
  useEffect(()=>{const update=()=>setGreetingNow(new Date());const timer=setInterval(update,60_000);window.addEventListener('focus',update);return()=>{clearInterval(timer);window.removeEventListener('focus',update)}},[]);
  // El tiempo de ahora solo adorna el cielo: se pide aparte para no retrasar la carga, y si falla se queda el cielo de siempre.
  const [weatherCode,setWeatherCode]=useState<number|null>(null),weatherQuarter=Math.floor(greetingNow.getTime()/900_000);
  useEffect(()=>{
    if(!token)return;let isCurrent=true;
    const show=(code:unknown)=>{if(isCurrent)setWeatherCode(typeof code==='number'?code:null)};
    api('current_weather',token).then(result=>show(result?.code)).catch(problem=>{console.warn('No se pudo consultar el tiempo de ahora:',problem);show(null)});
    return ()=>{isCurrent=false};
  },[token,weatherQuarter]);
  const [openGroup,setOpenGroup]=useState(''),[isSidebarHidden,setIsSidebarHidden]=useState(readSidebarHidden);
  // El grupo de la sección en la que estás se abre solo, para que siempre se vea marcada.
  useEffect(()=>setOpenGroup(NAV_GROUPS.find(group=>group.sections.includes(section))?.label??''),[section]);
  const headingRef=useRef<HTMLHeadingElement>(null),[isHeadingVisible,setIsHeadingVisible]=useState(true);
  // En el móvil la barra es transparente sobre el cielo; al bajar se oscurece y enseña el título que ya no se ve.
  useEffect(()=>{
    const heading=headingRef.current;if(!heading||!('IntersectionObserver' in window))return;
    const observer=new IntersectionObserver(([entry])=>setIsHeadingVisible(entry.isIntersecting),{rootMargin:'-56px 0px 0px'});
    observer.observe(heading);return ()=>observer.disconnect();
  },[section,authReady,token,isGuest]);
  const [period,setPeriod]=useState(30),[funnyLine,setFunnyLine]=useState(''),[isGreetingSettled,setIsGreetingSettled]=useState(false),[isFirstLoadDone,setIsFirstLoadDone]=useState(false),[isTitleTyped,setIsTitleTyped]=useState(false);
  const [addType,setAddType]=useState<AddType|null>(null),[retry,setRetry]=useState<(()=>void)|null>(null),[isSearching,setIsSearching]=useState(false);
  // La URL refleja siempre la sección abierta, también cuando se entra sin sección o se vuelve a Inicio por haber estado fuera.
  useEffect(()=>{
    if(!new URLSearchParams(window.location.search).has('section')||sectionFromSearch(window.location.search)!==section){
      window.history.replaceState(null,'',`${window.location.pathname}${sectionSearch(window.location.search,section)}${window.location.hash}`);
    }
  },[section]);
  // Tras un rato fuera se vuelve a Inicio, salvo que haya un diálogo abierto o un campo con texto sin enviar.
  useEffect(()=>{
    const hasUnsentText=()=>{const field=document.activeElement;return (field instanceof HTMLInputElement||field instanceof HTMLTextAreaElement)&&field.value.trim()!==''};
    const handleVisibility=()=>{
      if(document.visibilityState==='hidden'){markLastSeen(Date.now());return}
      if(!hasBeenAway(readLastSeen(),Date.now())||document.querySelector('dialog[open]')||hasUnsentText())return;
      setSection('overview');
    };
    document.addEventListener('visibilitychange',handleVisibility);return ()=>document.removeEventListener('visibilitychange',handleVisibility);
  },[setSection]);
  useEffect(()=>{const previous=window.history.scrollRestoration;window.history.scrollRestoration='manual';return ()=>{window.history.scrollRestoration=previous}},[]);
  useLayoutEffect(()=>{if(authReady&&token)window.scrollTo({top:0,left:0,behavior:'instant'})},[section,authReady,Boolean(token)]);
  // El grupo abierto se enseña entero, moviendo el menú lo mínimo: antes saltaba siempre al grupo y dejaba cortadas las secciones de arriba.
  const revealOpenGroup=useCallback((isInstant:boolean)=>{
    const nav=sidebarNavRef.current,group=nav?.querySelector('details[open]');
    if(!nav||!group)return;
    const isReducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const navBox=nav.getBoundingClientRect(),isMobileMenu=window.matchMedia('(max-width: 850px)').matches;
    const top=scrollToReveal(nav.scrollTop,{top:navBox.top,bottom:navBox.bottom-(isMobileMenu?NAV_FADE:0)},group.getBoundingClientRect());
    nav.scrollTo({top,behavior:isInstant||isReducedMotion?'instant':'smooth'});
  },[]);
  // Al abrir el menú del móvil se parte de arriba, para que lo que se ve no dependa de dónde se quedó la última vez.
  useEffect(()=>{if(sidebarNavRef.current)sidebarNavRef.current.scrollTop=0;revealOpenGroup(true)},[mobileOpen,revealOpenGroup]);
  useEffect(()=>revealOpenGroup(false),[openGroup,revealOpenGroup]);
  const toggleSidebar=useCallback(()=>setIsSidebarHidden(isHidden=>!isHidden),[]);
  useEffect(()=>writeSidebarHidden(isSidebarHidden),[isSidebarHidden]);
  // Ctrl+B (⌘+B en Mac) oculta o muestra el menú, como en VS Code o Notion; no se roba mientras se escribe.
  useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(e.key.toLowerCase()!=='b'||!(e.ctrlKey||e.metaKey)||e.shiftKey||e.altKey||(e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')||document.querySelector('dialog[open]'))return;e.preventDefault();toggleSidebar()};window.addEventListener('keydown',onKey);return ()=>window.removeEventListener('keydown',onKey)},[toggleSidebar]);
  // El menú del móvil se abre sobre el contenido: el foco entra, no sale con el tabulador y vuelve al botón al cerrarlo.
  useEffect(()=>{if(!mobileOpen||!sidebarRef.current)return;return trapFocus(sidebarRef.current,sidebarRef.current.querySelector('.mobile-close'))},[mobileOpen]);
  // «/» y Ctrl/Cmd+K abren la búsqueda. No interrumpen formularios ni otros diálogos.
  useEffect(()=>{const open=(e:KeyboardEvent)=>{const target=e.target as HTMLElement;const shortcut=(e.key==='k'&&(e.ctrlKey||e.metaKey))||e.key==='/';if(!shortcut||target.closest('input,textarea,select,[contenteditable]')||document.querySelector('dialog[open]'))return;e.preventDefault();setIsSearching(true)};window.addEventListener('keydown',open);return ()=>window.removeEventListener('keydown',open)},[]);
  useEffect(()=>{if(!mobileOpen)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape')setMobileOpen(false)};window.addEventListener('keydown',close);return ()=>window.removeEventListener('keydown',close)},[mobileOpen]);
  // La confirmación se va sola; los errores se quedan hasta cerrarlos o reintentar.
  useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),5000);return ()=>clearTimeout(timer)},[notice]);
  useEffect(()=>{
    // Con la verificación en dos pasos activada, hasta tener el código no se guarda el token: el panel no se abre ni pide datos.
    const accept=(session:Session|null)=>{const isPending=isSecondStepPending(session);setIsAskingSecondStep(isPending);setToken(isPending?'':session?.access_token??'');setAuthReady(true)};
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>accept(session));
    void supabase.auth.getSession().then(({data:{session}})=>accept(session));
    return ()=>subscription.unsubscribe();
  },[]);
  const refresh=useCallback(async(t=token)=>{
    if(!t)return;const sequence=++requestSequence.current;setLoading(true);setError('');setRetry(null);
    const from=periodStart(period);
    // Todo en una petición: con una por recurso, Supabase cortaba la ráfaga con 429.
    const next:Record<string,any>={};const failures:string[]=[];let isAuthProblem=false,isPending=false;
    try{
      const parts:Record<string,{data?:unknown;error?:string}>=await api('dashboard',t,'GET',undefined,{from});
      resources.forEach(resource=>{const part=parts[resource];if(part&&'data' in part)next[resource]=part.data;
        // Si falla Google (por ejemplo, ha retirado el permiso), se avisa en la Agenda y en Hoy, no como fallo de todo el panel.
        else if(resource==='calendar')next.calendar={connected:true,events:[],problem:part?.error??'No se pudo consultar el calendario.'};
        // Con el servidor aún sin actualizar, el recurso no llega: el Inicio sale como antes.
        else if(resource==='home')next.home=part?{items:[],hiddenCount:0,tasks:[],hasFailures:true}:undefined;
        // Sin saber qué funciones hay, las opcionales se quedan ocultas.
        else if(resource==='features')next.features={};
        else failures.push(part?.error??'Sin respuesta.')});
    }catch(e){failures.push(e instanceof Error?e.message:'No se pudo conectar con el asistente.');const status=(e as {status?:number}).status;isAuthProblem=status===401||status===403;isPending=status===403}
    if(sequence!==requestSequence.current)return;
    setData(previous=>({...previous,...next}));setLoading(false);setIsFirstLoadDone(true);setRefreshProblem(failures.length>0);if(!failures.length)setUpdatedAt(Date.now());
    if(failures.length){
      setError(`No se ha podido cargar todo el panel: ${[...new Set(failures)].join(' · ')}`);setRetry(()=>()=>void refresh(t));
      // Sin panel propio, pero dentro de un espacio compartido o con una invitación: solo se enseña eso.
      if(isPending&&await canUseSpaces(t)){setError('');setIsGuest(true);return}
      if(isAuthProblem){
        void supabase.auth.signOut();setToken('');
        setError(isPending?'Cuenta creada, pendiente de autorización. Avísanos con tu correo para activar el acceso.':'Tu sesión ha caducado. Entra de nuevo.');
      }
    }
  },[token,period]);
  refreshLatest.current=()=>refresh();tokenLatest.current=token;
  useEffect(()=>{void refresh()},[refresh]);
  // La frase sorpresa es un extra: si Groq falla o tarda más de GREETING_PATIENCE_MS se queda el saludo fijo, sin molestar con
  // un aviso. El título espera a saber cuál es (`isGreetingSettled`) y, una vez decidido, no se cambia: una respuesta tardía se
  // ignora. Depende de haber sesión y no del token, que Supabase renueva cada hora y pediría otra frase con el panel abierto.
  const hasSession=Boolean(token);
  useEffect(()=>{
    if(!hasSession){setFunnyLine('');setIsGreetingSettled(false);setIsTitleTyped(false);return}
    let isSettled=false;
    const settle=(line:string)=>{if(isSettled)return;isSettled=true;clearTimeout(timer);setFunnyLine(line);setIsGreetingSettled(true)};
    const timer=setTimeout(()=>settle(''),GREETING_PATIENCE_MS);
    api('greeting',tokenLatest.current).then(r=>settle(String(r.text??''))).catch(e=>{console.error('No se pudo inventar la frase',e);settle('')});
    return ()=>{isSettled=true;clearTimeout(timer)};
  },[hasSession]);
  async function action(resource:string,method:string,payload?:object,params?:Record<string,string>,done?:string):Promise<boolean>{
    setNotice('');setError('');setRetry(null);
    if(method==='DELETE'&&['reminders','shopping_items','birthdays','habits','weight_entries','budgets'].includes(resource)){
      const key=`${resource}:${params?.id??params?.category}`;
      removalQueue.schedule(key,`${({reminders:'Recordatorio',shopping_items:'Producto',birthdays:'Cumpleaños',habits:'Hábito',weight_entries:'Registro de peso',budgets:'Presupuesto'} as Record<string,string>)[resource]} pendiente de eliminar`,async()=>{await api(resource,token,method,payload,params);setData(previous=>({...previous,[resource]:(previous[resource]??[]).filter((row:Row)=>resource==='budgets'?row.budget?.category!==params?.category:String(row.id)!==params?.id)}));await refreshLatest.current()});return true;
    }
    try{await api(resource,token,method,payload,params);setNotice(done??(method==='DELETE'?'Eliminado.':'Guardado.'));await refresh();return true}
    catch(e){
      setError(e instanceof Error?e.message:'No se ha podido completar.');
      if(isRetryable(e))setRetry(()=>()=>void action(resource,method,payload,params,done));
      return false;
    }
  }
  async function resolveAttention(key:string,resolution:Resolution):Promise<boolean>{
    setNotice('');setError('');setRetry(null);
    try{const {message}=await api('attention',token,'POST',{key,resolution});await refresh();setNotice(message);return true}
    catch(e){setError(e instanceof Error?e.message:'No se ha podido completar.');return false}
  }
  function logout(){requestSequence.current++;removalQueue.clear();writeOutgoing([]);void supabase.auth.signOut();setToken('');setData({});setError('')}
  const rows=(key:string):Row[]=>(Array.isArray(data[key])?data[key]:[]).filter((row:Row)=>!removalQueue.pending.some(p=>p.id===`${key}:${key==='budgets'?row.budget?.category:row.id}`));
  // El calendario llega desde el día 1 del mes: sin esto, «En tu calendario» se llenaba de días ya pasados.
  const upcomingEvents:Row[]=(data.calendar?.events??[]).filter((e:Row)=>(e.date??madridDateOf(e.start))>=todayInMadrid());
  const expenses=rows('expenses'), incomes=rows('incomes'), budgets=rows('budgets');
  const reimbursementIds=new Set((data.debt_settlements??[]).map((r:Row)=>r.income_id));
  const totals={spent:expenses.reduce((n,r)=>n+Number(r.amount),0),earned:incomes.reduce((n,r)=>n+Number(r.amount),0),reimbursements:incomes.filter(r=>reimbursementIds.has(r.id)).reduce((n,r)=>n+Number(r.amount),0)};
  const doneToday=new Set(rows('habit_checks').filter(r=>r.date===todayInMadrid()&&r.done).map(r=>r.habit_id));
  const habitsToday={done:rows('habits').filter(h=>doneToday.has(h.id)).length,total:rows('habits').filter(h=>doneToday.has(h.id)||(h.scheduled_days??ALL_DAYS).includes(isoWeekday(todayInMadrid()))).length};
  const current=navigation.find(n=>n.id===section)!;
  const theme=festiveTheme(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid'}).format(greetingNow),rows('birthdays'));
  const navLink=(id:Section)=>{const {label,icon:Icon}=navigation.find(n=>n.id===id)!;return <a key={id} href={sectionSearch(window.location.search,id)} className={section===id?'nav-item active':'nav-item'} aria-current={section===id?'page':undefined} onClick={e=>{if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();setSection(id)}}><Icon size={19} strokeWidth={1.8} aria-hidden="true"/>{label}</a>};
  if(!authReady)return <BootSplash/>;
  if(isAskingSecondStep)return <SecondStepScreen supabase={supabase} onCancel={()=>void supabase.auth.signOut()}/>;
  if(!token)return <LoginScreen error={error} setError={setError}/>;
  if(isGuest)return <main className="guest-content"><h1>Compartido</h1><SpacesSection api={panelApi}/><button className="secondary" onClick={()=>void supabase.auth.signOut()}>Cerrar sesión</button></main>;
  return <div className={`shell ${isSidebarHidden?'sidebar-hidden':''}`}><a className="skip-link" href="#main-content" onClick={e=>{e.preventDefault();contentRef.current?.focus();contentRef.current?.scrollIntoView()}}>Saltar al contenido</a><aside ref={sidebarRef} id="sidebar" className={`sidebar ${mobileOpen?'open':''}`}><div className="sidebar-top"><div className="identity"><img src={chatbotLogo} alt="Mi asistente"/><small>PANEL PERSONAL</small></div><button className="mobile-search icon-button" aria-label="Buscar" onClick={()=>{setMobileOpen(false);setIsSearching(true)}}><Search/></button><button className="mobile-close icon-button" aria-label="Cerrar menú" onClick={()=>setMobileOpen(false)}><X/></button></div><nav ref={sidebarNavRef} aria-label="Navegación principal"><div className="nav-group">{MAIN_SECTIONS.map(navLink)}</div>{NAV_GROUPS.map(group=><details className="nav-more" name="menu" key={group.label} open={openGroup===group.label}><summary onClick={e=>{e.preventDefault();setOpenGroup(openGroup===group.label?'':group.label)}}>{group.label}</summary><div className="nav-group">{group.sections.filter(id=>id!=='spaces'||data.features?.shared_spaces).map(navLink)}</div></details>)}</nav><div className="sidebar-bottom"><div className="sidebar-note"><span className="status-dot"/>Conectado a tu asistente</div><button className="nav-item logout" onClick={logout}><LogOut size={18}/> Cerrar sesión</button></div></aside>{mobileOpen&&<div className="backdrop" onClick={()=>setMobileOpen(false)}/>}
  <div className="workspace" inert={mobileOpen}><SkyBackground now={greetingNow} theme={theme} weatherCode={weatherCode}/><header className={`topbar ${isHeadingVisible?'':'is-scrolled'}`}><button className="mobile-menu icon-button" aria-label="Abrir menú" aria-expanded={mobileOpen} onClick={()=>setMobileOpen(true)}><Menu/></button><button className="sidebar-toggle icon-button" onClick={toggleSidebar} aria-label={isSidebarHidden?'Mostrar menú lateral':'Ocultar menú lateral'} title={`${isSidebarHidden?'Mostrar':'Ocultar'} menú · Ctrl+B`} aria-expanded={!isSidebarHidden} aria-controls="sidebar">{isSidebarHidden?<PanelLeftOpen size={19}/>:<PanelLeftClose size={19}/>}</button><div className="breadcrumbs"><span className="crumb-root">Mi espacio <span>/</span> </span><strong>{current.label}</strong></div><button className="icon-button search-button" onClick={()=>setIsSearching(true)} aria-label="Buscar (atajos: / o Ctrl+K)" title="Buscar · / o Ctrl+K"><Search size={19}/></button><button className="primary add-button" onClick={()=>setAddType('reminder')}><Plus size={17}/> Añadir…</button><button className="refresh icon-button" onClick={()=>void refresh()} disabled={loading} aria-label="Actualizar datos"><RefreshCw size={18} className={loading?'spin':''}/></button></header>
  <main id="main-content" ref={contentRef} tabIndex={-1} className={`content ${section==='overview'?'overview-content':''} ${theme?.hasSnow?'is-snowy':''}`}><div className="page-heading"><div><div className="eyebrow">PANEL PERSONAL</div><h1 key={section} ref={headingRef}>{section==='overview'?isGreetingSettled&&isFirstLoadDone?<TypedTitle text={contextualGreeting(rows('birthdays'),greetingNow,funnyLine)} isAnimated={!isTitleTyped} onStart={()=>setIsTitleTyped(true)}/>:<GreetingPlaceholder/>:<>{current.label} <Emoji>{current.emoji}</Emoji></>}</h1>{section!=='overview'&&<p>{section==='spaces'?'Compras, tareas y gastos con otras personas.':section==='documents'?'Lo que caduca y lo que te cuesta el coche.':section==='deliveries'?'Lo que has pedido y los avisos de envío de tus correos.':section==='notes'?'Ideas, enlaces y detalles para tener a mano.':section==='memory'?'Lo que tu asistente sabe de ti. Lo usa para hablarte con gracia.':section==='finances'?'Tus ingresos, gastos y límites en un mismo lugar.':section==='weather'?'Previsión de los próximos 7 días y avisos de AEMET.':section==='goals'?'Ahorro, peso y hábitos, con su progreso y su plazo.':section==='automations'?'De qué te aviso, cuándo y por dónde. Tú decides cada cosa.':section==='settings'?'Cuentas conectadas, permisos y tus datos.':section==='news'?'La IA y la tecnología primero, y el resto de temas a un toque.':section==='markets'?'Nasdaq, criptomonedas y divisas. Tú eliges qué seguir.':section==='prices'?'Compara precios en tiendas españolas y vigila los que quieras.':section==='transit'?'El 627 y el N907 en tus paradas: próximos buses y horarios.':section==='word'?'Una palabra curiosa o rara para aprender. Cambia cada día.':'Organiza y consulta tus cosas sin salir del panel.'}</p>}</div><span className="today">{capitalizeFirst(new Intl.DateTimeFormat('es-ES',{dateStyle:'full',timeZone:'Europe/Madrid'}).format(new Date()))}</span></div>
  {error&&<div className="alert" role="alert"><AlertCircle size={18}/><span>{error}</span>{retry&&<button className="retry" onClick={retry}>Reintentar</button>}<button onClick={()=>{setError('');setRetry(null)}} aria-label="Cerrar error"><X size={16}/></button></div>}{notice&&<div className="notice is-toast" role="status"><Check size={17}/>{notice}</div>}
  <DataFreshness updatedAt={updatedAt} loading={loading} problem={refreshProblem} onRefresh={()=>void refresh()}/>
  <SectionErrorBoundary key={section} label={current.label} onRetry={()=>refresh()}>{()=><>
  {section==='overview'&&<div className="overview-layout"><AttentionCard home={data.home} resolve={resolveAttention} goTo={setSection}/><AssistantChat token={token} onChange={()=>refresh()} theme={theme}/>
    <TodaySummary data={data} goTo={setSection} isLoading={loading} onAdd={setAddType} answerHabit={(habitId,done)=>void action('habit_checks','POST',{habit_id:habitId,done},undefined,done?'Hábito apuntado. ¡Bien!':'Apuntado como no hecho hoy.')}/>
    <TopStory token={token} onMore={()=>setSection('news')}/>
    <div className="summary-grid overview-metrics" aria-label="Tus secciones">
      <SectionLink target="finances" goTo={setSection} className="metric metric-link"><div className="metric-icon warm"><Emoji>💳</Emoji></div><span>Finanzas</span>{accountBalance(data.bank_balance)!==null?<><strong className={accountBalance(data.bank_balance)!>=0?'positive':'negative'}>{euro(accountBalance(data.bank_balance)!)}</strong><small>{balanceLabel(data.bank_balance)}</small></>:<><strong className={totals.earned-totals.spent>=0?'positive':'negative'}>{euro(totals.earned-totals.spent)}</strong><small>Balance de caja · últimos {period} días</small></>}</SectionLink>
      <SectionLink target="habits" goTo={setSection} className="metric metric-link"><HabitRing {...habitsToday}/><span>Hábitos</span><strong>{habitsToday.total?`${habitsToday.done} de ${habitsToday.total}`:'habits' in data?'Hoy no toca':'—'}</strong><small>{habitsToday.total>0&&habitsToday.done===habitsToday.total?'Todo hecho hoy':'Tu progreso de hoy'}</small></SectionLink>
      <SectionLink target="markets" goTo={setSection} className="metric metric-link"><div className="metric-icon lilac"><Emoji>📈</Emoji></div><span>Mercados</span><strong>Tu seguimiento</strong><small>Empresas, cripto y divisas</small></SectionLink>
      <SectionLink target="prices" goTo={setSection} className="metric metric-link"><div className="metric-icon peach"><Emoji>🏷️</Emoji></div><span>Precios</span><strong>Comparar y vigilar</strong><small>Productos y ofertas</small></SectionLink>
    </div>
    <CuriosityCard token={token}/>
    <details className="home-more"><summary>Próximos planes</summary><div className="home-more-content"><div className="two-cols overview-upcoming"><Card className="section-card" title={<SectionLink target="reminders" goTo={setSection} className="card-section-link">Próximos recordatorios <ArrowUpRight size={16} aria-hidden="true"/></SectionLink>}>{rows('reminders').length?rows('reminders').slice(0,4).map(r=><div className="list-row" key={r.id}><span className="row-symbol lilac"><Emoji>🔔</Emoji></span><span className="row-main"><strong>{r.text}</strong><small>{dateTime(r.remind_at)}</small></span></div>):<Empty>No tienes recordatorios pendientes.</Empty>}</Card><Card className="section-card" title={<SectionLink target="calendar" goTo={setSection} className="card-section-link">En tu calendario <ArrowUpRight size={16} aria-hidden="true"/></SectionLink>}>{data.calendar?.problem?<Empty>{data.calendar.problem}</Empty>:data.calendar?.connected?upcomingEvents.length?upcomingEvents.slice(0,4).map((e:Row,i:number)=><div className="list-row" key={i}><span className="row-symbol mint"><Emoji>📅</Emoji></span><span className="row-main"><strong>{e.title}</strong><small>{e.start?dateTime(e.start):e.date}</small></span></div>):<Empty>No hay eventos en los próximos días.</Empty>:<Empty>Conecta Google Calendar para ver tus eventos.</Empty>}</Card></div></div></details>
  </div>}
  {section==='finances'&&<>
    <BankBalanceTile balance={data.bank_balance}/>
    <MoneyPlanPanel api={panelApi}/>
    <DuplicateExpensesPanel api={panelApi} onChanged={()=>refresh()}/>
    <div className="section-toolbar"><div className="segmented" role="group" aria-label="Periodo de finanzas">{[7,30,90].map(p=><button key={p} className={period===p?'selected':''} aria-pressed={period===p} onClick={()=>setPeriod(p)}>{p} días</button>)}</div></div><div className="summary-grid finance-metrics"><div className="metric income-tile"><span>Ingresos sin reembolsos</span><strong className="positive">{euro(totals.earned-totals.reimbursements)}</strong><small><ArrowUpRight size={14}/> En el periodo</small></div><div className="metric expense-tile"><span>Gastos</span><strong>{euro(totals.spent)}</strong><small><ArrowDownRight size={14}/> En el periodo</small></div><div className="metric balance-tile"><span>Balance de caja</span><strong className={totals.earned-totals.spent>=0?'positive':'negative'}>{euro(totals.earned-totals.spent)}</strong><small>Ingresos − gastos de los últimos {period} días; no es el saldo de la cuenta</small></div></div>
    {totals.reimbursements>0&&<p className="form-hint">Reembolsos conciliados: {euro(totals.reimbursements)}. Separados de los ingresos y conservados en el balance de caja.</p>}
    <Card title="Análisis de gastos"><SpendingChart expenses={expenses} period={period}/></Card>
    <MobileFold summary="Tabaco y energéticas"><div className="two-cols"><TobaccoCard expenses={expenses} period={period}/><EnergyDrinkCard expenses={expenses} period={period}/></div></MobileFold>
    <MobileFold summary="Buscar movimientos"><MovementSearch token={token}/></MobileFold>
    <details className="finance-detail"><summary>Comparativa y tendencias</summary><FinanceInsights api={panelApi}/></details>
    <details className="finance-detail"><summary>Suscripciones</summary><SubscriptionsPanel api={panelApi}/></details>
    <details className="finance-detail"><summary>Presupuestos mensuales</summary>
      {budgets.filter((r:Row)=>budgetState(r.spent,Number(r.budget.monthly_limit)).level!=='ok').map((r:Row)=><div key={r.budget.id} className={`budget-warning ${budgetState(r.spent,Number(r.budget.monthly_limit)).level}`} role="status"><AlertTriangle size={17} aria-hidden="true"/><span><strong>{r.budget.category}:</strong> {budgetState(r.spent,Number(r.budget.monthly_limit)).text}</span></div>)}
      <Card title="Presupuestos mensuales"><form className="budget-form" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);void action('budgets','POST',{category:form.get('category'),monthly_limit:Number(form.get('limit'))});e.currentTarget.reset()}}><label>Categoría<select name="category" required>{['Total','Supermercado','Restaurantes','Transporte','Hogar','Suscripciones','Ocio','Salud','Compras','Otros'].map(c=><option key={c}>{c}</option>)}</select></label><label>Límite mensual (€)<input name="limit" type="number" min="0.01" step="0.01" required placeholder="200"/></label><button className="primary" type="submit">Guardar</button></form>{budgets.length?budgets.map((r:Row)=><div className="budget-item" key={r.budget.id}><div className="between"><strong>{r.budget.category}</strong><button className="delete icon-button" aria-label={`Quitar presupuesto de ${r.budget.category}`} onClick={()=>void action('budgets','DELETE',undefined,{category:r.budget.category})}><Trash2 size={16}/></button></div><p>{euro(r.spent)} de {euro(Number(r.budget.monthly_limit))}</p><div className="track"><span className={budgetState(r.spent,Number(r.budget.monthly_limit)).level} style={{width:`${Math.min(100,r.spent/Number(r.budget.monthly_limit)*100)}%`}}/></div><p className={`budget-state ${budgetState(r.spent,Number(r.budget.monthly_limit)).level}`}>{budgetState(r.spent,Number(r.budget.monthly_limit)).text}</p></div>):<Empty>Aún no has creado presupuestos.</Empty>}</Card>
    </details>
    {(expenses.some(r=>/^BIZUM/i.test(String(r.description)))||incomes.some(r=>/^BIZUM/i.test(String(r.description))))&&<details className="finance-detail"><summary>Bizums del periodo</summary><BizumCard expenses={expenses} incomes={incomes} period={period}/></details>}
    <details className="finance-detail"><summary>Conexión bancaria</summary>
      <div className="finance-connection"><span>{data.bank_connection?.connected?'Banco conectado · importación diaria':'Banco sin conectar'}</span><button className="text-link" onClick={()=>setSection('settings')}>Gestionar conexión →</button></div>
    </details>
    <details className="finance-detail"><summary>Deudas y gastos compartidos</summary><LifePanels api={panelApi} view="finances" onChanged={()=>refresh()}/></details>
  </>}
  {section==='deliveries'&&<><OrdersPanel api={panelApi}/><EmailImportPanel api={panelApi}/></>}
  {section==='deliveries'&&<Card title="Pedidos y entregas"><DeliveriesPanel api={panelApi}/></Card>}
  {section==='reminders'&&<Card title="Tus recordatorios" aside={<span className="count">{rows('reminders').length} pendientes</span>}><ReminderForm save={payload=>action('reminders','POST',payload)}/>{rows('reminders').map(r=><div className="list-row" key={r.id}><span className="row-symbol lilac"><Emoji>🔔</Emoji></span><span className="row-main"><strong>{r.text}</strong>{r.notes&&<span className="reminder-notes">{r.notes}</span>}<small>{dateTime(r.remind_at)} {r.repeat?`· ${repeatLabel(r)}`:''} · {r.advance_minutes===0?'Sin aviso previo':`Aviso ${r.advance_minutes===1440?'un día':'30 min'} antes`}</small><ReminderPostpone reminder={r} postpone={(id,when)=>action('reminders','POST',{id,postpone:when},undefined,'Recordatorio pospuesto.')}/></span><button className="delete icon-button" aria-label={`Eliminar ${r.text}`} onClick={()=>void action('reminders','DELETE',undefined,{id:String(r.id)})}><Trash2 size={17}/></button></div>)}{!rows('reminders').length&&<Empty>Añade tu primer recordatorio arriba.</Empty>}</Card>}
  {section==='reminders'&&<Card title="Tareas sin hora"><LifePanels api={panelApi} view="tasks"/></Card>}
  {section==='shopping_items'&&<Card title="Por comprar" aside={<span className="count">{rows('shopping_items').length} productos</span>}><InlineForm label="Añadir producto" placeholder="Añadir a la lista…" onSubmit={text=>action('shopping_items','POST',{text})}/>{rows('shopping_items').map(r=><div className="list-row" key={r.id}><button className="check-button" aria-label={`Marcar ${r.text} como comprado`} onClick={()=>void action('shopping_items','DELETE',undefined,{id:String(r.id),bought:'1'},'Tachado de la lista.')}><Check size={16}/></button><span className="row-main"><strong>{r.text}</strong></span><button className="delete icon-button" aria-label={`Eliminar ${r.text}`} onClick={()=>void action('shopping_items','DELETE',undefined,{id:String(r.id)})}><Trash2 size={17}/></button></div>)}{!rows('shopping_items').length&&<Empty>Tu lista está vacía. Añade algo que necesites.</Empty>}</Card>}
  {section==='birthdays'&&<Card title="Cumpleaños" aside={<span className="count">{rows('birthdays').length} personas</span>}><form className="stack-form" onSubmit={e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);void action('birthdays','POST',{name:f.get('name'),day:Number(f.get('day')),month:Number(f.get('month')),year:f.get('year')}).then(isSaved=>{if(isSaved)form.reset()})}}><div className="form-row"><label>Nombre<input name="name" required placeholder="Nombre"/></label><label>Día<input name="day" type="number" min="1" max="31" required placeholder="Día"/></label><label>Mes<select name="month">{Array.from({length:12},(_,i)=><option key={i} value={i+1}>{new Intl.DateTimeFormat('es-ES',{month:'long'}).format(new Date(2024,i,1))}</option>)}</select></label><label>Año opcional<input name="year" type="number" min="1900" max={todayInMadrid().slice(0,4)} placeholder="Año"/></label><button className="primary" type="submit"><Plus size={17}/> Añadir</button></div></form>{rows('birthdays').sort((a,b)=>a.month-b.month||a.day-b.day).map(r=><div className="list-row" key={r.id}><span className="row-symbol peach"><Emoji>🎂</Emoji></span><span className="row-main"><strong>{r.name}</strong><small>{r.day} de {new Intl.DateTimeFormat('es-ES',{month:'long'}).format(new Date(2024,r.month-1,1))}{r.year?` · ${r.year}`:''}</small></span><button className="delete icon-button" aria-label={`Eliminar cumpleaños de ${r.name}`} onClick={()=>void action('birthdays','DELETE',undefined,{id:String(r.id)})}><Trash2 size={17}/></button></div>)}{!rows('birthdays').length&&<Empty>Añade un cumpleaños para que no se te pase.</Empty>}</Card>}
  {section==='habits'&&<HabitsSection habits={rows('habits')} checks={rows('habit_checks')} action={action}/>}
  {section==='weight'&&<WeightSection entries={rows('weight_entries')} save={payload=>action('weight_entries','POST',payload)} remove={id=>void action('weight_entries','DELETE',undefined,{id:String(id)})}/>}
  {section==='calendar'&&<><DayPlanPanel api={panelApi}/><AgendaSection token={token} reminders={rows('reminders')} birthdays={rows('birthdays')} habits={rows('habits')} checks={rows('habit_checks')} calendar={data.calendar} saveEvent={payload=>action('calendar','POST',payload,undefined,'Evento creado en tu calendario.')} goToSettings={()=>setSection('settings')}/></>}
  {section==='weather'&&<WeatherSection forecasts={Array.isArray(data.weather)?data.weather:undefined} alerts={Array.isArray(data.weather_alerts)?data.weather_alerts:undefined} isLoading={loading}/>}
  {section==='news'&&<NewsSection token={token}/>}
  {section==='markets'&&<MarketsSection token={token}/>}
  {section==='prices'&&<PricesSection token={token}/>}
  {section==='transit'&&<TransitSection token={token}/>}
  {section==='word'&&<WordSection token={token}/>}
  {section==='notes'&&<NotesPanel key={token} api={panelApi}/>}
  {section==='goals'&&<GoalsSection api={panelApi} habits={rows('habits').map(h=>({id:h.id,name:h.name}))} goToBudgets={()=>setSection('finances')}/>}
  {section==='automations'&&<><RulesPanel api={panelApi}/><AutomationsSection api={panelApi}/><QuickFavoritesPanel api={panelApi}/></>}
  {section==='settings'&&<><Card title="Preferencias del día a día"><LifePanels api={panelApi} view="settings"/></Card><SettingsSection token={token} onChange={()=>refresh()}/><SecurityCard supabase={supabase}/></>}
  {section==='spaces'&&(data.features?.shared_spaces?<SpacesSection api={panelApi}/>:<Card title="Espacios compartidos"><Empty>Esta función está desactivada.</Empty></Card>)}
  {section==='documents'&&<DocumentsSection api={panelApi} today={todayInMadrid()}/>}
  {section==='memory'&&<MemorySection content={String(data.memory?.content??'')} save={content=>action('memory','POST',{content},undefined,'Memoria guardada.')}/>}
  {section==='memory'&&<PatternsPanel api={panelApi}/>}
  </>}</SectionErrorBoundary>
  <footer>Tu asistente personal · Datos desde Supabase</footer></main></div>
  <UndoTray queue={removalQueue}/>
  {isSearching&&<SearchDialog token={token} onClose={()=>setIsSearching(false)} goTo={target=>{setIsSearching(false);setSection(target);window.scrollTo({top:0})}}/>}
  {addType&&<AddDialog type={addType} setType={setAddType} token={token} isCalendarConnected={!!data.calendar?.connected} onClose={()=>setAddType(null)} onSaved={async message=>{setAddType(null);setError('');setRetry(null);setNotice(message);await refresh()}} goToSettings={()=>{setAddType(null);setSection('settings')}}/>}</div>
}
