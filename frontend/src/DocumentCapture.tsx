import {useEffect,useRef,useState,type FormEvent} from 'react';
import {X} from 'lucide-react';
import type {PanelApi} from './ExperiencePanels';

const CATEGORIES=['Supermercado','Restaurantes','Transporte','Hogar','Suscripciones','Ocio','Salud','Compras','Otros'];
const MAX_BYTES=8*1024*1024;
type Kind='expense'|'event';
type Capture={id:string;isReadable:boolean;kind:Kind;values:Record<string,string|number|null|undefined>;notes:string[];alreadySaved:string|null};

/** Revisión de un ticket o un cartel: lo leído se corrige aquí y solo se guarda al confirmar. */
export function DocumentCapture({file,upload,api,onClose,onSaved}:{file:File;upload:(file:File)=>Promise<Capture>;api:PanelApi;onClose:()=>void;onSaved:(message:string)=>Promise<void>}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [capture,setCapture]=useState<Capture|null>(null),[kind,setKind]=useState<Kind>('expense'),[preview,setPreview]=useState(''),[error,setError]=useState(''),[isBusy,setIsBusy]=useState(true),[isRepeated,setIsRepeated]=useState(false);
  useEffect(()=>{dialog.current?.showModal()},[]);
  useEffect(()=>{if(!file.type.startsWith('image/'))return;const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url)},[file]);
  useEffect(()=>{let isCurrent=true;
    if(file.size>MAX_BYTES){setError('El archivo pasa de 8 MB. Haz una foto más pequeña.');setIsBusy(false);return}
    upload(file).then(result=>{if(isCurrent){setCapture(result);setKind(result.kind)}}).catch(problem=>{if(isCurrent)setError(problem instanceof Error?problem.message:'No se pudo subir el archivo.')}).finally(()=>{if(isCurrent)setIsBusy(false)});
    return()=>{isCurrent=false}},[file,upload]);
  async function send(payload:object){
    setIsBusy(true);setError('');
    try{const {message}=await api('capture_result','POST',{id:capture!.id,...payload});await onSaved(message);onClose()}
    catch(problem){const text=problem instanceof Error?problem.message:'No se pudo guardar.';setError(text);if(text.includes('No es el mismo'))setIsRepeated(true)}
    finally{setIsBusy(false)}
  }
  function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const {accept_duplicate,time,...values}=Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>;
    void send({...values,kind,...(kind==='event'&&time?{local_datetime:`${values.date}T${time}`}:{}),accept_duplicate:accept_duplicate==='on'});
  }
  const value=(name:string)=>String(capture?.values[name]??''),[eventDate,eventTime='']=(value('local_datetime')||value('date')).split('T');
  return <dialog ref={dialog} className="add-dialog proposal-dialog" onClose={onClose} onCancel={e=>{if(isBusy)e.preventDefault()}} aria-labelledby="capture-title">
    <div className="card-heading"><h2 id="capture-title">Ticket o cartel</h2><button className="icon-button" disabled={isBusy&&!!capture} onClick={onClose} aria-label="Cerrar"><X size={18}/></button></div>
    {preview&&<img className="capture-preview" src={preview} alt="El documento que has subido"/>}
    {isBusy&&!capture&&<p className="empty" role="status">Leyendo el documento…</p>}
    {capture?.alreadySaved&&<><p className="notice" role="status">Este archivo ya lo habías subido: {capture.alreadySaved}</p><button className="secondary" onClick={onClose}>Vale</button></>}
    {capture&&!capture.alreadySaved&&<>
      <p className="proposal-intro">{capture.isReadable?'Revisa lo que he leído. Todavía no se ha guardado nada.':'No he podido leerlo: rellénalo tú. El archivo no se guarda.'}</p>
      {capture.notes.length>0&&<ul className="plan-notes">{capture.notes.map(note=><li key={note}>{note}</li>)}</ul>}
      <form className="proposal-fields" onSubmit={save} key={kind}>
        <label>Qué es<select value={kind} onChange={e=>setKind(e.target.value as Kind)}><option value="expense">Un gasto</option><option value="event">Un evento</option></select></label>
        {kind==='expense'?<>
          <label>Comercio<input name="description" maxLength={200} required defaultValue={capture.isReadable?value('description'):''}/></label>
          <label>Total (€)<input name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required defaultValue={value('amount')}/></label>
          <label>Fecha<input name="date" type="date" required defaultValue={capture.isReadable?value('date'):''}/></label>
          <label>Categoría<select name="category" defaultValue={value('category')||'Otros'}>{CATEGORIES.map(name=><option key={name}>{name}</option>)}</select></label>
        </>:<>
          <label>Evento<input name="title" maxLength={200} required defaultValue={value('title')}/></label>
          <label>Fecha<input name="date" type="date" required defaultValue={eventDate}/></label>
          <label>Hora (vacía: todo el día)<input name="time" type="time" defaultValue={eventTime}/></label>
        </>}
        {isRepeated&&<label className="checkbox-line"><input type="checkbox" name="accept_duplicate"/>No es el mismo: guárdalo igualmente</label>}
        {error&&<p className="error" role="alert">{error}</p>}
        <div className="proposal-actions"><button type="button" className="secondary" disabled={isBusy} onClick={()=>void send({action:'discard'})}>Descartar</button><button className="primary" disabled={isBusy}>{isBusy?'Guardando…':'Guardar'}</button></div>
      </form>
    </>}
    {error&&!capture&&<p className="error" role="alert">{error}</p>}
  </dialog>;
}
