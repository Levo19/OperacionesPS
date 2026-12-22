const {Client}=require('pg');const fs=require('fs');
const PASS=process.env.PGPASS||fs.readFileSync('.pgpass','utf8').trim();
const c=new Client({host:'aws-1-us-west-2.pooler.supabase.com',port:5432,user:'postgres.lintmcxqxnrholslatul',password:PASS,database:'postgres',ssl:{rejectUnauthorized:false}});
const J=x=>JSON.stringify(x);let pass=true;
const chk=(l,cond,g)=>{console.log((cond?'✓':'✗')+' '+l+(g!==undefined?'  → '+J(g):''));if(!cond)pass=false;};
(async()=>{await c.connect();try{await c.query('begin');
await c.query(fs.readFileSync('pase_monto_origen.sql','utf8'));
const adUid=(await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0].u;
await c.query("select set_config('request.jwt.claims',$1,true)",[J({sub:adUid,role:'authenticated'})]);

// ---- TEST del blindaje (savepoint) ----
await c.query('savepoint t');
await c.query("insert into contactos(id,nombre,tipo,precio_defecto,activo) values('ZT-AG','Agencia T','agencia',40,true),('ZT-AL','Aliado T','aliado',0,true) on conflict (id) do update set tipo=excluded.tipo,precio_defecto=excluded.precio_defecto");
// pase directo origen AGENCIA sin monto → debe calcular 40×3=120
const p1=(await c.query("select registrar_pase_directo('ZT-AG','Agencia T','ZT-AL',3,'op',null,'zt-pm-1') id")).rows[0].id;
const m1=(await c.query("select precio_unit,monto_total from movimientos where id=$1",[p1])).rows[0];
chk('pase directo origen AGENCIA → monto = 40×3 = 120', Number(m1.monto_total)===120 && Number(m1.precio_unit)===40, m1);
// pase directo origen ALIADO → 0
const p2=(await c.query("select registrar_pase_directo('ZT-AL','Aliado T','ZT-AL',2,'op',null,'zt-pm-2') id")).rows[0].id;
const m2=(await c.query("select monto_total from movimientos where id=$1",[p2])).rows[0];
chk('pase directo origen ALIADO → monto 0 (no se cobra)', Number(m2.monto_total)===0, m2);
// pase_desde_reserva con monto explícito (comisionado) → se respeta
await c.query("insert into reservas(id,estado,creado_por) values('ZT-RES','Pendiente','t') on conflict (id) do nothing");
const p3=(await c.query("select pase_desde_reserva('ZT-RES','ZT-AG','Agencia T','ZT-AL',2,50,100,'op',null,'zt-pm-3') id")).rows[0].id;
const m3=(await c.query("select monto_total from movimientos where id=$1",[p3])).rows[0];
chk('pase_desde_reserva con monto explícito 100 → se respeta', Number(m3.monto_total)===100, m3);
// pase_desde_reserva SIN monto, origen agencia → calcula 40×4=160
const p4=(await c.query("select pase_desde_reserva('ZT-RES','ZT-AG','Agencia T','ZT-AL',4,0,0,'op',null,'zt-pm-4') id")).rows[0].id;
const m4=(await c.query("select monto_total from movimientos where id=$1",[p4])).rows[0];
chk('pase_desde_reserva sin monto, origen agencia → 40×4 = 160', Number(m4.monto_total)===160, m4);
await c.query('rollback to savepoint t');

// ---- BACKFILL (real) + verificación de balance ----
const before=Number((await c.query("select coalesce(sum(te_debe),0) t from v_balance_agencias")).rows[0].t);
const esperado=Number((await c.query(`select coalesce(sum(co.precio_defecto*m.cant_pax),0) s
  from movimientos m join contactos co on co.id=m.contacto_id and co.tipo='agencia'
  where m.tipo='Aliado(PaseOut)' and coalesce(m.monto_total,0)=0 and coalesce(co.precio_defecto,0)>0`)).rows[0].s);
const bf=await c.query(`update movimientos m set monto_total=co.precio_defecto*m.cant_pax, precio_unit=co.precio_defecto
  from contactos co where co.id=m.contacto_id and co.tipo='agencia'
    and m.tipo='Aliado(PaseOut)' and coalesce(m.monto_total,0)=0 and coalesce(co.precio_defecto,0)>0`);
const after=Number((await c.query("select coalesce(sum(te_debe),0) t from v_balance_agencias")).rows[0].t);
chk('backfill: '+bf.rowCount+' pases corregidos', bf.rowCount===55, bf.rowCount);
chk('te_debe subió EXACTAMENTE S/'+esperado.toFixed(2)+' (corrección esperada)', Math.abs((after-before)-esperado)<0.01, {before,after,delta:(after-before).toFixed(2),esperado:esperado.toFixed(2)});

if(pass){await c.query('commit');console.log('\n✅ COMMIT — blindaje + backfill aplicados.');}
else{await c.query('rollback');console.log('\n❌ rollback — NO aplicado');process.exitCode=1;}
}catch(e){await c.query('rollback').catch(()=>{});console.error('❌',e.message);process.exitCode=1;}finally{await c.end();}})();
