const {Client}=require('pg');const fs=require('fs');
const PASS=process.env.PGPASS||fs.readFileSync('.pgpass','utf8').trim();
const c=new Client({host:'aws-1-us-west-2.pooler.supabase.com',port:5432,user:'postgres.lintmcxqxnrholslatul',password:PASS,database:'postgres',ssl:{rejectUnauthorized:false}});
const J=x=>JSON.stringify(x);
(async()=>{await c.connect();try{await c.query('begin');
const adUid=(await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0].u;
await c.query("select set_config('request.jwt.claims',$1,true)",[J({sub:adUid,role:'authenticated'})]);
// ---- INVARIANTES money ANTES ----
const snap=async()=>{
  const al=(await c.query("select get_balance_aliados() j")).rows[0].j.totales;
  const ag=(await c.query("select coalesce(sum(te_debe),0) td, coalesce(sum(le_debo),0) ld, coalesce(sum(facturado),0) f, coalesce(sum(comprado),0) cmp from v_balance_agencias")).rows[0];
  return {ali_td:al.te_deben, ali_ld:al.les_debes, ag_td:Number(ag.td), ag_ld:Number(ag.ld), ag_f:Number(ag.f), ag_cmp:Number(ag.cmp)};
};
const before=await snap();
console.log('ANTES :',J(before));

// ---- LIMPIEZA ----
const r1=await c.query("update movimientos set tipo=trim(tipo) where tipo <> trim(tipo)");            // 'Agencia ' → 'Agencia'
const r2=await c.query("update movimientos set tipo='Aliado(PaseIn)' where tipo='Aliado'");            // legado → canónico (las vistas ya lo tratan igual)
const r3=await c.query("update movimientos set tipo='Libre' where tipo='Directo'");                    // legado → Libre
const r4=await c.query("update caja_operador set metodo_pago='Yape_Plin' where metodo_pago='Yape'");   // método inconsistente
// también: normalizar cualquier metodo/estado con espacios sobrantes
const r5=await c.query("update movimientos set estado=trim(estado) where estado is not null and estado <> trim(estado)");
const r6=await c.query("update caja_operador set metodo_pago=trim(metodo_pago) where metodo_pago is not null and metodo_pago <> trim(metodo_pago)");
console.log('tipo trim:',r1.rowCount,'| Aliado→PaseIn:',r2.rowCount,'| Directo→Libre:',r3.rowCount,'| Yape→Yape_Plin:',r4.rowCount,'| estado trim:',r5.rowCount,'| metodo trim:',r6.rowCount);

// ---- INVARIANTES money DESPUÉS ----
const after=await snap();
console.log('DESPUÉS:',J(after));
const igual=JSON.stringify(before)===JSON.stringify(after);
console.log(igual?'✓ balances IDÉNTICOS (limpieza segura)':'✗ ⚠ BALANCES CAMBIARON — rollback');

// tipos finales
console.log('== tipos tras limpieza =='); (await c.query("select tipo,count(*)::int n from movimientos group by tipo order by n desc")).rows.forEach(x=>console.log('  '+x.tipo+': '+x.n));
console.log('== métodos tras limpieza =='); (await c.query("select metodo_pago,count(*)::int n from caja_operador group by metodo_pago order by n desc")).rows.forEach(x=>console.log('  '+(x.metodo_pago||'(null)')+': '+x.n));

if(igual){await c.query('commit');console.log('\n✅ COMMIT — datos limpios, balances intactos.');}
else{await c.query('rollback');console.log('\n❌ rollback — NO se aplicó (protección de dinero).');process.exitCode=1;}
}catch(e){await c.query('rollback').catch(()=>{});console.error('❌',e.message);process.exitCode=1;}finally{await c.end();}})();
