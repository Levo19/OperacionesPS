// Aplica facturacion_correlativo.sql (emit con cliente_tel) + facturacion_ux.sql ATÓMICO + test.
const { Client } = require('pg'); const fs = require('fs');
const PASS = process.env.PGPASS || fs.readFileSync(__dirname + '/.pgpass', 'utf8').trim();
const c = new Client({ host: 'aws-1-us-west-2.pooler.supabase.com', port: 5432, user: 'postgres.lintmcxqxnrholslatul', password: PASS, database: 'postgres', ssl: { rejectUnauthorized: false } });
const sqlCorr = fs.readFileSync(__dirname + '/facturacion_correlativo.sql', 'utf8');
const sqlUx = fs.readFileSync(__dirname + '/facturacion_ux.sql', 'utf8');
const J = x => JSON.stringify(x);

(async () => {
  await c.connect();
  let pass = true; const chk = (l, ok, g) => { console.log((ok ? '✓' : '✗') + ' ' + l + (g !== undefined ? '  → ' + J(g) : '')); if (!ok) pass = false; };
  try {
    await c.query('begin');
    await c.query(sqlCorr);
    await c.query(sqlUx);

    await c.query('savepoint t');
    const uid = (await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0]?.u;
    await c.query("select set_config('request.jwt.claims', $1, true)", [J({ sub: uid, role: 'authenticated' })]);

    // bootstrap: precio por defecto = Varios (CON-00) = 30, series B002/F002
    const boot = (await c.query("select get_facturacion_bootstrap() j")).rows[0].j;
    chk('bootstrap: precio_defecto 30 + series B002/F002', Number(boot.precio_defecto) === 30 && boot.serie_boleta === 'B002' && boot.serie_factura === 'F002', { p: boot.precio_defecto, b: boot.serie_boleta });

    // lookup auto por longitud
    const d8 = (await c.query("select consultar_documento('12345678') j")).rows[0].j;
    chk('8 dígitos → DNI (tipo 1)', d8.doc_tipo === '1' && d8.ok === false, d8);
    const d11 = (await c.query("select consultar_documento('20123456789') j")).rows[0].j;
    chk('11 dígitos → RUC (tipo 6)', d11.doc_tipo === '6', d11.doc_tipo);
    const dm = (await c.query("select consultar_documento('AB12') j")).rows[0].j;
    chk('otro → manual (CE/pasaporte)', dm.ok === false && dm.motivo === 'manual', dm.motivo);

    // emit guarda cliente_tel + buscador lo encuentra
    const items = J([{ descripcion: 'Tour', cantidad: 2, precio: 30 }]);
    const r = (await c.query("select emitir_comprobante(2,'B002','1','45678912','Luis Vargas','luis@x.com',$1::jsonb,false,'PEN','muelle',null,'Carmen','UX-1','987320381') j", [items])).rows[0].j;
    chk('emite y guarda', r.numero >= 1, r.numero);
    const tel = (await c.query("select cliente_tel from comprobantes where id=$1", [r.id])).rows[0].cliente_tel;
    chk('cliente_tel guardado en comprobante', tel === '987320381', tel);
    const bc = (await c.query("select buscar_contactos_fac('luis') j")).rows[0].j;
    chk('buscador por nombre encuentra a Luis', Array.isArray(bc) && bc.some(x => x.nombre === 'Luis Vargas'), bc.length);
    const bc2 = (await c.query("select buscar_contactos_fac('4567') j")).rows[0].j;
    chk('buscador por documento parcial', Array.isArray(bc2) && bc2.some(x => x.doc_numero === '45678912'));

    // historial del día por usuario
    const hist = (await c.query("select listar_comprobantes_dia('Carmen') j")).rows[0].j;
    chk('historial del día por usuario (Carmen)', Array.isArray(hist) && hist.some(x => x.id === r.id), hist.length);

    // solicitud de anulación → admin la ve → aprueba (stub → anulada)
    const sol = (await c.query("select solicitar_anulacion($1,'cliente se arrepintió','Carmen') j", [r.id])).rows[0].j;
    chk('solicitar_anulacion', sol.ok === true && sol.solicitada === true);
    const pend = (await c.query("select listar_solicitudes_anulacion() j")).rows[0].j;
    chk('admin ve la solicitud con motivo', pend.some(x => x.id === r.id && /arrepin/.test(x.anulacion_motivo)));
    const rej = (await c.query("select resolver_anulacion($1,false,'aún válida') j", [r.id])).rows[0].j;
    chk('admin RECHAZA → comprobante sigue válido', rej.aprobado === false && (await c.query("select estado from comprobantes where id=$1", [r.id])).rows[0].estado !== 'anulada');
    // re-solicitar y aprobar
    await c.query("select solicitar_anulacion($1,'definitivo','Carmen')", [r.id]);
    const apr = (await c.query("select resolver_anulacion($1,true,'ok anular') j", [r.id])).rows[0].j;
    const est = (await c.query("select estado, anulacion_estado from comprobantes where id=$1", [r.id])).rows[0];
    chk('admin APRUEBA → anulada', apr.aprobado === true && est.estado === 'anulada' && est.anulacion_estado === 'aprobada', est);

    await c.query('rollback to savepoint t');
    if (pass) { await c.query('commit'); console.log('\n✅ COMMIT — UX backend listo: buscador, lookup por longitud, anulación con aprobación PS, historial del día, precio defecto.'); }
    else { await c.query('rollback'); console.log('\n❌ ROLLBACK — algún test falló.'); process.exitCode = 1; }
  } catch (e) {
    await c.query('rollback').catch(() => {});
    console.error('❌ ERROR, rollback:', e.message);
    process.exitCode = 1;
  } finally { await c.end(); }
})();
