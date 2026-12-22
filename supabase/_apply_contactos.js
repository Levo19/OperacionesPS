const {Client}=require('pg');const fs=require('fs');
const PASS=process.env.PGPASS||fs.readFileSync('.pgpass','utf8').trim();
const c=new Client({host:'aws-1-us-west-2.pooler.supabase.com',port:5432,user:'postgres.lintmcxqxnrholslatul',password:PASS,database:'postgres',ssl:{rejectUnauthorized:false}});
const J=x=>JSON.stringify(x);let pass=true;
const chk=(l,cond,g)=>{console.log((cond?'✓':'✗')+' '+l+(g!==undefined?'  → '+J(g):''));if(!cond)pass=false;};
const N=x=>Number(x);
(async()=>{await c.connect();try{await c.query('begin');
  const before=(await c.query("select coalesce(sum(te_debe),0) td, coalesce(sum(le_debo),0) ld, coalesce(sum(facturado),0) f from v_balance_agencias")).rows[0];
  const cntBefore=N((await c.query("select count(*) n from contactos")).rows[0].n);

  await c.query(fs.readFileSync('contactos_dedup_unique.sql','utf8'));

  // ── dedup efectivo ──
  const dups=(await c.query("select _norm_nom(nombre) nn, tipo, count(*)::int n from contactos group by _norm_nom(nombre),tipo having count(*)>1")).rows;
  chk('sin duplicados (nombre-norm, tipo) tras dedup', dups.length===0, dups);
  const g6=(await c.query("select count(*)::int n from contactos where nombre ilike 'grupo 6 pax'")).rows[0].n;
  const jn=(await c.query("select count(*)::int n from contactos where nombre ilike 'jenni' and tipo='agencia'")).rows[0].n;
  chk('Grupo 6 Pax → 1 fila', g6===1, {n:g6});
  chk('Jenni agencia → 1 fila', jn===1, {n:jn});
  chk('sobreviviente Grupo 6 Pax = CON-1000014', (await c.query("select id from contactos where nombre ilike 'grupo 6 pax'")).rows[0].id==='CON-1000014');
  chk('se borraron 2 filas (2 dups)', N((await c.query("select count(*) n from contactos")).rows[0].n)===cntBefore-2);

  // ── índice único ──
  chk('índice único uq_contactos_nombre_tipo existe', N((await c.query("select count(*) n from pg_indexes where indexname='uq_contactos_nombre_tipo'")).rows[0].n)===1);

  // ── no-regresión balance ──
  const after=(await c.query("select coalesce(sum(te_debe),0) td, coalesce(sum(le_debo),0) ld, coalesce(sum(facturado),0) f from v_balance_agencias")).rows[0];
  chk('no-regresión balance idéntico', N(before.td)===N(after.td)&&N(before.ld)===N(after.ld)&&N(before.f)===N(after.f), {before,after});

  // ── auth admin para RPCs ──
  const adUid=(await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0].u;
  await c.query("select set_config('request.jwt.claims',$1,true)",[J({sub:adUid,role:'authenticated'})]);

  // ── idempotencia single: recrear existente NO duplica ──
  await c.query('savepoint s1');
  const n0=N((await c.query("select count(*) n from contactos")).rows[0].n);
  const idExist=(await c.query("select admin_crear_contacto('grupo 6 pax','Agencia',25) id")).rows[0].id;
  chk('idempotente: crear "grupo 6 pax"/Agencia devuelve el existente CON-1000014', idExist==='CON-1000014', {idExist});
  chk('idempotente: NO creó fila nueva', N((await c.query("select count(*) n from contactos")).rows[0].n)===n0);
  await c.query('rollback to savepoint s1');

  // ── normalización: espacios + case ──
  await c.query('savepoint s2');
  const idA=(await c.query("select admin_crear_contacto('   six   pasanger  ','Agencia',20) id")).rows[0].id;
  const nomA=(await c.query("select nombre from contactos where id=$1",[idA])).rows[0].nombre;
  chk('normaliza: "  six   pasanger " → "SIX PASANGER" (trim + colapsa + MAYÚS)', nomA==='SIX PASANGER', {nomA});
  const idB=(await c.query("select admin_crear_contacto('SIX PASANGER','Agencia',20) id")).rows[0].id;
  const idC=(await c.query("select admin_crear_contacto('Six  Pasanger','Agencia',20) id")).rows[0].id;
  chk('case/space-insensitive: 3 variantes → mismo id', idA===idB && idB===idC, {idA,idB,idC});
  await c.query('rollback to savepoint s2');

  // ── multi-tipo ──
  await c.query('savepoint s3');
  const out=(await c.query(`select admin_crear_contacto_multi('almora tours 2', '[{"tipo":"Agencia","precio":30},{"tipo":"Aliado","precio":99}]'::jsonb) j`)).rows[0].j;
  chk('multi: crea 2 filas (agencia+aliado)', out.length===2, out);
  const ag=out.find(x=>x.tipo==='agencia'), al=out.find(x=>x.tipo==='aliado');
  chk('multi: agencia precio 30', ag&&N(ag.precio)===30, ag);
  chk('multi: aliado precio FORZADO a 0 (ignora 99)', al&&N(al.precio)===0, al);
  chk('multi: nombre en MAYÚS "ALMORA TOURS 2"', ag&&ag.nombre==='ALMORA TOURS 2');
  const alPrec=N((await c.query("select precio_defecto from contactos where id=$1",[al.id])).rows[0].precio_defecto);
  chk('multi: fila aliado guardada con precio 0', alPrec===0, {alPrec});
  // re-llamar = idempotente
  const out2=(await c.query(`select admin_crear_contacto_multi('ALMORA  TOURS 2', '[{"tipo":"Agencia","precio":30},{"tipo":"Aliado","precio":0}]'::jsonb) j`)).rows[0].j;
  chk('multi idempotente: re-llamar devuelve MISMOS ids', out2.find(x=>x.tipo==='agencia').id===ag.id && out2.find(x=>x.tipo==='aliado').id===al.id, {out2});
  await c.query('rollback to savepoint s3');

  // ── libre rechazado en multi ──
  await c.query('savepoint s4');
  let libreRej=false;
  try{ await c.query(`select admin_crear_contacto_multi('publico x','[{"tipo":"Libre","precio":10}]'::jsonb)`);}catch(e){libreRej=/LIBRE_NO_PERMITIDO/.test(e.message);}
  chk('multi: Libre rechazado (LIBRE_NO_PERMITIDO)', libreRej);
  await c.query('rollback to savepoint s4');

  // ── índice bloquea insert directo duplicado ──
  await c.query('savepoint s5');
  let idxBlock=false;
  try{ await c.query("insert into contactos(id,nombre,tipo,precio_defecto) values('ZT-DUP','GRUPO 6 PAX','agencia',25)");}catch(e){idxBlock=/uq_contactos_nombre_tipo|duplicate key/.test(e.message);}
  chk('índice bloquea INSERT directo de duplicado (GRUPO 6 PAX/agencia)', idxBlock);
  await c.query('rollback to savepoint s5');

  if(pass){await c.query('commit');console.log('\n✅ COMMIT — dedup + índice único + RPCs idempotentes (single/multi/editar).');}
  else{await c.query('rollback');console.log('\n❌ rollback — NO aplicado');process.exitCode=1;}
}catch(e){await c.query('rollback').catch(()=>{});console.error('❌ FATAL',e.message);process.exitCode=1;}finally{await c.end();}})();
