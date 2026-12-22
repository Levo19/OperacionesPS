const {Client}=require('pg');const fs=require('fs');
const PASS=process.env.PGPASS||fs.readFileSync('.pgpass','utf8').trim();
const c=new Client({host:'aws-1-us-west-2.pooler.supabase.com',port:5432,user:'postgres.lintmcxqxnrholslatul',password:PASS,database:'postgres',ssl:{rejectUnauthorized:false}});
const J=x=>JSON.stringify(x);
(async()=>{await c.connect();try{
  console.log('=== reservas creadas últimas 72h ===');
  (await c.query(`select id, fecha, hora, estado, pax, cliente, creado_por, creado_at from reservas where creado_at > now() - interval '72 hours' order by creado_at desc limit 20`)).rows.forEach(r=>console.log('  ',J(r)));
  console.log('\n=== reservas con fecha >= hoy ===');
  (await c.query(`select id, fecha, estado, pax, cliente, creado_por from reservas where fecha >= (now() at time zone 'America/Lima')::date order by fecha limit 20`)).rows.forEach(r=>console.log('  ',J(r)));
  console.log('\n=== estados distintos en reservas ===');
  (await c.query("select estado, count(*)::int n from reservas group by estado order by n desc")).rows.forEach(r=>console.log('  '+r.estado+': '+r.n));
  console.log('\n=== ¿get_dashboard trae reservas? cómo las filtra ===');
  const d=(await c.query("select pg_get_functiondef(oid) def from pg_proc where proname='get_dashboard'")).rows[0].def;
  const lines=d.split('\n').filter(l=>/reserva|sala|fecha.*>=|Pendiente/i.test(l));
  lines.slice(0,15).forEach(l=>console.log('  '+l.trim()));
}catch(e){console.error('ERR',e.message)}finally{await c.end();}})();
