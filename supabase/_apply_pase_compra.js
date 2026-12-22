const {Client}=require('pg');const fs=require('fs');
const PASS=process.env.PGPASS||fs.readFileSync('.pgpass','utf8').trim();
const c=new Client({host:'aws-1-us-west-2.pooler.supabase.com',port:5432,user:'postgres.lintmcxqxnrholslatul',password:PASS,database:'postgres',ssl:{rejectUnauthorized:false}});
const J=x=>JSON.stringify(x);let pass=true;
const chk=(l,cond,g)=>{console.log((cond?'✓':'✗')+' '+l+(g!==undefined?'  → '+J(g):''));if(!cond)pass=false;};
(async()=>{await c.connect();try{await c.query('begin');
// 1) convertir_pase_compra + vista
await c.query(fs.readFileSync('pase_compra_fix.sql','utf8'));
// 2) parchar get_balance_aliados (consumidor real): 3 cambios de string
let d=(await c.query("select pg_get_functiondef(oid) def from pg_proc where proname='get_balance_aliados'")).rows[0].def;
const reps=[
  // A) pout no cuenta el aliado si se resolvió por compra
  [`and contacto_pase_id !~ '^CON-00' and tipo_pase='aliado'`,
   `and contacto_pase_id !~ '^CON-00' and tipo_pase='aliado' and coalesce(agencia_comprada_id,'')=''`],
  // B) ventas ya NO exige contacto_pase_id vacío (ahora se conserva el aliado)
  [`and m.tipo like '%PaseOut%' and coalesce(m.contacto_pase_id,'')='' and coalesce(m.monto_comprado,0)>0`,
   `and m.tipo like '%PaseOut%' and coalesce(m.monto_comprado,0)>0`],
  // C1) agregar el aliado al objeto de ventas (rastro "a quién pasé")
  [`'comprador_id',m.agencia_comprada_id,'id_mov',m.id)`,
   `'comprador_id',m.agencia_comprada_id,'aliado',coalesce(cp.nombre,m.contacto_pase_id),'id_mov',m.id)`],
  // C2) join para el nombre del aliado
  [`from movimientos m left join contactos co on co.id=m.contacto_id left join contactos cc on cc.id=m.agencia_comprada_id`,
   `from movimientos m left join contactos co on co.id=m.contacto_id left join contactos cc on cc.id=m.agencia_comprada_id left join contactos cp on cp.id=m.contacto_pase_id`],
];
for(const [from,to] of reps){ if(!d.includes(from)) throw new Error('NO MATCH: '+from.slice(0,60)); d=d.split(from).join(to); }
await c.query(d);
console.log('DDL aplicado (convertir_pase_compra + vista + get_balance_aliados parchado)\n');

// ===== TEST end-to-end de la cadena =====
await c.query('savepoint t');
const adUid=(await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0].u;
await c.query("select set_config('request.jwt.claims',$1,true)",[J({sub:adUid,role:'authenticated'})]);
await c.query("insert into contactos(id,nombre,tipo,precio_defecto,activo) values ('ZT-AGX','Agencia X','agencia',25,true),('ZT-ALI','Aliado A','aliado',0,true),('ZT-AGC','Agencia Compra','agencia',0,true) on conflict (id) do update set tipo=excluded.tipo");
await c.query("insert into embarcaciones(id,nombre,capacidad_pax) values('ZT-E','T',30) on conflict (id) do nothing");
await c.query("insert into operaciones(id,fecha,bote_id,estado,creado_por) values('ZT-OP',(now() at time zone 'America/Lima')::date,'ZT-E','Abierta','t') on conflict (id) do update set estado='Abierta'");
// ① embarque agencia
const mov=(await c.query("select registrar_movimiento('ZT-OP','Agencia','ZT-AGX','Agencia X',2,25,50,'op',null,'zt-pc-1') id")).rows[0].id;
// ② derivar a aliado
await c.query("select derivar_pase($1,'ZT-ALI','op')",[mov]);
let ba=(await c.query("select get_balance_aliados() j")).rows[0].j;
let ali=(ba.aliados||[]).find(x=>x.id==='ZT-ALI');
chk('tras derivar: al aliado le debo 2 pax (pax_out)', ali && ali.pax_out===2, ali&&{pax_out:ali.pax_out});
let ag=(await c.query("select * from v_balance_agencias where id='ZT-AGX'")).rows[0];
chk('AG_X me debe S/50 (te_debe)', ag && Number(ag.te_debe)===50, ag&&{te_debe:ag.te_debe});
// ③ comprar espacio a agencia
await c.query("select convertir_pase_compra($1,'ZT-AGC',50)",[mov]);
const row=(await c.query("select contacto_id,contacto_pase_id,agencia_comprada_id,monto_comprado,adicionales from movimientos where id=$1",[mov])).rows[0];
chk('la fila CONSERVA el aliado (contacto_pase_id)', row.contacto_pase_id==='ZT-ALI', row.contacto_pase_id);
chk('registra agencia comprada + monto', row.agencia_comprada_id==='ZT-AGC'&&Number(row.monto_comprado)===50);
ba=(await c.query("select get_balance_aliados() j")).rows[0].j;
ali=(ba.aliados||[]).find(x=>x.id==='ZT-ALI');
chk('el aliado YA NO cuenta pax (resuelto por compra)', !ali || ali.pax_out===0, ali&&{pax_out:ali.pax_out});
const venta=(ba.ventas||[]).find(v=>v.id_mov===mov);
chk('la compra aparece en ventas con origen+aliado+comprador', venta&&venta.comprador_id==='ZT-AGC'&&venta.aliado==='Aliado A', venta&&{comprador:venta.comprador,aliado:venta.aliado,monto:venta.monto});
ag=(await c.query("select * from v_balance_agencias where id='ZT-AGX'")).rows[0];
chk('AG_X SIGUE debiéndome S/50 (no se afecta por la compra)', ag&&Number(ag.te_debe)===50, ag&&{te_debe:ag.te_debe});
let agc=(await c.query("select * from v_balance_agencias where id='ZT-AGC'")).rows[0];
chk('a AG_COMPRA le debo S/50 (le_debo)', agc&&Number(agc.le_debo)===50, agc&&{le_debo:agc.le_debo});
// ④ pago a la agencia comprada (firma: op,contacto,categoria,monto,metodo,coment,foto,operador,mov,id,local_id)
await c.query("select registrar_transaccion('ZT-OP','ZT-AGC','Pago Agencia',50,'Efectivo',null,null,'op',null,null,'zt-pay-1')");
agc=(await c.query("select * from v_balance_agencias where id='ZT-AGC'")).rows[0];
chk('tras pagar, a AG_COMPRA le debo 0', agc&&Number(agc.le_debo)===0, agc&&{le_debo:agc.le_debo,pagado:agc.pagado});
// validación: no-agencia rechazada
let noag=false;await c.query('savepoint s1');
try{await c.query("select convertir_pase_compra($1,'ZT-ALI',50)",[mov]);}catch(e){noag=/NO_ES_AGENCIA/.test(e.message);await c.query('rollback to savepoint s1');}
chk('comprar a un NO-agencia → rechazado', noag);

await c.query('rollback to savepoint t');
if(pass){await c.query('commit');console.log('\n✅ COMMIT — cadena pase→compra reparada (backend compartido OPS+PS).');}
else{await c.query('rollback');console.log('\n❌ rollback — NO aplicado');process.exitCode=1;}
}catch(e){await c.query('rollback').catch(()=>{});console.error('❌',e.message);process.exitCode=1;}finally{await c.end();}})();
