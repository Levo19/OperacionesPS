const {Client}=require('pg');const fs=require('fs');
const PASS=process.env.PGPASS||fs.readFileSync('.pgpass','utf8').trim();
const c=new Client({host:'aws-1-us-west-2.pooler.supabase.com',port:5432,user:'postgres.lintmcxqxnrholslatul',password:PASS,database:'postgres',ssl:{rejectUnauthorized:false}});
const J=x=>JSON.stringify(x);let pass=true;
const chk=(l,cond,g)=>{console.log((cond?'✓':'✗')+' '+l+(g!==undefined?'  → '+J(g):''));if(!cond)pass=false;};
const N=x=>Number(x);
(async()=>{await c.connect();try{await c.query('begin');
  // snapshot ANTES (con la vista vieja)
  const before=(await c.query("select coalesce(sum(te_debe),0) td, coalesce(sum(le_debo),0) ld, coalesce(sum(facturado),0) f, coalesce(sum(cobrado),0) cob, coalesce(sum(comprado),0) cmp, count(*)::int n from v_balance_agencias")).rows[0];

  // aplicar blindaje
  await c.query(fs.readFileSync('adic_sum_blindaje.sql','utf8'));

  // ── unit tests del helper ──
  const u=async(j)=> N((await c.query("select _adic_sum($1::jsonb) s",[j])).rows[0].s);
  chk("_adic_sum {a:10,b:5} = 15", await u('{"a":10,"b":5}')===15);
  chk("_adic_sum {a:10.5,b:4.25} = 14.75", await u('{"a":10.5,"b":4.25}')===14.75);
  chk("_adic_sum ignora texto {muelle:10, nota:'efectivo'} = 10", await u('{"muelle":10,"nota":"efectivo"}')===10);
  chk("_adic_sum string numérica {a:'7'} = 7", await u('{"a":"7"}')===7);
  chk("_adic_sum texto puro {a:'abc'} = 0", await u('{"a":"abc"}')===0);
  chk("_adic_sum negativo {a:-3,b:5} = 2", await u('{"a":-3,"b":5}')===2);
  chk("_adic_sum vacío {} = 0", await u('{}')===0);
  chk("_adic_sum null = 0", await u(null)===0);
  chk("_adic_sum bool/obj ignorados {a:true,b:{x:1},c:9} = 9", await u('{"a":true,"b":{"x":1},"c":9}')===9);

  // ── no-regresión: balance IDÉNTICO (todo el dato real es numérico) ──
  const after=(await c.query("select coalesce(sum(te_debe),0) td, coalesce(sum(le_debo),0) ld, coalesce(sum(facturado),0) f, coalesce(sum(cobrado),0) cob, coalesce(sum(comprado),0) cmp, count(*)::int n from v_balance_agencias")).rows[0];
  chk("no-regresión: te_debe idéntico", N(before.td)===N(after.td), {before:before.td,after:after.td});
  chk("no-regresión: le_debo idéntico", N(before.ld)===N(after.ld), {before:before.ld,after:after.ld});
  chk("no-regresión: facturado idéntico", N(before.f)===N(after.f), {before:before.f,after:after.f});
  chk("no-regresión: cobrado idéntico", N(before.cob)===N(after.cob));
  chk("no-regresión: comprado idéntico", N(before.cmp)===N(after.cmp));
  chk("no-regresión: nº agencias idéntico", before.n===after.n, {before:before.n,after:after.n});

  // ── prueba de estrés: meter TEXTO en adicionales de un mov de agencia real y confirmar que NO revienta ──
  await c.query('savepoint s');
  const ag=(await c.query("select id from contactos where tipo='agencia' limit 1")).rows[0].id;
  // mov de agencia con adicionales MIXTO: numero + string-num + texto
  await c.query(`insert into movimientos(id,operacion_id,tipo,contacto_id,nombre_contacto,cant_pax,precio_unit,monto_total,operador,registrado_at,estado,adicionales)
    values('ZT-ADIC','PASE_DIRECTO','Agencia',$1,'Ztest',1,100,100,'t',now(),'Registrado','{"muelle":10,"local":"5","nota":"pago en efectivo por la agencia"}'::jsonb)`,[ag]);
  let cargo, ok=true, errmsg='';
  try{
    cargo=N((await c.query("select facturado from v_balance_agencias where id=$1",[ag])).rows[0].facturado);
  }catch(e){ok=false;errmsg=e.message;}
  chk("estrés: vista NO revienta con texto en adicionales", ok, ok?undefined:errmsg);
  // el cargo del mov ZT-ADIC debe sumar 100 + 10 + 5 = 115 (ignora la nota)
  const solo=N((await c.query("select coalesce(m.monto_total,0)+_adic_sum(m.adicionales) cargo from movimientos m where id='ZT-ADIC'")).rows[0].cargo);
  chk("estrés: cargo = 100 + 10 + 5 = 115 (ignora la nota de texto)", solo===115, {cargo:solo});
  await c.query('rollback to savepoint s');

  // ── get_lanchas_dia sigue vivo (usa _adic_sum) ──
  const adUid=(await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0].u;
  await c.query("select set_config('request.jwt.claims',$1,true)",[J({sub:adUid,role:'authenticated'})]);
  let gld=true;try{await c.query("select get_lanchas_dia((now() at time zone 'America/Lima')::date)");}catch(e){gld=false;}
  chk("get_lanchas_dia sigue funcionando con el helper blindado", gld);

  if(pass){await c.query('commit');console.log('\n✅ COMMIT — _adic_sum blindado + v_balance_agencias usa el helper.');}
  else{await c.query('rollback');console.log('\n❌ rollback — NO aplicado');process.exitCode=1;}
}catch(e){await c.query('rollback').catch(()=>{});console.error('❌ FATAL',e.message);process.exitCode=1;}finally{await c.end();}})();
