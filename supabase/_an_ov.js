const {Client}=require('pg');const fs=require('fs');
const PASS=process.env.PGPASS||fs.readFileSync('.pgpass','utf8').trim();
const c=new Client({host:'aws-1-us-west-2.pooler.supabase.com',port:5432,user:'postgres.lintmcxqxnrholslatul',password:PASS,database:'postgres',ssl:{rejectUnauthorized:false}});
const J=x=>JSON.stringify(x);
(async()=>{await c.connect();try{
  console.log('=== contactos que contienen OVERLAND ===');
  const ov=(await c.query("select id,nombre,tipo,precio_defecto,activo from contactos where nombre ilike '%overland%' order by nombre,tipo")).rows;
  ov.forEach(r=>console.log('  ',J(r)));
  console.log('\n=== referencias de cada uno (movimientos + caja) ===');
  for(const r of ov){
    const ref=(await c.query(`select
      (select count(*) from movimientos where contacto_id=$1)::int mc,
      (select count(*) from movimientos where contacto_pase_id=$1)::int mp,
      (select count(*) from movimientos where agencia_comprada_id=$1)::int ma,
      (select count(*) from caja_operador where contacto_id=$1)::int kc,
      (select count(*) from caja_operador k join movimientos m on m.id=k.movimiento_id where m.contacto_id=$1)::int kmov`,[r.id])).rows[0];
    console.log('  '+r.id+' ('+r.nombre+'/'+r.tipo+'): mov.contacto='+ref.mc+' pase='+ref.mp+' compra='+ref.ma+' caja.contacto='+ref.kc+' caja.via-mov='+ref.kmov);
  }
}catch(e){console.error('ERR',e.message)}finally{await c.end();}})();
