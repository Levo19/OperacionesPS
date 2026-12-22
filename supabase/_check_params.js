// Chequeo estático: cada p_xxx que usa supabase-data.js existe en la firma real del RPC.
const { Client } = require('pg'); const fs = require('fs');
const c = new Client({ host:'aws-1-us-west-2.pooler.supabase.com', port:5432, user:'postgres.lintmcxqxnrholslatul', password:fs.readFileSync(__dirname+'/.pgpass','utf8').trim(), database:'postgres', ssl:{rejectUnauthorized:false} });
const FNS = ['crear_reserva','registrar_movimiento','editar_movimiento','registrar_transaccion','cerrar_operacion','abrir_operacion','asignar_reserva','zarpar_operacion','confirmar_llegada','anular_operacion','derivar_pase','anular_pase','convertir_pase_compra','eliminar_movimiento','eliminar_transaccion','actualizar_adicionales','pase_desde_reserva','editar_operacion','set_foto_zarpe','get_dashboard','listar_operadores'];
(async () => {
  await c.connect();
  const rows = (await c.query("select proname, proargnames from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname = any($1)", [FNS])).rows;
  const sig = {};
  rows.forEach(r => { sig[r.proname] = new Set((r.proargnames || []).filter(x => x && x.startsWith('p_'))); });
  const js = fs.readFileSync(__dirname + '/../supabase-data.js', 'utf8');
  const re = /rpc\('([a-z_]+)',\s*\{([\s\S]*?)\}\)/g;
  let m, problemas = 0, checks = 0;
  while ((m = re.exec(js))) {
    const fn = m[1];
    const params = [...m[2].matchAll(/(p_[a-z_]+)\s*:/g)].map(x => x[1]);
    if (!sig[fn]) { console.log('FN no existe en DB:', fn); problemas++; continue; }
    for (const p of params) { checks++; if (!sig[fn].has(p)) { console.log('PARAM inválido en', fn, '->', p, '| válidos:', [...sig[fn]].join(',')); problemas++; } }
  }
  console.log('checks:', checks, '| problemas:', problemas, problemas === 0 ? '-> MAPEO OK' : '-> REVISAR');
  await c.end();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
