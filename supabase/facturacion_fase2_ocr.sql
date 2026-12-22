-- ============================================================
-- OperacionesPS · Facturación — FASE 2: Subir compra + OCR (estado ✓/✗) + semáforo por mes
-- ------------------------------------------------------------
-- Aplicar DESPUÉS de facturacion_tributacion.sql. Idempotente / aditivo / seguro de re-ejecutar.
-- 100% Supabase: Storage (compras-fotos) + RPCs security-definer + Edge extraer-compra (OCR). Cero GAS.
--
-- Flujo:
--   1) foto → Storage (bucket privado compras-fotos)
--   2) crear_compra_foto  → fila con la foto, ocr_estado='pendiente'
--   3) Edge extraer-compra (OCR) lee ruc/base/igv/total/fecha/razon
--      · éxito → actualizar_compra_ocr(id, ...)  → ocr_estado='ok'  (misma fila, NO duplica)
--      · falla → marcar_compra_ocr_fallo(id)      → ocr_estado='fallo' (foto queda para re-intento)
--   4) re-leer OCR = repetir 3 sobre el MISMO id (no crea fila nueva)
-- ============================================================

-- ── 1 · Estado de OCR en compras ──────────────────────────────────────────────
alter table compras add column if not exists ocr_estado   text default 'ok';  -- ok | fallo | pendiente | duplicado
alter table compras add column if not exists ocr_intentos int default 0;
alter table compras add column if not exists ocr_raw      jsonb;               -- respuesta cruda del OCR (debug/re-display)

-- ── 2 · crear_compra_foto: fila mínima con solo la foto (OCR pendiente) ───────
create or replace function crear_compra_foto(p jsonb)
  returns jsonb language plpgsql security definer set search_path=public, auth as
$$ declare v_id text; v_per text; v_autor text; begin
  perform _req_admin();
  v_per := coalesce(nullif(p->>'periodo',''), to_char((now() at time zone 'America/Lima')::date,'YYYY-MM'));
  if v_per !~ '^\d{4}-\d{2}$' then raise exception 'PERIODO_INVALIDO: use YYYY-MM (recibido: %)', v_per; end if;
  select nombre into v_autor from app_usuarios where auth_uid = auth.uid();
  insert into compras(foto_url, foto_path, periodo, ocr_estado, ocr_intentos, creado_por)
    values(nullif(p->>'foto_url',''), nullif(p->>'foto_path',''), v_per, 'pendiente', 0, v_autor)
    returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'periodo', v_per);
end $$;
grant execute on function crear_compra_foto(jsonb) to authenticated;

-- ── 3 · actualizar_compra_ocr: rellena la fila (por id) con lo leído — re-lee SIN duplicar ──
create or replace function actualizar_compra_ocr(p jsonb)
  returns jsonb language plpgsql security definer set search_path=public, auth as
$$ declare v_id text; v_base numeric; v_igv numeric; v_total numeric; v_fecha date; v_dup text; begin
  perform _req_admin();
  v_id := nullif(p->>'id',''); if v_id is null then raise exception 'ID_REQUERIDO'; end if;
  v_base  := coalesce((p->>'base')::numeric,0);
  v_igv   := coalesce((p->>'igv')::numeric,0);
  v_total := coalesce((p->>'total')::numeric,0);
  -- sanity: mismas reglas que registrar_compra (evita inflar crédito con OCR mal leído)
  if v_igv > v_base * 0.19 + 0.10 then raise exception 'IGV_INCOHERENTE: IGV (%) > 19%% de base (%)', v_igv, v_base; end if;
  if abs(v_total - (v_base + v_igv)) > 0.10 then raise exception 'TOTAL_NO_CUADRA: base+IGV (%) != total (%)', (v_base+v_igv), v_total; end if;
  v_fecha := case when (p->>'fecha') ~ '^\d{4}-\d{2}-\d{2}$' then (p->>'fecha')::date else null end;
  -- dedupe primario: si OTRA fila ya tiene ese (ruc,serie,numero) → marca duplicado, no infla crédito
  if nullif(p->>'ruc_proveedor','') is not null and nullif(p->>'serie','') is not null and nullif(p->>'numero','') is not null then
    select id into v_dup from compras
      where ruc_proveedor = p->>'ruc_proveedor' and serie = p->>'serie' and numero = p->>'numero' and id <> v_id;
    if v_dup is not null then
      update compras set ocr_estado='duplicado', ocr_intentos=ocr_intentos+1, ocr_raw=coalesce(p->'raw',ocr_raw) where id=v_id;
      return jsonb_build_object('ok', false, 'motivo','duplicado','dup_id',v_dup,'id',v_id);
    end if;
  end if;
  -- dedupe FALLBACK (P2 fix): si el OCR no leyó 'numero', evita doble crédito de la MISMA factura
  -- por (ruc, fecha, total) entre filas ya 'ok'. Cubre el hueco del dedupe primario.
  if nullif(p->>'numero','') is null and nullif(p->>'ruc_proveedor','') is not null and v_fecha is not null and v_total > 0 then
    select id into v_dup from compras
      where ruc_proveedor = p->>'ruc_proveedor' and fecha = v_fecha and abs(coalesce(total,0) - v_total) < 0.01
        and coalesce(ocr_estado,'ok') = 'ok' and id <> v_id;
    if v_dup is not null then
      update compras set ocr_estado='duplicado', ocr_intentos=ocr_intentos+1, ocr_raw=coalesce(p->'raw',ocr_raw) where id=v_id;
      return jsonb_build_object('ok', false, 'motivo','duplicado','dup_id',v_dup,'id',v_id);
    end if;
  end if;
  update compras set
      ruc_proveedor = nullif(p->>'ruc_proveedor',''), razon_social = nullif(p->>'razon_social',''),
      tipo_doc = nullif(p->>'tipo_doc',''), serie = nullif(p->>'serie',''), numero = nullif(p->>'numero',''),
      fecha = v_fecha, base = v_base, igv = v_igv, total = v_total,
      -- P1 fix (tributario): el crédito se archiva en el MES DE LA FACTURA (fecha), no en el mes que se veía al subir.
      periodo = case when v_fecha is not null then to_char(v_fecha,'YYYY-MM') else periodo end,
      ocr_estado = 'ok', ocr_intentos = ocr_intentos + 1, ocr_raw = coalesce(p->'raw', ocr_raw)
    where id = v_id;
  if not found then raise exception 'COMPRA_NO_EXISTE: %', v_id; end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
