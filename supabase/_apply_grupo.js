const {Client}=require('pg');const fs=require('fs');
const PASS=process.env.PGPASS||fs.readFileSync('.pgpass','utf8').trim();
const c=new Client({host:'aws-1-us-west-2.pooler.supabase.com',port:5432,user:'postgres.lintmcxqxnrholslatul',password:PASS,database:'postgres',ssl:{rejectUnauthorized:false}});
const J=x=>JSON.stringify(x);let pass=true;
const chk=(l,cond,g)=>{console.log((cond?'✓':'✗')+' '+l+(g!==undefined?'  → '+J(g):''));if(!cond)pass=false;};
const N=x=>Number(x);
const tryFail=async(sql,params,re)=>{await c.query('savepoint tf');let ok=false,msg='';try{await c.query(sql,params||[]);}catch(e){ok=re.test(e.message);msg=e.message.split('\n')[0];await c.query('rollback to savepoint tf');}return{ok,msg};};
(async()=>{await c.connect();try{await c.query('begin');
  await c.query(fs.readFileSync('contactos_grupo.sql','utf8'));
  chk('Carmen Pacheco eliminado', N((await c.query("select count(*) n from contactos where nombre ilike '%carmen%pacheco%'")).rows[0].n)===0);
  chk('VARIOS/CON-00 intacto', N((await c.query("select count(*) n from contactos where id='CON-00'")).rows[0].n)===1);
  chk('solo queda 1 libre (VARIOS)', N((await c.query("select count(*) n from contactos where tipo='libre'")).rows[0].n)===1);

  const adUid=(await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0].u;
  await c.query("select set_config('request.jwt.claims',$1,true)",[J({sub:adUid,role:'authenticated'})]);

  await c.query('savepoint s1');
  const out=(await c.query(`select admin_guardar_contacto_grupo('LEVO','LEVO','[{"tipo":"Agencia","precio":40},{"tipo":"Aliado","precio":0}]'::jsonb) j`)).rows[0].j;
  chk('grupo: quita comisionado (deleted=1), actualiza 2', out.deleted===1&&out.updated===2, out);
  const after=(await c.query("select tipo,precio_defecto from contactos where nombre='LEVO' order by tipo")).rows;
  chk('LEVO ahora agencia+aliado', after.map(x=>x.tipo).join(',')==='agencia,aliado', after);
  chk('LEVO agencia precio 40', N(after.find(x=>x.tipo==='agencia').precio_defecto)===40);
  await c.query('rollback to savepoint s1');

  await c.query('savepoint s2');
  const out2=(await c.query(`select admin_guardar_contacto_grupo('LEVO','LEVO','[{"tipo":"Agencia","precio":25},{"tipo":"Aliado","precio":0},{"tipo":"Comisionado","precio":25}]'::jsonb) j`)).rows[0].j;
  chk('grupo idempotente: 0 creados 0 borrados', out2.created===0&&out2.deleted===0, out2);
  await c.query('rollback to savepoint s2');

  const agMov=(await c.query("select ct.nombre from contactos ct join movimientos m on m.contacto_id=ct.id where ct.tipo='agencia' limit 1")).rows[0];
  if(agMov){ const r=await tryFail(`select admin_guardar_contacto_grupo($1,$1,'[{"tipo":"Aliado","precio":0}]'::jsonb)`,[agMov.nombre],/TIENE_MOVIMIENTOS/);
    chk('quitar tipo con movimientos → BLOQUEADO', r.ok, r.msg); }

  const rl=await tryFail(`select admin_guardar_contacto_grupo('VARIOS','VARIOS','[{"tipo":"Libre","precio":30}]'::jsonb)`,[],/LIBRE_NO_PERMITIDO/);
  chk('grupo: Libre/Varios rechazado', rl.ok);

  await c.query('savepoint s5');
  await c.query("select admin_editar_contacto('CON-00',null,null,35)");
  chk('VARIOS precio editable (→35)', N((await c.query("select precio_defecto from contactos where id='CON-00'")).rows[0].precio_defecto)===35);
  chk('VARIOS sigue libre', (await c.query("select tipo from contactos where id='CON-00'")).rows[0].tipo==='libre');
  await c.query('rollback to savepoint s5');

  if(pass){await c.query('commit');console.log('\n✅ COMMIT — Carmen Pacheco borrado + admin_guardar_contacto_grupo.');}
  else{await c.query('rollback');console.log('\n❌ rollback');process.exitCode=1;}
}catch(e){await c.query('rollback').catch(()=>{});console.error('❌ FATAL',e.message);process.exitCode=1;}finally{await c.end();}})();
