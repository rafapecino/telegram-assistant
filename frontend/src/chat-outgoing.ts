// Mensajes del chat que se han escrito pero el servidor aún no ha confirmado. Se enseñan siempre, enviándose o fallidos,
// y se guardan en la pestaña: ni un error ni recargar la página hacen desaparecer lo que se escribió.
export type OutgoingMessage={requestId:string;text:string;status:'sending'|'failed';error?:string;canRetry:boolean};
const STORAGE_KEY='assistant-chat-outgoing';
type SavedMessage={request_id?:string};

/** Los que el servidor ya tiene guardados dejan de ser pendientes: el panel recibe su versión definitiva. */
export const withoutSaved=(outgoing:OutgoingMessage[],saved:SavedMessage[]):OutgoingMessage[]=>{
  const savedIds=new Set(saved.flatMap(message=>message.request_id?[message.request_id]:[]));
  return outgoing.filter(message=>!savedIds.has(message.requestId));
};

/** Al recargar no se sabe cómo acabó lo que iba en camino: se ofrece reintentarlo, que el servidor no repite lo ya hecho. */
export function readOutgoing(storage:Pick<Storage,'getItem'>=sessionStorage):OutgoingMessage[]{
  try{
    const stored=JSON.parse(storage.getItem(STORAGE_KEY)??'[]');
    if(!Array.isArray(stored))return [];
    return stored.filter(item=>typeof item?.requestId==='string'&&typeof item.text==='string').map(item=>
      item.status==='sending'?{...item,status:'failed',error:'No se llegó a confirmar el envío.',canRetry:true}:item);
  }catch{
    // Un valor corrupto no puede impedir abrir el chat: se parte de cero.
    return [];
  }
}

export function writeOutgoing(outgoing:OutgoingMessage[],storage:Pick<Storage,'setItem'|'removeItem'>=sessionStorage){
  try{
    if(outgoing.length)storage.setItem(STORAGE_KEY,JSON.stringify(outgoing));else storage.removeItem(STORAGE_KEY);
  }catch(error){
    // Sin almacenamiento (modo privado, cuota llena) el chat sigue funcionando; solo no sobrevive a una recarga.
    console.warn('No se pudieron guardar los mensajes pendientes del chat',error);
  }
}