grant execute on function actualizar_compra_ocr(jsonb) to authenticated;

-- ── 4 · marcar_compra_ocr_fallo: OCR no pudo leer → 'fallo' (foto queda para re-intento) ──
create or replace function marcar_compra_ocr_fallo(p jsonb)
  returns jsonb language plpgsql security definer set search_path=public, auth as
$$ declare v_id text; begin
  perform _req_admin();
  v_id := nullif(p->>'id',''); if v_id is null then raise exception 'ID_REQUERIDO'; end if;
  update compras set ocr_estado='fallo', ocr_intentos=ocr_intentos+1, ocr_raw=coalesce(p->'raw', ocr_raw) where id=v_id;
  if not found then raise exception 'COMPRA_NO_EXISTE: %', v_id; end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
grant execute on function marcar_compra_ocr_fallo(jsonb) to authenticated;

-- ── 5 · eliminar_compra: borrar foto/compra (limpieza) ───────────────────────
create or replace function eliminar_compra(p jsonb)
  returns jsonb language plpgsql security definer set search_path=public, auth as
$$ declare v_id text; begin
  perform _req_admin();
  v_id := nullif(p->>'id',''); if v_id is null then raise exception 'ID_REQUERIDO'; end if;
  delete from compras where id = v_id;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function eliminar_compra(jsonb) to authenticated;

-- ── 6 · listar_compras: incluir foto_url + estado OCR ─────────────────────────
create or replace function listar_compras(p_periodo text default null)
  returns jsonb language plpgsql stable security definer set search_path=public, auth as
$$ declare v jsonb; per text; begin
  perform _req_admin();
  per := coalesce(nullif(p_periodo,''), to_char((now() at time zone 'America/Lima')::date,'YYYY-MM'));
  select coalesce(jsonb_agg(to_jsonb(x) order by x.creado_at desc), '[]'::jsonb) into v from (
    select id, ruc_proveedor, razon_social, tipo_doc, serie, numero, fecha, base, igv, total,
           foto_url, foto_path, periodo, ocr_estado, ocr_intentos, creado_at
    from compras where periodo = per
  ) x;
  return v;
end $$;
grant execute on function listar_compras(text) to authenticated;

-- ── 7 · balance_tributos: contar SOLO compras con OCR 'ok' (no pendiente/fallo/duplicado) ──
-- (idéntica a facturacion_tributacion.sql salvo el filtro coalesce(ocr_estado,'ok')='ok' en compras)
create or replace function balance_tributos(p_periodo text default null)
  returns jsonb language plpgsql stable security definer set search_path=public, auth as
