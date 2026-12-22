// Aplica facturacion_real.sql ATÓMICO + test (impersona admin, savepoint→revierte).
// NO activa el modo real (activo=false) → no dispara HTTP; valida estructura + stub + lookup-gates.
const { Client } = require('pg'); const fs = require('fs');
const PASS = process.env.PGPASS || fs.readFileSync(__dirname + '/.pgpass', 'utf8').trim();
const c = new Client({ host: 'aws-1-us-west-2.pooler.supabase.com', port: 5432, user: 'postgres.lintmcxqxnrholslatul', password: PASS, database: 'postgres', ssl: { rejectUnauthorized: false } });
const sql = fs.readFileSync(__dirname + '/facturacion_real.sql', 'utf8');
const J = x => JSON.stringify(x);

(async () => {
  await c.connect();
  let pass = true; const chk = (label, cond, got) => { console.log((cond ? '✓' : '✗') + ' ' + label + (got !== undefined ? '  → ' + J(got) : '')); if (!cond) pass = false; };
  try {
    await c.query('begin');
    await c.query(sql);

    // estructura
    const ext = (await c.query("select count(*)::int n from pg_extension where extname='http'")).rows[0].n;
    chk('extensión http habilitada', ext === 1);
    const cfg = (await c.query("select count(*)::int n from facturacion_config where id=1")).rows[0].n;
    chk('facturacion_config (fila única)', cfg === 1);
    const rls = (await c.query("select relrowsecurity from pg_class where relname='facturacion_config'")).rows[0].relrowsecurity;
    chk('config con RLS (tokens no expuestos directo)', rls === true);
    const cols = (await c.query("select count(*)::int n from information_schema.columns where table_name='comprobantes' and column_name in ('enlace_xml','sunat_descripcion','errores')")).rows[0].n;
    chk('columnas reales en comprobantes (xml/sunat/errores)', cols === 3, cols);
    const fns = (await c.query("select count(*)::int n from pg_proc where proname in ('admin_set_facturacion_config','get_facturacion_config','consultar_documento','anular_comprobante','_nf_items')")).rows[0].n;
    chk('RPCs fase 1 presentes', fns === 5, fns);

    // impersonar admin
    await c.query('savepoint t');
    const uid = (await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0]?.u;
    await c.query("select set_config('request.jwt.claims', $1, true)", [J({ sub: uid, role: 'authenticated' })]);

    // 1) config arranca vacía/inactiva → emit sigue STUB
    const c0 = (await c.query("select get_facturacion_config() j")).rows[0].j;
    chk('config inicial: sin nubefact, inactiva', c0.tiene_nubefact === false && c0.activo === false, c0);

    // 2) lookup sin config → sin_config
    const d0 = (await c.query("select consultar_documento('6','20512345678') j")).rows[0].j;
    chk('consultar_documento sin config → sin_config', d0.ok === false && d0.motivo === 'sin_config', d0);

    // 3) set config (solo lookup, NO activa real) → estado refleja
    await c.query("select admin_set_facturacion_config('','','https://api.x/ruc?numero=','LK-TOKEN','demo',false)");
    const c1 = (await c.query("select get_facturacion_config() j")).rows[0].j;
    chk('config guardada: tiene_lookup, sigue inactiva', c1.tiene_lookup === true && c1.activo === false, c1);

    // 4) lookup tipo manual (CE) → no HTTP, tipo_manual
    const d1 = (await c.query("select consultar_documento('4','CE123') j")).rows[0].j;
    chk('consultar_documento CE → manual (no HTTP)', d1.ok === false && d1.motivo === 'tipo_manual', d1);

    // 5) emit sigue en STUB (activo=false aunque haya lookup)
    const items = J([{ descripcion: 'Tour', cantidad: 2, precio: 120 }]);
    const r1 = (await c.query("select emitir_comprobante(2,'B001','1','45678912','Juan',null,$1::jsonb,false,'PEN','panel',null,'admin','LID-R1') j", [items])).rows[0].j;
    chk('emit en modo stub (config no activa)', r1.estado === 'stub' && r1.numero >= 1, { estado: r1.estado, n: r1.numero });

    // 6) anular un stub → marca anulada (sin HTTP porque no es 'aceptada' ni activo)
    const an = (await c.query("select anular_comprobante($1,'prueba') j", [r1.id])).rows[0].j;
    chk('anular comprobante → ok', an.ok === true);
    const est = (await c.query("select estado from comprobantes where id=$1", [r1.id])).rows[0].estado;
    chk('comprobante quedó anulada', est === 'anulada', est);

    // 7) toggle activo (real) se puede prender pero SIN tokens no llamará (rama exige ruta+token)
    await c.query("select admin_set_facturacion_config('','','','','demo',true)");
    const r2 = (await c.query("select emitir_comprobante(2,'B001','1','99999999','Sin Token',null,$1::jsonb,false,'PEN','panel',null,'admin','LID-R2') j", [items])).rows[0].j;
    chk('activo=true pero sin ruta/token → sigue stub (no rompe)', r2.estado === 'stub', r2.estado);

    await c.query('rollback to savepoint t');   // revierte todo lo de prueba; conserva DDL

    if (pass) { await c.query('commit'); console.log('\n✅ COMMIT — Circuito real instalado (http + config + lookup + anular). Stub intacto; falta solo pegar tokens.'); }
    else { await c.query('rollback'); console.log('\n❌ ROLLBACK — algún test falló.'); process.exitCode = 1; }
  } catch (e) {
    await c.query('rollback').catch(() => {});
    console.error('❌ ERROR, rollback:', e.message);
    process.exitCode = 1;
  } finally { await c.end(); }
})();
