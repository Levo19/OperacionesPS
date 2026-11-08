// VIGÍA DEL MUELLE (8-nov-2026, pedido de Luis tras el "ticket fantasma" del 31-oct).
//  1) Cierre del muelle a las 19:00 (antes 18:00).
//  2) muelle_presencia: cada apertura de la app queda registrada (quién / primera / última vez del día).
//  3) muelle_vigia_plan(): qué push toca mandar AHORA (hora Lima), sin repetir (muelle_avisos):
//       operador SIN registros hoy → 07:00 "entra y registra en tiempo real", luego cada hora;
//                                    últimas 4 h antes del cierre: "la app se cierra a las HH".
//       operador CON registros hoy → solo 1 h antes del cierre: "sube todos tus datos".
//       al cierre, operador sin NINGÚN registro → push a TODOS los admins del panel:
//                                    "X no registró nada hoy; un resumen de hoy no sale del sistema".
//  4) cron cada hora (:01) → Edge `muelle-vigia` (manda el Web Push VAPID).
// Todo en UNA transacción: si un chequeo falla, ROLLBACK (nada queda a medias).
const { Client } = require('pg'); const fs = require('fs');
const PASS = process.env.PGPASS || fs.readFileSync(__dirname + '/.pgpass', 'utf8').trim();
const c = new Client({ host: 'aws-1-us-west-2.pooler.supabase.com', port: 5432, user: 'postgres.lintmcxqxnrholslatul', password: PASS, database: 'postgres', ssl: { rejectUnauthorized: false } });
let fallas = 0;
const chk = (n, ok, extra) => { console.log((ok ? '  ✅ ' : '  ❌ ') + n + (extra ? '  ' + extra : '')); if (!ok) fallas++; };
const SOLO_PRUEBA = process.argv.includes('--prueba');   // corre todo y hace ROLLBACK

