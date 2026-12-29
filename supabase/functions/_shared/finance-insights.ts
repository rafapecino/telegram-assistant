import type {SupabaseClient} from 'npm:@supabase/supabase-js@2.117.3';
import {addDaysToDate} from './madrid-time.ts';
/** Páginas pequeñas para no confundir el límite de filas de PostgREST con el total real. */
export async function loadFinanceInsightExpenses(db:SupabaseClient,today:string){
  const expenses:Record<string,unknown>[]=[],from=addDaysToDate(today,-120);
  let total:number|null=null;
  for(let offset=0;offset<2000;offset+=500){
    const {data,error,count}=await db.from('expenses').select('id,booking_date,description,amount,category',{count:'exact'})
      .is('duplicate_of',null).gte('booking_date',from).lte('booking_date',today).order('booking_date',{ascending:false}).order('id',{ascending:false}).range(offset,offset+499);
    if(error)throw error;
    if(typeof count==='number')total=count;
    const page=data??[];expenses.push(...page);
    if(page.length<500||(total!==null&&expenses.length>=total))break;
  }
  return {expenses,truncated:total===null?expenses.length>=2000:expenses.length<total};
}
/** Todos los gastos o ingresos desde `from`: con un tope fijo de filas, el gráfico de 90 días perdía la mitad. */
export async function loadMovementsSince(db:SupabaseClient,table:'expenses'|'incomes',columns:string,from:string,{includeLinked=false}={}){
  const rows:Record<string,unknown>[]=[];
  for(;;){
    let query=db.from(table).select(columns,{count:'exact'}).gte('booking_date',from);
    // Un gasto apuntado a mano y enlazado con el del banco es el mismo gasto: no cuenta dos veces (duplicate-expenses.ts).
    if(table==='expenses'&&!includeLinked)query=query.is('duplicate_of',null);
    const {data,error,count}=await query.order('booking_date',{ascending:false}).order('id',{ascending:false}).range(rows.length,rows.length+499);
    if(error)throw error;
    const page=(data??[]) as unknown as Record<string,unknown>[];rows.push(...page);
    // Se avanza por lo recibido y hasta el total: el servidor puede devolver menos filas por página de las pedidas.
    if(page.length===0||rows.length>=(count??0))return rows;
  }
}
