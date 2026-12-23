import {useCallback,useEffect,useState,type FormEvent} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {Check,AlertCircle} from 'lucide-react';

const FACTOR_NAME='Aplicación de verificación';
const WRONG_CODE='El código no es correcto o ha caducado. Escribe el que muestra ahora la aplicación.';
type Enrolment={factorId:string;qrCode:string;secret:string};

/** Pide el código de la aplicación cuando la contraseña ya era correcta y la cuenta tiene la verificación activada. */
export function SecondStepScreen({supabase,onCancel}:{supabase:SupabaseClient;onCancel:()=>void}) {
  const [code,setCode]=useState(''),[isBusy,setIsBusy]=useState(false),[problem,setProblem]=useState('');
  async function submit(e:FormEvent){
    e.preventDefault();setIsBusy(true);setProblem('');
    const {data:factors,error:factorsError}=await supabase.auth.mfa.listFactors();
    const factor=factors?.totp[0];
    if(factorsError||!factor){setProblem('No se pudo comprobar tu verificación en dos pasos. Inténtalo de nuevo.');setIsBusy(false);return}
    const {error}=await supabase.auth.mfa.challengeAndVerify({factorId:factor.id,code:code.trim()});
    setIsBusy(false);setCode('');
    // Si sale bien, la sesión pasa a aal2 y el panel se abre solo por el cambio de sesión.
    if(error)setProblem(WRONG_CODE);
  }
  return <div className="login-screen"><div className="login-card"><span className="eyebrow">ACCESO SEGURO</span><h2>Verificación en dos pasos</h2><p>Escribe el código de seis cifras de tu aplicación de verificación.</p>
    <form onSubmit={submit}><label htmlFor="second-step-code">Código</label><input id="second-step-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))} required autoFocus/>
      <button className="primary full" disabled={isBusy||code.length!==6}>{isBusy?'Un momento…':'Verificar'}</button>
      <button type="button" className="secondary full" onClick={onCancel}>Cancelar</button></form>
    {problem&&<p className="error" role="alert">{problem}</p>}
  </div></div>;
}

/** Ajustes: activar o quitar la verificación en dos pasos y cerrar el resto de sesiones. */
export function SecurityCard({supabase}:{supabase:SupabaseClient}) {
  const [activeFactorId,setActiveFactorId]=useState<string|null|undefined>(undefined),[enrolment,setEnrolment]=useState<Enrolment|null>(null);
  const [code,setCode]=useState(''),[isBusy,setIsBusy]=useState(false),[message,setMessage]=useState(''),[problem,setProblem]=useState('');
  const load=useCallback(async()=>{
    const {data,error}=await supabase.auth.mfa.listFactors();
    if(error)setProblem('No se pudo consultar la verificación en dos pasos.');else setActiveFactorId(data.totp[0]?.id??null);
  },[supabase]);
  useEffect(()=>{void load()},[load]);
  async function run(work:()=>Promise<string|void>,failure:string){
    setIsBusy(true);setMessage('');setProblem('');
    try{const done=await work();if(done)setMessage(done)}catch(e){setProblem(e instanceof Error&&e.message?e.message:failure)}
    finally{setIsBusy(false)}
  }
  const startEnrolment=()=>run(async()=>{
    // Un alta abandonada deja un factor sin confirmar con el mismo nombre, y Supabase no deja repetirlo.
    const {data:all}=await supabase.auth.mfa.listFactors();
    for(const factor of all?.all??[])if(factor.status==='unverified')await supabase.auth.mfa.unenroll({factorId:factor.id});
    const {data,error}=await supabase.auth.mfa.enroll({factorType:'totp',friendlyName:FACTOR_NAME});
    if(error||!data)throw new Error('No se pudo preparar la verificación en dos pasos. Inténtalo de nuevo.');
    setEnrolment({factorId:data.id,qrCode:data.totp.qr_code,secret:data.totp.secret});
  },'No se pudo preparar la verificación en dos pasos.');
  const confirmEnrolment=(e:FormEvent)=>{e.preventDefault();void run(async()=>{
    const {error}=await supabase.auth.mfa.challengeAndVerify({factorId:enrolment!.factorId,code:code.trim()});
    if(error)throw new Error(WRONG_CODE);
    setEnrolment(null);setCode('');await load();return 'Verificación en dos pasos activada.';
  },WRONG_CODE)};
  const disable=()=>{
    if(!window.confirm('Sin la verificación en dos pasos, la contraseña vuelve a ser lo único que protege el panel. ¿Quitarla?'))return;
    void run(async()=>{
      const {error}=await supabase.auth.mfa.unenroll({factorId:activeFactorId!});
      if(error)throw new Error('No se pudo quitar la verificación en dos pasos.');
      await load();return 'Verificación en dos pasos desactivada.';
    },'No se pudo quitar la verificación en dos pasos.');
  };
  const closeOtherSessions=()=>run(async()=>{
    const {error}=await supabase.auth.signOut({scope:'others'});
    if(error)throw new Error('No se pudieron cerrar las demás sesiones.');
    return 'He cerrado las sesiones abiertas en otros dispositivos. Esta sigue abierta.';
  },'No se pudieron cerrar las demás sesiones.');
  const isActive=typeof activeFactorId==='string';
  return <section className="card security-card" aria-labelledby="security-title"><div className="card-heading"><h2 id="security-title">Seguridad</h2>{isActive&&<span className="connected"><span className="status-dot"/> Activada</span>}</div>
    {problem&&<div className="alert" role="alert"><AlertCircle size={18}/><span>{problem}</span></div>}
    {message&&<div className="notice" role="status"><Check size={17}/>{message}</div>}
    <h3>Verificación en dos pasos</h3>
    {activeFactorId===undefined&&!problem?<p className="settings-text">Cargando…</p>:enrolment?<form className="stack-form" onSubmit={confirmEnrolment}>
      <p className="settings-text">Escanea el código con una aplicación de verificación (Google Authenticator, Authy, 1Password…) o escribe esta clave a mano: <code>{enrolment.secret}</code></p>
      <img src={enrolment.qrCode} alt="Código QR para la aplicación de verificación" width={180} height={180}/>
      <label htmlFor="enrolment-code">Código de seis cifras que muestra la aplicación</label>
      <input id="enrolment-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))} required/>
      <div className="form-row"><button className="primary" disabled={isBusy||code.length!==6}>Activar</button><button type="button" className="secondary" disabled={isBusy} onClick={()=>{setEnrolment(null);setCode('')}}>Cancelar</button></div>
    </form>:isActive?<>
      <p className="settings-text">Al entrar, además de la contraseña te pediré el código de tu aplicación. Si pierdes el móvil, hay que quitar el factor desde Supabase (Authentication → Users).</p>
      <button className="secondary danger" disabled={isBusy} onClick={disable}>Quitar la verificación</button>
    </>:<>
      <p className="settings-text">Añade un código de tu móvil al entrar, para que la contraseña sola no dé acceso al panel.</p>
      <button className="primary" disabled={isBusy} onClick={()=>void startEnrolment()}>Activar la verificación en dos pasos</button>
    </>}
    <h3>Sesiones</h3>
    <p className="settings-text">Cierra el panel en cualquier otro móvil u ordenador donde lo hayas abierto. Esta sesión no se toca.</p>
    <button className="secondary" disabled={isBusy} onClick={()=>void closeOtherSessions()}>Cerrar las demás sesiones</button>
  </section>;
}
