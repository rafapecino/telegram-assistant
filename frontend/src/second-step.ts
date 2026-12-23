import type {Session} from '@supabase/supabase-js';

/** Nivel de garantía del token: `aal1` con solo la contraseña, `aal2` tras el código de la aplicación. */
export function assuranceLevelOf(accessToken:string):string|null{
  try{
    const payload=JSON.parse(atob(accessToken.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
    return typeof payload.aal==='string'?payload.aal:null;
  }catch{return null}
}

/** Hay un factor verificado y la sesión aún no ha pasado el código: el panel no debe enseñarse todavía. */
export function isSecondStepPending(session:Session|null):boolean{
  if(!session)return false;
  const hasVerifiedFactor=(session.user.factors??[]).some(factor=>factor.factor_type==='totp'&&factor.status==='verified');
  return hasVerifiedFactor&&assuranceLevelOf(session.access_token)!=='aal2';
}
