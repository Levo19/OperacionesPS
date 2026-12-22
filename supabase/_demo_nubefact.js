// Validación EN VIVO contra NubeFact DEMO. Lee RUTA/TOKEN de entorno (NO se guardan en archivo).
// Uso:  NF_RUTA="..." NF_TOKEN="..." node _demo_nubefact.js
// Emite REAL a la cuenta demo (consume correlativo BBB1/FFF1 demo). Valida header crudo + payload + export.
const { Client } = require('pg'); const fs = require('fs');
const PASS = process.env.PGPASS || fs.readFileSync(__dirname + '/.pgpass', 'utf8').trim();
const RUTA = process.env.NF_RUTA, TOKEN = process.env.NF_TOKEN;
if (!RUTA || !TOKEN) { console.error('Falta NF_RUTA / NF_TOKEN en entorno'); process.exit(1); }
const c = new Client({ host: 'aws-1-us-west-2.pooler.supabase.com', port: 5432, user: 'postgres.lintmcxqxnrholslatul', password: PASS, database: 'postgres', ssl: { rejectUnauthorized: false } });
const J = x => JSON.stringify(x);

(async () => {
  await c.connect();
  try {
    const uid = (await c.query("select auth_uid::text u from app_usuarios where rol='Administrador' and activo and auth_uid is not null limit 1")).rows[0]?.u;
    if (!uid) throw new Error('no hay Administrador con auth_uid');
    await c.query("select set_config('request.jwt.claims', $1, false)", [J({ sub: uid, role: 'authenticated' })]);  // false = sesión (persiste entre queries)

    // 1) config demo: ruta+token, modo demo, ACTIVO real; series demo BBB1/FFF1
    await c.query("select admin_set_facturacion_config($1,$2,null,null,'demo',true)", [RUTA, TOKEN]);
    await c.query("select admin_set_series('BBB1','FFF1')");
    // alinear al correlativo real de la cuenta demo se hará según respuesta; arrancamos y NubeFact manda el nº
    const cfg = (await c.query("select get_facturacion_config() j")).rows[0].j;
    console.log('config:', J({ activo: cfg.activo, modo: cfg.modo, b: cfg.serie_boleta, f: cfg.serie_factura, series: cfg.series }));

    const emit = async (label, sql, params) => {
      try {
        const r = (await c.query(sql, params)).rows[0].j;
        console.log(`\n▶ ${label}`);
        console.log('  estado:', r.estado, '| serie-nº:', r.serie + '-' + r.numero, '| total:', r.total, '| igv:', r.igv);
        console.log('  pdf:', (r.pdf || '').slice(0, 80));
        if (r.errores) console.log('  ⚠ errores:', String(r.errores).slice(0, 200));
        return r;
      } catch (e) { console.log(`\n▶ ${label}\n  ✗ EXCEPCIÓN:`, e.message.split('\n')[0].slice(0, 200)); return null; }
    };

    // 2) BOLETA varios S/30 (gravado 18%)
    await emit('BOLETA varios S/30 (gravado)',
      "select emitir_comprobante(2,'BBB1','0','','CLIENTE VARIOS','',$1::jsonb,false,'PEN','panel',null,'Demo','DEMO-B'||floor(extract(epoch from clock_timestamp()))::text,null,null,false,null) j",
      [J([{ descripcion: 'Tour Islas Ballestas', cantidad: 1, precio: 30 }])]);

    // 3) FACTURA a RUC (gravado 18%)
    await emit('FACTURA RUC (gravado)',
      "select emitir_comprobante(1,'FFF1','6','20131312955','TURISMO PARACAS SAC','',$1::jsonb,false,'PEN','panel',null,'Demo','DEMO-F'||floor(extract(epoch from clock_timestamp()))::text,null,'AV GRAU 123 PISCO',false,'Transferencia') j",
      [J([{ descripcion: 'Tour Islas Ballestas', cantidad: 2, precio: 50 }])]);

    // 4) FACTURA EXPORTACIÓN (pasaporte + paquete 2 servicios, 0% IGV)
    await emit('FACTURA EXPORTACIÓN 0% (pasaporte + bote + guía)',
      "select emitir_comprobante(1,'FFF1','7','X1234567','JOHN SMITH','',$1::jsonb,false,'PEN','panel',null,'Demo','DEMO-EX'||floor(extract(epoch from clock_timestamp()))::text,null,null,true,null,true) j",
      [J([{ descripcion: 'Transporte turistico en bote', cantidad: 1, precio: 60 }, { descripcion: 'Guiado turistico', cantidad: 1, precio: 20 }])]);

    console.log('\n— fin —');
  } catch (e) { console.error('ERROR:', e.message); process.exitCode = 1; }
  finally { await c.end(); }
})();
