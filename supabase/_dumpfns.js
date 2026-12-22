const { Client } = require('pg'); const fs = require('fs');
const PASS = process.env.PGPASS || fs.readFileSync(__dirname + '/.pgpass', 'utf8').trim();
const c = new Client({ host: 'aws-1-us-west-2.pooler.supabase.com', port: 5432, user: 'postgres.lintmcxqxnrholslatul', password: PASS, database: 'postgres', ssl: { rejectUnauthorized: false } });
const fns = {
  anular: "public.anular_comprobante(text,text)",
  emitir: "public.emitir_comprobante(integer,text,text,text,text,text,jsonb,boolean,text,text,text,text,text,text,text,boolean,text,boolean,boolean)"
};
(async()=>{ await c.connect();
  // resolver_anulacion y emitir_nota_credito: buscar firma exacta
  const sig=await c.query("select p.proname, pg_get_function_identity_arguments(p.oid) a from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('resolver_anulacion','emitir_nota_credito','reconciliar_comprobantes')");
  sig.rows.forEach(r=>console.log(r.proname+'('+r.a+')'));
  for(const [k,s] of Object.entries(fns)){
    const d=await c.query("select pg_get_functiondef('"+s+"'::regprocedure) def");
    fs.writeFileSync('C:/Users/ISO/AppData/Local/Temp/claude/C--Users-ISO/8d09d98d-fa0e-421d-a841-786ecfaacb4f/scratchpad/fn_'+k+'.sql', d.rows[0].def);
  }
  for(const r of sig.rows){
    const d=await c.query("select pg_get_functiondef('public."+r.proname+"("+r.a+")'::regprocedure) def");
    fs.writeFileSync('C:/Users/ISO/AppData/Local/Temp/claude/C--Users-ISO/8d09d98d-fa0e-421d-a841-786ecfaacb4f/scratchpad/fn_'+r.proname+'.sql', d.rows[0].def);
  }
  console.log('volcadas'); await c.end();
})().catch(e=>{console.error(e.message);process.exit(1)});
