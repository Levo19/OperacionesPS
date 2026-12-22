// Aplica facturacion_series.sql ATÓMICO + test (savepoint→revierte parte mutable).
// Verifica: B002/F002 existen, config trae series activas, emit usa nueva serie, admin_set_series valida.
const { Client } = require('pg'); const fs = require('fs');
const PASS = process.env.PGPASS || fs.readFileSync(__dirname + '/.pgpass', 'utf8').trim();
const c = new Client({ host: 'aws-1-us-west-2.pooler.supabase.com', port: 5432, user: 'postgres.lintmcxqxnrholslatul', password: PASS, database: 'postgres', ssl: { rejectUnauthorized: false } });
const sql = fs.readFileSync(__dirname + '/facturacion_series.sql', 'utf8');
const J = x => JSON.stringify(x);

(async () => {
  await c.connect();
  let pass = true; const chk = (l, ok, g) => { console.log((ok ? '✓' : '✗') + ' ' + l + (g !== undefined ? '  → ' + J(g) : '')); if (!ok) pass = false; };
  try {
    await c.query('begin');
    await c.query(sql);

    const ser = (await c.query("select serie,correlativo from series order by serie")).rows;
    chk('series limpias = B002/F002 (sin B001/F001)', ser.length === 2 && ser.some(s => s.serie === 'B002') && ser.some(s => s.serie === 'F002') && !ser.some(s => s.serie === 'B001'), ser.map(s => s.serie));

    await c.query('savepoint t');
    const uid = (await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0]?.u;
    await c.query("select set_config('request.jwt.claims', $1, true)", [J({ sub: uid, role: 'authenticated' })]);

    const cfg = (await c.query("select get_facturacion_config() j")).rows[0].j;
    chk('config trae serie activa B002/F002', cfg.serie_boleta === 'B002' && cfg.serie_factura === 'F002', { b: cfg.serie_boleta, f: cfg.serie_factura });

    // emitir en la serie nueva → numero 1
    const items = J([{ descripcion: 'Tour', cantidad: 1, precio: 100 }]);
    const r = (await c.query("select emitir_comprobante(2,'B002','1','45678912','Juan',null,$1::jsonb,false,'PEN','panel',null,'admin','SER-1') j", [items])).rows[0].j;
    chk('emite B002 número 1 (limpio)', r.serie === 'B002' && r.numero === 1, { s: r.serie, n: r.numero });

    // admin_set_series valida formato
    let badok = false; await c.query('savepoint s');
    try { await c.query("select admin_set_series('XX1','F003')"); } catch (e) { badok = /SERIE_BOLETA/.test(e.message); await c.query('rollback to savepoint s'); }
    chk('admin_set_series rechaza formato malo', badok);
    const sset = (await c.query("select admin_set_series('B005','F005') j")).rows[0].j;
    chk('admin_set_series cambia a B005/F005 y crea la serie', sset.boleta === 'B005' && (await c.query("select 1 from series where serie='B005'")).rowCount === 1);

    await c.query('rollback to savepoint t');

    if (pass) { await c.query('commit'); console.log('\n✅ COMMIT — Series limpias B002/F002 listas (configurables). Arranque limpio confirmado.'); }
    else { await c.query('rollback'); console.log('\n❌ ROLLBACK — algún test falló.'); process.exitCode = 1; }
  } catch (e) {
    await c.query('rollback').catch(() => {});
    console.error('❌ ERROR, rollback:', e.message);
    process.exitCode = 1;
  } finally { await c.end(); }
})();
