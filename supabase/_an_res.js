const {Client}=require('pg');const fs=require('fs');
const PASS=process.env.PGPASS||fs.readFileSync('.pgpass','utf8').trim();
const c=new Client({host:'aws-1-us-west-2.pooler.supabase.com',port:5432,user:'postgres.lintmcxqxnrholslatul',password:PASS,database:'postgres',ssl:{rejectUnauthorized:false}});
const J=x=>JSON.stringify(x);
(async()=>{await c.connect();try{
  console.log('hoy Lima:', (await c.query("select (now() at time zone 'America/Lima')::date d")).rows[0].d);
  console.log('\n=== esquema reservas ===');
  (await c.query("select column_name,data_type from information_schema.columns where table_schema='public' and table_name='reservas' order by ordinal_position")).rows.forEach(r=>console.log('  '+r.column_name+' '+r.data_type));
  console.log('\n=== reservas creadas en las últimas 48h (created_at) ===');
  (await c.query(`select id, fecha, estado, cant_pax, nombre_contacto, creado_por, created_at from reservas where created_at > now() - interval '48 hours' order by created_at desc limit 20`)).rows.forEach(r=>console.log('  ',J(r)));
  console.log('\n=== reservas con fecha >= hoy (futuras/hoy) ===');
  (await c.query(`select id, fecha, estado, cant_pax, nombre_contacto, creado_por from reservas where fecha >= (now() at time zone 'America/Lima')::date order by fecha limit 20`)).rows.forEach(r=>console.log('  ',J(r)));
}catch(e){console.error('ERR',e.message)}finally{await c.end();}})();
