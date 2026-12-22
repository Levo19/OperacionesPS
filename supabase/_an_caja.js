const { Client } = require('pg'); const fs = require('fs');
const PASS = process.env.PGPASS || fs.readFileSync(__dirname + '/.pgpass', 'utf8').trim();
const c = new Client({ host: 'aws-1-us-west-2.pooler.supabase.com', port: 5432, user: 'postgres.lintmcxqxnrholslatul', password: PASS, database: 'postgres', ssl: { rejectUnauthorized: false } });
(async()=>{ await c.connect();
  // 1) días recientes con cobros ligados a un movimiento
  const dias = await c.query(`
    select (k.ts at time zone 'America/Lima')::date d,
           count(*) filter (where k.movimiento_id is not null and k.movimiento_id<>'') con_mov,
           count(*) total
    from caja_operador k
    where k.ts > now() - interval '20 days'
    group by 1 order by 1 desc limit 8`);
  console.log('== cobros por día (con_mov = ligados a movimiento) ==');
  dias.rows.forEach(r=>console.log(r.d.toISOString().slice(0,10), 'con_mov='+r.con_mov, 'total='+r.total));

  // 2) toma el día más reciente con con_mov>0 y desglosa cada cobro ligado a mov: ¿el mov es pase (op null/PASE_DIRECTO) o de operación?
  const dTarget = dias.rows.find(r=>r.con_mov>0);
  if(!dTarget){ console.log('no hay cobros ligados a mov'); await c.end(); return; }
  const dia = dTarget.d.toISOString().slice(0,10);
  console.log('\n== desglose día', dia, '==');
  const det = await c.query(`
    select k.id, k.categoria, k.monto, k.movimiento_id, coalesce(k.operacion_id,'(null)') k_op,
           m.tipo mov_tipo, coalesce(m.operacion_id,'(null)') mov_op,
           (m.operacion_id in (select id from operaciones where fecha=$1::date)) mov_es_del_dia
    from caja_operador k
    left join movimientos m on m.id=k.movimiento_id
    where (k.ts at time zone 'America/Lima')::date = $1::date
      and k.movimiento_id is not null and k.movimiento_id<>''
    order by m.tipo`, [dia]);
  det.rows.forEach(r=>console.log(`  cob ${r.id} ${r.categoria} S/${r.monto} mov_tipo=${r.mov_tipo||'?'} mov_op=${r.mov_op} del_dia=${r.mov_es_del_dia}`));

  // 3) llama get_lanchas_dia y cuenta cuántos cobros aparecen en op.caja vs caja_suelta vs pases._caja
  const g = await c.query(`select get_lanchas_dia($1::date) r`, [dia]);
  const R = g.rows[0].r;
  const inOps = []; (R.operaciones||[]).forEach(o=>(o.caja||[]).forEach(x=>inOps.push(x.id_transaccion||x.id_movimiento)));
  const inSuelta = (R.caja_suelta||[]).map(x=>x.id_transaccion);
  const inPases = []; (R.pases_sueltos||[]).forEach(p=>(p._caja||[]).forEach(x=>inPases.push(p.id_mov)));
  console.log('\n== buckets get_lanchas_dia ==');
  console.log('op.caja filas:', inOps.length, '| caja_suelta filas:', inSuelta.length, '| pases con _caja:', new Set(inPases).size);
  console.log('caja_suelta ids:', JSON.stringify(inSuelta.slice(0,10)));
  await c.end();
})().catch(e=>{console.error(e.message);process.exit(1)});
