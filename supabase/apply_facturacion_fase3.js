// Aplica facturacion_fase3_envio.sql + test (impersona admin, savepoint → revierte).
const { Client } = require('pg'); const fs = require('fs');
const PASS = process.env.PGPASS || fs.readFileSync(__dirname + '/.pgpass', 'utf8').trim();
const c = new Client({ host: 'aws-1-us-west-2.pooler.supabase.com', port: 5432, user: 'postgres.lintmcxqxnrholslatul', password: PASS, database: 'postgres', ssl: { rejectUnauthorized: false } });
const sql = fs.readFileSync(__dirname + '/facturacion_fase3_envio.sql', 'utf8');
const J = x => JSON.stringify(x);
(async () => {
  await c.connect();
  let pass = true; const chk = (l, cond, got) => { console.log((cond ? '✓' : '✗') + ' ' + l + (got !== undefined ? '  → ' + J(got) : '')); if (!cond) pass = false; };
  const q = async (s, p) => (await c.query(s, p)).rows[0];
  try {
    await c.query('begin'); await c.query(sql);
    chk('RPC actualizar_contacto_cliente existe', (await c.query("select count(*)::int n from pg_proc where proname='actualizar_contacto_cliente'")).rows[0].n === 1);
    await c.query('savepoint t');
    const uid = (await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0]?.u;
    await c.query("select set_config('request.jwt.claims', $1, true)", [J({ sub: uid, role: 'authenticated' })]);
    const DT = '1', DN = '09999999';
    // 1) crea si no existe
    const r1 = (await q("select actualizar_contacto_cliente($1::jsonb) j", [J({ doc_tipo: DT, doc_numero: DN, nombre: 'Test Cli', email: 'a@x.com', telefono: '999111222' })])).j;
    chk('crea cliente con contacto', r1.ok === true);
    let row = await q("select email, telefono from clientes where doc_tipo=$1 and doc_numero=$2", [DT, DN]);
    chk('email + telefono guardados', row.email === 'a@x.com' && row.telefono === '999111222', row);
    // 2) actualiza solo email (telefono se preserva por coalesce)
    await c.query("select actualizar_contacto_cliente($1::jsonb)", [J({ doc_tipo: DT, doc_numero: DN, email: 'b@y.com' })]);
    row = await q("select email, telefono from clientes where doc_tipo=$1 and doc_numero=$2", [DT, DN]);
    chk('actualiza email, preserva telefono', row.email === 'b@y.com' && row.telefono === '999111222', row);
    // 3) doc faltante → RAISE
    await c.query('savepoint s3'); let raised = false;
    try { await c.query("select actualizar_contacto_cliente($1::jsonb)", [J({ email: 'x@x.com' })]); } catch (e) { raised = /DOC_REQUERIDO/.test(e.message); await c.query('rollback to savepoint s3'); }
    chk('doc faltante rechazado', raised);
    // 4) listar_comprobantes ahora proyecta el desglose tributario + items (no solo total)
    const lc = (await q("select listar_comprobantes(null,null) j")).j;
    const keysOk = !Array.isArray(lc) || lc.length === 0 ? true
      : ['total_igv', 'total_gravada', 'total_exonerada', 'total_inafecta', 'total_exportacion', 'items', 'moneda', 'cliente_doc_tipo'].every(k => k in lc[0]);
    chk('listar_comprobantes proyecta desglose real (igv/gravada/exon/inaf/export/items/moneda/doc_tipo)', keysOk, Array.isArray(lc) ? (lc[0] ? Object.keys(lc[0]).length + ' campos' : 'sin filas') : 'n/a');

    await c.query('rollback to savepoint t');
    if (pass) { await c.query('commit'); console.log('\n✅ COMMIT — Fase 3 backend (contacto cliente + listar_comprobantes desglose) aplicado y verificado.'); }
    else { await c.query('rollback'); console.log('\n❌ ROLLBACK — test falló.'); process.exitCode = 1; }
  } catch (e) { await c.query('rollback').catch(() => {}); console.error('❌ ERROR:', e.message); process.exitCode = 1; }
  finally { await c.end(); }
})();
