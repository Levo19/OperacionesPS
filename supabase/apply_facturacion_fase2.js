// Aplica facturacion_fase2_ocr.sql ATÓMICO + tests adversariales (impersona admin, savepoint → revierte).
// Flujo OCR: crear_compra_foto → actualizar_compra_ocr (re-lee sin duplicar) / marcar_fallo + dedupe + balance excluye no-ok + balance_meses.
const { Client } = require('pg'); const fs = require('fs');
const PASS = process.env.PGPASS || fs.readFileSync(__dirname + '/.pgpass', 'utf8').trim();
const c = new Client({ host: 'aws-1-us-west-2.pooler.supabase.com', port: 5432, user: 'postgres.lintmcxqxnrholslatul', password: PASS, database: 'postgres', ssl: { rejectUnauthorized: false } });
const sql = fs.readFileSync(__dirname + '/facturacion_fase2_ocr.sql', 'utf8');
const J = x => JSON.stringify(x);
const PER = '2099-01';   // período futuro aislado (sin datos reales) para asertar montos exactos

(async () => {
  await c.connect();
  let pass = true; const chk = (label, cond, got) => { console.log((cond ? '✓' : '✗') + ' ' + label + (got !== undefined ? '  → ' + J(got) : '')); if (!cond) pass = false; };
  const q = async (s, p) => (await c.query(s, p)).rows[0];
  const expectRaise = async (label, sqlText, params, re) => {
    await c.query('savepoint sx'); let msg = '';
    try { await c.query(sqlText, params); } catch (e) { msg = e.message; }
    await c.query('rollback to savepoint sx');
    chk(label, re.test(msg), msg.slice(0, 80));
  };
  try {
    await c.query('begin');
    await c.query(sql);

    // estructura
    const cols = (await c.query("select count(*)::int n from information_schema.columns where table_name='compras' and column_name in ('ocr_estado','ocr_intentos','ocr_raw')")).rows[0].n;
    chk('3 columnas OCR en compras', cols === 3, cols);
    const fns = (await c.query("select count(*)::int n from pg_proc where proname in ('crear_compra_foto','actualizar_compra_ocr','marcar_compra_ocr_fallo','eliminar_compra','balance_meses')")).rows[0].n;
    chk('5 RPCs nuevas', fns === 5, fns);

    // impersonar admin
    await c.query('savepoint t');
    const uid = (await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo limit 1")).rows[0]?.u;
    await c.query("select set_config('request.jwt.claims', $1, true)", [J({ sub: uid, role: 'authenticated' })]);

    // 1) crear_compra_foto → pendiente
    const r1 = (await q("select crear_compra_foto($1::jsonb) j", [J({ periodo: PER, foto_path: 't/a.jpg', foto_url: 'http://x/a.jpg' })])).j;
    chk('crear_compra_foto ok', r1.ok === true && !!r1.id, r1);
    const id1 = r1.id;
    let est = (await q("select ocr_estado e from compras where id=$1", [id1])).e;
    chk("estado inicial 'pendiente'", est === 'pendiente', est);

    // 2) actualizar_compra_ocr (buen dato) → ok
    const okdata = { id: id1, ruc_proveedor: '20111111111', razon_social: 'Prov SAC', tipo_doc: '01', serie: 'F001', numero: '123', fecha: '2099-01-15', base: 100, igv: 18, total: 118, raw: { conf: 0.9 } };
    const r2 = (await q("select actualizar_compra_ocr($1::jsonb) j", [J(okdata)])).j;
    chk('actualizar_compra_ocr ok', r2.ok === true, r2);
    const row = (await q("select ocr_estado, igv, base, to_char(fecha,'YYYY-MM-DD') f, periodo, ocr_intentos from compras where id=$1", [id1]));
    chk("estado 'ok' + datos + fecha OCR + intentos=1", row.ocr_estado === 'ok' && Number(row.igv) === 18 && row.f === '2099-01-15' && row.ocr_intentos === 1, row);

    // 2b) P1: el período se ARCHIVA por el mes de la FACTURA (fecha), no por el mes visible al subir
    const idP = (await q("select crear_compra_foto($1::jsonb) j", [J({ periodo: '2099-02', foto_path: 't/p.jpg' })])).j.id;  // "viendo" 2099-02
    await c.query("select actualizar_compra_ocr($1::jsonb)", [J({ id: idP, ruc_proveedor: '20222222222', serie: 'F009', numero: '9', fecha: '2099-01-20', base: 200, igv: 36, total: 236 })]);  // factura de 2099-01
    const perRow = (await q("select periodo from compras where id=$1", [idP])).periodo;
    chk('P1: período archivado por fecha de factura (2099-01, no 2099-02)', perRow === '2099-01', perRow);

    // 3) RE-LEE (mismo id) → NO duplica fila, incrementa intentos
    const cntA = (await q("select count(*)::int n from compras")).n;
    await c.query("select actualizar_compra_ocr($1::jsonb) j", [J(okdata)]);
    const cntB = (await q("select count(*)::int n from compras")).n;
    const inten = (await q("select ocr_intentos i from compras where id=$1", [id1])).i;
    chk('re-lee NO crea fila nueva', cntA === cntB, { cntA, cntB });
    chk('re-lee incrementa intentos → 2', inten === 2, inten);

    // 4) sanity: IGV incoherente RAISE
    await expectRaise('IGV incoherente rechazado', "select actualizar_compra_ocr($1::jsonb)", [J({ id: id1, base: 100, igv: 50, total: 150 })], /IGV_INCOHERENTE/);
    // 5) sanity: total no cuadra RAISE
    await expectRaise('total no cuadra rechazado', "select actualizar_compra_ocr($1::jsonb)", [J({ id: id1, base: 100, igv: 18, total: 200 })], /TOTAL_NO_CUADRA/);

    // 6) dedupe: otra foto con MISMO (ruc,serie,numero) → duplicado
    const id2 = (await q("select crear_compra_foto($1::jsonb) j", [J({ periodo: PER, foto_path: 't/b.jpg' })])).j.id;
    const rDup = (await q("select actualizar_compra_ocr($1::jsonb) j", [J({ id: id2, ruc_proveedor: '20111111111', serie: 'F001', numero: '123', base: 100, igv: 18, total: 118 })])).j;
    chk('dedupe: 2ª factura igual → duplicado', rDup.ok === false && rDup.motivo === 'duplicado', rDup);
    est = (await q("select ocr_estado e from compras where id=$1", [id2])).e;
    chk("fila duplicada marcada 'duplicado'", est === 'duplicado', est);

    // 6b) dedupe FALLBACK: sin 'numero', 2ª foto de la MISMA factura (ruc+fecha+total) → duplicado (no doble crédito)
    const idA = (await q("select crear_compra_foto($1::jsonb) j", [J({ periodo: PER, foto_path: 't/fa.jpg' })])).j.id;
    const rA = (await q("select actualizar_compra_ocr($1::jsonb) j", [J({ id: idA, ruc_proveedor: '20333333333', serie: 'F077', fecha: '2099-01-25', base: 50, igv: 9, total: 59 })])).j;
    chk('sin numero: 1ª queda ok', rA.ok === true, rA);
    const idB = (await q("select crear_compra_foto($1::jsonb) j", [J({ periodo: PER, foto_path: 't/fb.jpg' })])).j.id;
    const rB = (await q("select actualizar_compra_ocr($1::jsonb) j", [J({ id: idB, ruc_proveedor: '20333333333', serie: 'F077', fecha: '2099-01-25', base: 50, igv: 9, total: 59 })])).j;
    chk('fallback: 2ª sin numero (misma ruc+fecha+total) → duplicado', rB.ok === false && rB.motivo === 'duplicado', rB);

    // 7) marcar_fallo
    const id3 = (await q("select crear_compra_foto($1::jsonb) j", [J({ periodo: PER, foto_path: 't/c.jpg' })])).j.id;
    await c.query("select marcar_compra_ocr_fallo($1::jsonb)", [J({ id: id3, raw: { err: 'ilegible' } })]);
    est = (await q("select ocr_estado e from compras where id=$1", [id3])).e;
    chk("marcar_fallo → 'fallo'", est === 'fallo', est);

    // 8) balance excluye no-ok: crédito = SOLO las 'ok' de 2099-01 (id1=18 + idP=36 + idA=9 = 63); duplicadas/fallidas/pendientes fuera
    const bal = (await q("select balance_tributos($1) j", [PER])).j;
    chk('balance: crédito cuenta SOLO OCR ok (=63)', Number(bal.igv_credito) === 63, bal.igv_credito);

    // 9) balance_meses: el período aparece con cre=63, tilt='favor' (deb 0 < cre)
    const bm = (await q("select balance_meses() j")).j;
    const mrow = Array.isArray(bm) && bm.find(x => x.periodo === PER);
    chk('balance_meses: período con cre=63 y tilt=favor', mrow && Number(mrow.cre) === 63 && mrow.tilt === 'favor', mrow);

    // 10) listar_compras incluye ocr_estado
    const lc = (await q("select listar_compras($1) j", [PER])).j;
    chk('listar_compras incluye ocr_estado', Array.isArray(lc) && lc.length >= 3 && lc.every(x => 'ocr_estado' in x), lc.length);

    // 11) eliminar_compra
    await c.query("select eliminar_compra($1::jsonb)", [J({ id: id3 })]);
    const gone = (await q("select count(*)::int n from compras where id=$1", [id3])).n;
    chk('eliminar_compra borra la fila', gone === 0, gone);

    await c.query('rollback to savepoint t');   // revierte TODO lo de prueba; conserva el DDL

    if (pass) { await c.query('commit'); console.log('\n✅ COMMIT — Fase 2 backend OCR aplicado y verificado (tests ok, datos de prueba revertidos).'); }
    else { await c.query('rollback'); console.log('\n❌ ROLLBACK — algún test falló, nada se cambió.'); process.exitCode = 1; }
  } catch (e) {
    await c.query('rollback').catch(() => {});
    console.error('❌ ERROR, rollback:', e.message);
    process.exitCode = 1;
  } finally { await c.end(); }
})();
