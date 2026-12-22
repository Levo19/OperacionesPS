// Aplica facturacion_correlativo.sql ATÓMICO + test (savepoint→revierte).
// Verifica: stub avanza; alinear correlativo; get_config trae series; idempotencia.
const { Client } = require('pg'); const fs = require('fs');
const PASS = process.env.PGPASS || fs.readFileSync(__dirname + '/.pgpass', 'utf8').trim();
const c = new Client({ host: 'aws-1-us-west-2.pooler.supabase.com', port: 5432, user: 'postgres.lintmcxqxnrholslatul', password: PASS, database: 'postgres', ssl: { rejectUnauthorized: false } });
const sql = fs.readFileSync(__dirname + '/facturacion_correlativo.sql', 'utf8');
const J = x => JSON.stringify(x);

(async () => {
  await c.connect();
  let pass = true; const chk = (l, ok, g) => { console.log((ok ? '✓' : '✗') + ' ' + l + (g !== undefined ? '  → ' + J(g) : '')); if (!ok) pass = false; };
  try {
    await c.query('begin');
    await c.query(sql);

    await c.query('savepoint t');
    const uid = (await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0]?.u;
    await c.query("select set_config('request.jwt.claims', $1, true)", [J({ sub: uid, role: 'authenticated' })]);

    // 1) get_config trae series (correlativos)
    const cfg = (await c.query("select get_facturacion_config() j")).rows[0].j;
    chk('get_config incluye series/correlativos', cfg.series && typeof cfg.series.B001 === 'number', cfg.series);

    // 2) alinear correlativo (= continuar desde el sistema viejo, ej. 500)
    const al = (await c.query("select admin_alinear_correlativo('B001', 500) n")).rows[0].n;
    chk('alinear B001 a 500', al === 500, al);

    // 3) emitir stub → toma 501 (continúa la numeración) y AVANZA
    const items = J([{ descripcion: 'Tour', cantidad: 2, precio: 120 }]);
    const r1 = (await c.query("select emitir_comprobante(2,'B001','1','45678912','Juan',null,$1::jsonb,false,'PEN','panel',null,'admin','CORR-1') j", [items])).rows[0].j;
    chk('emite 501 (continúa numeración)', r1.numero === 501 && r1.estado === 'stub', { n: r1.numero, e: r1.estado });
    const corr = (await c.query("select correlativo from series where serie='B001'")).rows[0].correlativo;
    chk('correlativo avanzó a 501', corr === 501, corr);

    // 4) idempotencia: mismo local_id NO avanza
    const r1b = (await c.query("select emitir_comprobante(2,'B001','1','45678912','Juan',null,$1::jsonb,false,'PEN','panel',null,'admin','CORR-1') j", [items])).rows[0].j;
    chk('idempotencia: reusa 501, no avanza', r1b.reusado === true && r1b.numero === 501 && (await c.query("select correlativo from series where serie='B001'")).rows[0].correlativo === 501);

    // 5) siguiente → 502
    const r2 = (await c.query("select emitir_comprobante(2,'B001','1','45678912','Juan',null,$1::jsonb,false,'PEN','panel',null,'admin','CORR-2') j", [items])).rows[0].j;
    chk('siguiente emite 502', r2.numero === 502, r2.numero);

    // 6) alinear no puede ser negativo
    let neg = false; await c.query('savepoint s6');
    try { await c.query("select admin_alinear_correlativo('B001', -1)"); } catch (e) { neg = /NUMERO/.test(e.message); await c.query('rollback to savepoint s6'); }
    chk('alinear rechaza negativos', neg);

    await c.query('rollback to savepoint t');

    if (pass) { await c.query('commit'); console.log('\n✅ COMMIT — Correlativo seguro (no se quema en fallo) + alineación con NubeFact listos.'); }
    else { await c.query('rollback'); console.log('\n❌ ROLLBACK — algún test falló.'); process.exitCode = 1; }
  } catch (e) {
    await c.query('rollback').catch(() => {});
    console.error('❌ ERROR, rollback:', e.message);
    process.exitCode = 1;
  } finally { await c.end(); }
})();
