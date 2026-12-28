import test from 'node:test';
import assert from 'node:assert/strict';
import {readOutgoing,withoutSaved,writeOutgoing} from '../src/chat-outgoing.ts';

const memoryStorage=()=>{const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key),values}};
const failed={requestId:'a',text:'Apunta leche',status:'failed',error:'No se pudo completar la operación.',canRetry:true};

test('los mensajes pendientes sobreviven a una recarga',()=>{
  const storage=memoryStorage();
  writeOutgoing([failed],storage);
  assert.deepEqual(readOutgoing(storage),[failed]);
});

test('lo que iba en camino al recargar se ofrece reintentar, sin darlo por enviado ni por perdido',()=>{
  const storage=memoryStorage();
  writeOutgoing([{...failed,status:'sending',error:undefined}],storage);
  const [message]=readOutgoing(storage);
  assert.equal(message.status,'failed');
  assert.equal(message.canRetry,true);
  assert.match(message.error,/confirmar el envío/);
});

test('sin pendientes no queda nada guardado, y un valor corrupto no impide abrir el chat',()=>{
  const storage=memoryStorage();
  writeOutgoing([failed],storage);writeOutgoing([],storage);
  assert.equal(storage.values.size,0);
  assert.deepEqual(readOutgoing(storage),[]);
  assert.deepEqual(readOutgoing({getItem:()=>'{no es json'}),[]);
  assert.deepEqual(readOutgoing({getItem:()=>'{"a":1}'}),[]);
  assert.deepEqual(readOutgoing({getItem:()=>'[{"text":"sin identificador"},null,3]'}),[]);
});

test('si no se puede guardar, el chat sigue funcionando',()=>{
  const warn=console.warn;let warned=false;console.warn=()=>{warned=true};
  try{writeOutgoing([failed],{setItem(){throw new Error('cuota llena')},removeItem(){}});assert.equal(warned,true)}finally{console.warn=warn}
});

test('un mensaje que el servidor ya guardó deja de estar pendiente',()=>{
  const other={...failed,requestId:'b',text:'Otro'};
  assert.deepEqual(withoutSaved([failed,other],[{role:'user',request_id:'a'},{role:'assistant'}]),[other]);
  assert.deepEqual(withoutSaved([failed],[]),[failed]);
});