(async () => {
  await c.connect();
  await c.query('begin');
  try {
    // ── 1) horario
    await c.query("update app_config set hora_cierre='19:00', actualizado_at=now(), actualizado_por='Luis Vasquez (Levo)' where app_id='operacionesps'");
    chk('cierre del muelle 19:00', (await c.query("select hora_cierre from app_config where app_id='operacionesps'")).rows[0].hora_cierre === '19:00');

    // ── 2) presencia
    await c.query(`
      create table if not exists public.muelle_presencia (
        fecha date not null,
        auth_uid uuid not null,
        nombre text,
        primera timestamptz not null default now(),
        ultima timestamptz not null default now(),
        aperturas int not null default 1,
        primary key (fecha, auth_uid)
      )`);
    await c.query('alter table public.muelle_presencia enable row level security');
    await c.query('drop policy if exists muelle_presencia_admin on public.muelle_presencia');
    await c.query("create policy muelle_presencia_admin on public.muelle_presencia for select using (es_admin_app('ps'))");
    await c.query('revoke insert, update, delete, truncate, trigger, references on public.muelle_presencia from anon, authenticated');
    await c.query(`
      create or replace function public.muelle_ping()
      returns jsonb language plpgsql security definer set search_path to 'public','auth' as $$
      declare v_nom text;
      begin
        perform _req_staff();
        select nombre into v_nom from equipo where auth_uid = auth.uid() and activo limit 1;
        insert into muelle_presencia(fecha, auth_uid, nombre)
          values ((now() at time zone 'America/Lima')::date, auth.uid(), v_nom)
        on conflict (fecha, auth_uid) do update
          set ultima = now(), aperturas = muelle_presencia.aperturas + 1, nombre = coalesce(excluded.nombre, muelle_presencia.nombre);
        return jsonb_build_object('ok', true);
      end $$`);
    await c.query('revoke all on function public.muelle_ping() from public, anon');
    await c.query('grant execute on function public.muelle_ping() to authenticated');

    // ── 3) actividad + plan + registro de avisos
    // Registros del operador en el día (hora Lima) hechos HASTA p_hasta (para poder ensayar días pasados).
    await c.query(`
      create or replace function public._muelle_actividad(p_nombre text, p_dia date, p_hasta timestamptz default now())
      returns int language sql stable security definer set search_path to 'public' as $$
        with n as (select lower(trim(p_nombre)) k)
        select ( (select count(*) from operaciones, n where lower(trim(creado_por)) = n.k
                   and (creado_at at time zone 'America/Lima')::date = p_dia and creado_at <= p_hasta)
               + (select count(*) from movimientos, n where lower(trim(operador)) = n.k
                   and (registrado_at at time zone 'America/Lima')::date = p_dia and registrado_at <= p_hasta)
               + (select count(*) from caja_operador, n where lower(trim(operador)) = n.k
                   and (ts at time zone 'America/Lima')::date = p_dia and ts <= p_hasta)
               + (select count(*) from reservas, n where lower(trim(creado_por)) = n.k
                   and (creado_at at time zone 'America/Lima')::date = p_dia and creado_at <= p_hasta) )::int
      $$`);
    await c.query('revoke all on function public._muelle_actividad(text,date,timestamptz) from public, anon, authenticated');

    await c.query(`
      create table if not exists public.muelle_avisos (
        fecha date not null,
        clave text not null,
        enviados int default 0,
        avisado_at timestamptz default now(),
        primary key (fecha, clave)
      )`);
    await c.query('alter table public.muelle_avisos enable row level security');
    await c.query('drop policy if exists muelle_avisos_admin on public.muelle_avisos');
    await c.query("create policy muelle_avisos_admin on public.muelle_avisos for select using (es_admin_app('ps'))");
    await c.query('revoke insert, update, delete, truncate, trigger, references on public.muelle_avisos from anon, authenticated');

    await c.query(`
      create or replace function public.muelle_vigia_plan(p_ahora timestamptz default now())
      returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
      declare
        r app_config;
        v_loc timestamp := p_ahora at time zone 'America/Lima';
        v_hoy date := (p_ahora at time zone 'America/Lima')::date;
        v_h int := extract(hour from (p_ahora at time zone 'America/Lima'))::int;
        v_dow int := extract(dow from (p_ahora at time zone 'America/Lima'))::int;
        v_hc int; v_falta int; v_out jsonb := '[]'::jsonb; o record; v_n int; v_p muelle_presencia; v_det text;
        v_pri text;
      begin
        select * into r from app_config where app_id = 'operacionesps';
        if not found or r.estado <> 'abierta' or coalesce(r.hora_cierre,'') = ''
           or not (r.dias is null or v_dow = any(r.dias)) then return v_out; end if;
        v_hc := extract(hour from r.hora_cierre::time)::int;
        v_falta := v_hc - v_h;
        for o in
          select e.auth_uid, e.nombre from equipo e join equipo_accesos a on a.equipo_id = e.id
          where a.app = 'muelle' and a.rol = 'operador' and a.activo and e.activo and e.auth_uid is not null
        loop
          v_n := _muelle_actividad(o.nombre, v_hoy, p_ahora);
          v_pri := split_part(o.nombre, ' ', 1);
          if v_n = 0 and v_h >= 7 and v_falta > 4 then
            v_out := v_out || jsonb_build_object('clave', 'rec-' || v_h || '-' || o.auth_uid, 'destino', 'operador', 'uid', o.auth_uid,
              'titulo', case when v_h = 7 then '☀️ Buen día, ' || v_pri else '📋 ' || v_pri || ', aún no registras nada hoy' end,
              'cuerpo', case when v_h = 7 then 'Entra a Operaciones PS y registra cada salida y cobro en tiempo real, apenas ocurra.'
                             else 'Abre Operaciones PS y registra lo de hoy en tiempo real. Te recordaré cada hora hasta que registres.' end);
          elsif v_n = 0 and v_falta between 1 and 4 then
            v_out := v_out || jsonb_build_object('clave', 'fin-' || v_h || '-' || o.auth_uid, 'destino', 'operador', 'uid', o.auth_uid,
              'titulo', '⏰ La app se cierra a las ' || r.hora_cierre || ' (falta' || case when v_falta = 1 then ' 1 hora)' else 'n ' || v_falta || ' horas)' end,
              'cuerpo', v_pri || ', hoy no tienes NADA registrado. Registra tus salidas y cobros ahora: después del cierre no podrás.');
          elsif v_n > 0 and v_falta = 1 then
            v_out := v_out || jsonb_build_object('clave', 'ult-' || o.auth_uid, 'destino', 'operador', 'uid', o.auth_uid,
              'titulo', '⏰ En 1 hora se cierra Operaciones PS',
              'cuerpo', v_pri || ', sube todos tus datos antes de las ' || r.hora_cierre || ' y no cierres la app hasta que diga "todo subido".');
          end if;
          if v_n = 0 and v_falta <= 0 then
            select * into v_p from muelle_presencia where fecha = v_hoy and auth_uid = o.auth_uid;
            v_det := case
              when v_p.auth_uid is null then 'No abrió la app en todo el día.'
              when (v_p.primera at time zone 'America/Lima')::time >= r.hora_cierre::time
                then 'Recién abrió la app a las ' || to_char(v_p.primera at time zone 'America/Lima', 'HH24:MI') || ', ya cerrada.'
              else 'Abrió la app (' || to_char(v_p.primera at time zone 'America/Lima', 'HH24:MI') || ') pero no registró nada.' end;
            v_out := v_out || jsonb_build_object('clave', 'adm-' || o.auth_uid, 'destino', 'admins', 'uid', o.auth_uid,
              'titulo', '⚠️ ' || o.nombre || ' no registró nada hoy en el muelle',
              'cuerpo', v_det || ' Si te llega un resumen/ticket de hoy, NO salió del sistema.');
          end if;
        end loop;
        return coalesce((select jsonb_agg(x) from jsonb_array_elements(v_out) x
                          where not exists (select 1 from muelle_avisos m where m.fecha = v_hoy and m.clave = x->>'clave')), '[]'::jsonb);
      end $$`);
    await c.query('revoke all on function public.muelle_vigia_plan(timestamptz) from public, anon, authenticated');

    await c.query(`
      create or replace function public.muelle_vigia_marcar(p jsonb)
      returns void language sql security definer set search_path to 'public' as $$
        insert into muelle_avisos(fecha, clave, enviados)
        select (now() at time zone 'America/Lima')::date, x->>'clave', coalesce((x->>'enviados')::int, 0)
        from jsonb_array_elements(p) x
        on conflict (fecha, clave) do nothing
      $$`);
    await c.query('revoke all on function public.muelle_vigia_marcar(jsonb) from public, anon, authenticated');

    // suscripciones de UNA persona en UNA app (operador → su celular del muelle)
    await c.query(`
      create or replace function public.push_subs_de(p_uid uuid, p_app text)
      returns jsonb language sql stable security definer set search_path to 'public' as $$
        select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
        from push_subs s where s.auth_uid = p_uid and s.app = p_app and coalesce(s.fallos, 0) < 5
      $$`);
    await c.query('revoke all on function public.push_subs_de(uuid,text) from public, anon, authenticated');

    // ¿este dispositivo ya está suscrito? (gate obligatorio de las apps)
    await c.query(`
      create or replace function public.push_estado(p_endpoint text)
      returns jsonb language sql stable security definer set search_path to 'public','auth' as $$
        select jsonb_build_object('ok', true, 'suscrito', exists(select 1 from push_subs where endpoint = p_endpoint and auth_uid = auth.uid() and coalesce(fallos,0) < 5))
      $$`);
    await c.query('revoke all on function public.push_estado(text) from public, anon');
    await c.query('grant execute on function public.push_estado(text) to authenticated');

    // ── 4) disparador (pg_cron → Edge) — misma receta que cpe_guardian_disparar
    await c.query(`
      create or replace function public.muelle_vigia_disparar(p_prueba boolean default false)
      returns jsonb language plpgsql security definer set search_path to 'public','extensions' as $$
      declare v_sk text; v_resp text; begin
        select v into v_sk from private_cfg where k = 'service_role_key';
        if v_sk is null then return jsonb_build_object('ok', false, 'error', 'sin service key'); end if;
        perform http_set_curlopt('CURLOPT_TIMEOUT', '25');
        select content into v_resp from http(('POST', 'https://lintmcxqxnrholslatul.supabase.co/functions/v1/muelle-vigia',
          array[http_header('Authorization', 'Bearer ' || v_sk)], 'application/json',
          jsonb_build_object('prueba', coalesce(p_prueba, false))::text)::http_request);
        return coalesce(nullif(v_resp, ''), '{"ok":false,"error":"sin respuesta"}')::jsonb;
      exception when others then return jsonb_build_object('ok', false, 'error', sqlerrm);
      end $$`);
    await c.query('revoke all on function public.muelle_vigia_disparar(boolean) from public, anon, authenticated');
    await c.query("select cron.unschedule(jobid) from cron.job where jobname='muelle-vigia'");   // sin .catch: un error abortaría la transacción
    await c.query("select cron.schedule('muelle-vigia', '1 * * * *', $$select public.muelle_vigia_disparar(false)$$)");
    chk('cron muelle-vigia cada hora (:01)', (await c.query("select schedule from cron.job where jobname='muelle-vigia'")).rows[0]?.schedule === '1 * * * *');

    // ── ENSAYO con los datos REALES (31-oct sin registros, 1-nov con registros a las 17:36) ──
    const plan = async (iso) => (await c.query('select muelle_vigia_plan($1::timestamptz) p', [iso])).rows[0].p;
    const claves = (p) => p.map(x => x.clave.split('-')[0] + ':' + x.destino).join(',');
    let p;
    p = await plan('2026-10-31 06:30-05'); chk('31-oct 06:30 → nada (antes de las 7)', p.length === 0, claves(p));
    p = await plan('2026-10-31 07:01-05'); chk('31-oct 07:01 → "Buen día" al operador', p.length === 1 && p[0].clave.startsWith('rec-7-') && /Buen día/.test(p[0].titulo), p[0] && p[0].titulo);
    p = await plan('2026-10-31 11:01-05'); chk('31-oct 11:01 → recordatorio horario', p.length === 1 && p[0].clave.startsWith('rec-11-'), p[0] && p[0].titulo);
    p = await plan('2026-10-31 15:01-05'); chk('31-oct 15:01 → "se cierra, faltan 4 horas"', p.length === 1 && p[0].clave.startsWith('fin-15-') && /4 horas/.test(p[0].titulo), p[0] && p[0].titulo);
    p = await plan('2026-10-31 18:01-05'); chk('31-oct 18:01 → "falta 1 hora"', p.length === 1 && /1 hora/.test(p[0].titulo), p[0] && p[0].titulo);
    p = await plan('2026-10-31 19:01-05'); chk('31-oct 19:01 → alerta a ADMINS (no registró nada)', p.length === 1 && p[0].destino === 'admins' && /Agusto Huayra/.test(p[0].titulo), p[0] && (p[0].titulo + ' | ' + p[0].cuerpo));
    p = await plan('2026-11-01 17:50-05'); chk('1-nov 17:50 (ya registró) → nada', p.length === 0, claves(p));
    p = await plan('2026-11-01 18:01-05'); chk('1-nov 18:01 (con registros) → solo "sube tus datos"', p.length === 1 && p[0].clave.startsWith('ult-'), p[0] && p[0].titulo);
    p = await plan('2026-11-01 19:01-05'); chk('1-nov 19:01 (con registros) → SIN alerta a admins', p.length === 0, claves(p));
    p = await plan('2026-11-01 10:01-05'); chk('1-nov 10:01 (aún no registraba) → recordatorio', p.length === 1 && p[0].clave.startsWith('rec-10-'), claves(p));
    // dedupe: marcar y volver a pedir (en la fecha de HOY real)
    const hoyP = await plan(new Date().toISOString());
    if (hoyP.length) {
      await c.query('select muelle_vigia_marcar($1::jsonb)', [JSON.stringify(hoyP.map(x => ({ clave: x.clave, enviados: 0 })))]);
      chk('dedupe: un aviso marcado no se repite', (await plan(new Date().toISOString())).length === 0);
      await c.query("delete from muelle_avisos where fecha=(now() at time zone 'America/Lima')::date and clave = any($1)", [hoyP.map(x => x.clave)]);
    } else chk('dedupe (sin avisos en esta hora, se omite)', true);
    // presencia con sesión simulada del operador
    const op = (await c.query("select e.auth_uid::text u from equipo e join equipo_accesos a on a.equipo_id=e.id where a.app='muelle' and a.rol='operador' and a.activo and e.activo and e.auth_uid is not null limit 1")).rows[0];
    await c.query('savepoint sp');
    await c.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: op.u, role: 'authenticated' })]);
    await c.query('select muelle_ping()'); await c.query('select muelle_ping()');
    const pr = (await c.query("select aperturas from muelle_presencia where auth_uid=$1 and fecha=(now() at time zone 'America/Lima')::date", [op.u])).rows[0];
    chk('muelle_ping registra presencia (2 aperturas)', pr && pr.aperturas === 2);
    const pe = (await c.query("select push_estado('https://x.invalid/ep') d")).rows[0].d;
    chk('push_estado responde (no suscrito)', pe.ok === true && pe.suscrito === false);
    await c.query('rollback to savepoint sp');
    await c.query("select set_config('request.jwt.claims','',true)");
    // seguridad
    const priv = async (role, fn) => (await c.query('select has_function_privilege($1,$2,\'execute\') x', [role, fn])).rows[0].x;
    chk('plan/marcar/subs_de/disparar NO ejecutables por anon/authenticated',
      !(await priv('anon', 'public.muelle_vigia_plan(timestamptz)')) && !(await priv('authenticated', 'public.muelle_vigia_plan(timestamptz)'))
      && !(await priv('authenticated', 'public.muelle_vigia_marcar(jsonb)')) && !(await priv('authenticated', 'public.push_subs_de(uuid,text)'))
      && !(await priv('authenticated', 'public.muelle_vigia_disparar(boolean)')));
    chk('muelle_ping/push_estado: authenticated sí, anon no',
      (await priv('authenticated', 'public.muelle_ping()')) && !(await priv('anon', 'public.muelle_ping()'))
      && (await priv('authenticated', 'public.push_estado(text)')) && !(await priv('anon', 'public.push_estado(text)')));

    if (fallas || SOLO_PRUEBA) { await c.query('rollback'); console.log(fallas ? `\n❌ ${fallas} falla(s) → ROLLBACK` : '\n(modo --prueba) ROLLBACK'); }
    else { await c.query('commit'); console.log('\n✅ COMMIT'); }
  } catch (e) { await c.query('rollback'); console.error('ERROR → ROLLBACK:', e.message); process.exitCode = 1; }
  await c.end();
})();
