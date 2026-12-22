const {Client}=require('pg');const fs=require('fs');
const PASS=process.env.PGPASS||fs.readFileSync('.pgpass','utf8').trim();
const c=new Client({host:'aws-1-us-west-2.pooler.supabase.com',port:5432,user:'postgres.lintmcxqxnrholslatul',password:PASS,database:'postgres',ssl:{rejectUnauthorized:false}});
const J=x=>JSON.stringify(x);let pass=true;
const chk=(l,cond,g)=>{console.log((cond?'✓':'✗')+' '+l+(g!==undefined?'  → '+J(g):''));if(!cond)pass=false;};
const N=x=>Number(x);
(async()=>{await c.connect();try{await c.query('begin');
  const adUid=(await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0].u;
  await c.query("select set_config('request.jwt.claims',$1,true)",[J({sub:adUid,role:'authenticated'})]);
  const agBefore=(await c.query("select coalesce(sum(te_debe),0) td, coalesce(sum(le_debo),0) ld, coalesce(sum(facturado),0) f, count(*)::int n from v_balance_agencias")).rows[0];
  const alBefore=(await c.query("select get_balance_aliados() j")).rows[0].j.totales;

  await c.query(fs.readFileSync('nombres_normalizar.sql','utf8'));

  chk('0 contactos sin normalizar', N((await c.query("select count(*) n from contactos where nombre <> _norm_disp(nombre)")).rows[0].n)===0);
  chk('0 movimientos.nombre_contacto sin normalizar', N((await c.query("select count(*) n from movimientos where nombre_contacto is not null and nombre_contacto <> _norm_disp(nombre_contacto)")).rows[0].n)===0);
  chk('"Almora tours" → "ALMORA TOURS"', (await c.query("select nombre from contactos where id='CON-12'")).rows[0].nombre==='ALMORA TOURS');
  const vsample=(await c.query("select nombre_contacto from movimientos where nombre_contacto ilike 'varios:%' limit 1")).rows[0];
  chk('Varios compuesto en MAYÚS', vsample && /^VARIOS:/.test(vsample.nombre_contacto), vsample&&vsample.nombre_contacto);

  const agAfter=(await c.query("select coalesce(sum(te_debe),0) td, coalesce(sum(le_debo),0) ld, coalesce(sum(facturado),0) f, count(*)::int n from v_balance_agencias")).rows[0];
  const alAfter=(await c.query("select get_balance_aliados() j")).rows[0].j.totales;
  chk('agencias: totales IDÉNTICOS', N(agBefore.td)===N(agAfter.td)&&N(agBefore.ld)===N(agAfter.ld)&&N(agBefore.f)===N(agAfter.f)&&agBefore.n===agAfter.n);
  chk('aliados: totales IDÉNTICOS', J(alBefore)===J(alAfter));

  // trigger (sin FK: usa PASE_DIRECTO)
  await c.query('savepoint s1');
  await c.query("insert into contactos(id,nombre,tipo,precio_defecto) values('ZT-TRG','  probando   trigger  ','agencia',10)");
  chk('trigger contactos: "  probando   trigger " → "PROBANDO TRIGGER"', (await c.query("select nombre from contactos where id='ZT-TRG'")).rows[0].nombre==='PROBANDO TRIGGER');
  await c.query("insert into movimientos(id,operacion_id,tipo,contacto_id,nombre_contacto,cant_pax,precio_unit,monto_total,operador,registrado_at,estado) values('ZT-MVN','PASE_DIRECTO','Libre',null,'  jose   luis ',1,10,10,'t',now(),'Embarcado')");
  chk('trigger movimientos INSERT: "  jose   luis " → "JOSE LUIS"', (await c.query("select nombre_contacto from movimientos where id='ZT-MVN'")).rows[0].nombre_contacto==='JOSE LUIS');
  await c.query("update movimientos set nombre_contacto='maria  fe' where id='ZT-MVN'");
  chk('trigger movimientos UPDATE: "maria  fe" → "MARIA FE"', (await c.query("select nombre_contacto from movimientos where id='ZT-MVN'")).rows[0].nombre_contacto==='MARIA FE');
  await c.query('rollback to savepoint s1');

  const idAlm=(await c.query("select admin_crear_contacto('almora TOURS','Agencia',25) id")).rows[0].id;
  chk('idempotente post-normalización: "almora TOURS"/Agencia → CON-12', idAlm==='CON-12', {idAlm});

  if(pass){await c.query('commit');console.log('\n✅ COMMIT — nombres normalizados (data + triggers), dinero intacto.');}
  else{await c.query('rollback');console.log('\n❌ rollback — NO aplicado');process.exitCode=1;}
}catch(e){await c.query('rollback').catch(()=>{});console.error('❌ FATAL',e.message);process.exitCode=1;}finally{await c.end();}})();