$$ declare per text; v_debito numeric; v_credito numeric; v_export numeric; v_grav numeric; v_exon numeric;
     v_ingresos numeric; v_gastos numeric; v_igv_por_pagar numeric; v_renta_pc numeric; begin
  perform _req_admin();
  per := coalesce(nullif(p_periodo,''), to_char((now() at time zone 'America/Lima')::date,'YYYY-MM'));
  select coalesce(sum(total_igv),0), coalesce(sum(total_gravada),0), coalesce(sum(total_exportacion),0), coalesce(sum(total_exonerada),0)
    into v_debito, v_grav, v_export, v_exon
    from comprobantes
    where estado in ('aceptada','pendiente') and to_char(creado_at at time zone 'America/Lima','YYYY-MM') = per;
  select coalesce(sum(igv),0) into v_credito from compras where periodo = per and coalesce(ocr_estado,'ok')='ok';
  v_igv_por_pagar := greatest(v_debito - v_credito, 0);
  v_ingresos := v_grav + v_export + v_exon;
  select coalesce(sum(base),0) into v_gastos from compras where periodo = per and coalesce(ocr_estado,'ok')='ok';
  v_renta_pc := round(v_ingresos * 0.015, 2);
  return jsonb_build_object(
    'periodo', per, 'igv_debito', v_debito, 'igv_credito', v_credito, 'igv_por_pagar', v_igv_por_pagar,
    'saldo_a_favor', greatest(v_credito - v_debito, 0), 'base_gravada', v_grav, 'total_exportacion', v_export,
    'cobertura_pct', case when v_debito > 0 then round(least(v_credito / v_debito, 1) * 100) else 0 end,
    'ingresos_netos', v_ingresos, 'gastos_deducibles', v_gastos, 'renta_pago_cuenta', v_renta_pc,
    'total_a_pagar_mes', round(v_igv_por_pagar + v_renta_pc, 2));
end $$;
grant execute on function balance_tributos(text) to authenticated;

-- ── 8 · proyeccion_renta: gastos solo de compras OCR 'ok' ─────────────────────
create or replace function proyeccion_renta(p_anio int default null)
  returns jsonb language plpgsql stable security definer set search_path=public, auth as
$$ declare v_anio int; v_ingresos numeric; v_gastos numeric; v_utilidad numeric; v_renta numeric; v_adelantos numeric; v_por_regularizar numeric; begin
  perform _req_admin();
  v_anio := coalesce(p_anio, extract(year from (now() at time zone 'America/Lima'))::int);
  select coalesce(sum(total_gravada + total_exportacion + total_exonerada),0) into v_ingresos
    from comprobantes where estado in ('aceptada','pendiente') and to_char(creado_at at time zone 'America/Lima','YYYY') = v_anio::text;
  select coalesce(sum(base),0) into v_gastos from compras where left(periodo,4) = v_anio::text and coalesce(ocr_estado,'ok')='ok';
  v_utilidad := greatest(v_ingresos - v_gastos, 0);
  v_renta := round(v_utilidad * 0.295, 2);
  v_adelantos := round(v_ingresos * 0.015, 2);
  v_por_regularizar := greatest(v_renta - v_adelantos, 0);
  return jsonb_build_object('anio', v_anio, 'ingresos_anual', v_ingresos, 'gastos_anual', v_gastos,
    'utilidad', v_utilidad, 'renta_anual', v_renta, 'adelantos', v_adelantos, 'renta_por_regularizar', v_por_regularizar);
end $$;
grant execute on function proyeccion_renta(int) to authenticated;

-- ── 9 · balance_meses: SEMÁFORO — deb (IGV ventas) vs cre (IGV compras) por período ──
-- Una sola llamada para colorear TODOS los chips de mes (verde=favor / rojo=debes / neutro).
create or replace function balance_meses()
  returns jsonb language plpgsql stable security definer set search_path=public, auth as
$$ declare v jsonb; begin
  perform _req_admin();
  with ventas as (
    select to_char(creado_at at time zone 'America/Lima','YYYY-MM') per, coalesce(sum(total_igv),0) deb
      from comprobantes where estado in ('aceptada','pendiente') group by 1),
  compr as (
    select periodo per, coalesce(sum(igv),0) cre from compras where coalesce(ocr_estado,'ok')='ok' group by 1),
  meses as (select per from ventas union select per from compr)
  select coalesce(jsonb_agg(jsonb_build_object(
      'periodo', m.per, 'deb', coalesce(vt.deb,0), 'cre', coalesce(c.cre,0),
      'tilt', case when coalesce(vt.deb,0) > coalesce(c.cre,0) then 'debes'
                   when coalesce(c.cre,0) > coalesce(vt.deb,0) then 'favor' else 'neutro' end
    ) order by m.per desc), '[]'::jsonb) into v
    from meses m left join ventas vt on vt.per=m.per left join compr c on c.per=m.per;
  return v;
end $$;
grant execute on function balance_meses() to authenticated;
