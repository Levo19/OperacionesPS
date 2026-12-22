-- ============================================================
-- OperacionesPS · Facturación — ZARPE → CPEs (panel). 100% Supabase.
-- Extiende zarpe_pax (cantidad + servicios), marca zarpe_cerrado en operaciones,
-- y agrega RPCs: listar zarpes pendientes (con foto+conciliación), OCR→tablilla,
-- guardar tablilla, cerrar, conciliación por operación. La emisión en lote la
-- orquesta el frontend (1 emitir_comprobante por fila, idempotente por local_id).
-- ============================================================

-- Precios reales del paquete (con IGV; el emit desglosa gravada/IGV; unidad ZZ=servicio SUNAT/NubeFact)
update servicios set precio_defecto = 20 where lower(nombre) like 'paseo en bote%islas ballestas%';
update servicios set precio_defecto = 5  where lower(nombre) like 'guiado%islas ballestas%';

-- zarpe_pax: cantidad (pax que factura la fila) + servicios (líneas del CPE de esa fila)
alter table zarpe_pax  add column if not exists cantidad  int   default 1;
alter table zarpe_pax  add column if not exists servicios jsonb default '[]'::jsonb;
-- operaciones: marcador "zarpe cerrado" → sale de la lista de pendientes
alter table operaciones add column if not exists zarpe_cerrado boolean default false;

-- 1) listar_zarpes_pendientes(desde,hasta): ops con foto de zarpe, NO cerradas, con conciliación
create or replace function listar_zarpes_pendientes(p_desde date default null, p_hasta date default null)
  returns jsonb language plpgsql stable security definer set search_path=public, auth as
$$ declare v jsonb; begin
  perform _req_staff();
  select coalesce(jsonb_agg(x order by x.fecha desc, x.hora_salida desc nulls last), '[]'::jsonb) into v from (
    select o.id, to_char(o.fecha,'YYYY-MM-DD') fecha, o.hora_salida,
      coalesce(e.nombre, 'Lancha ('||o.bote_id||')') bote, coalesce(o.destino,'') destino, o.foto_zarpe_url,
      (select ocupados from _aforo(o.id)) pax_declarado,
      coalesce((select sum(z.cantidad) from zarpe_pax z where z.id_operacion=o.id and z.estado='facturado'),0) pax_facturado,
      coalesce((select sum(z.cantidad) from zarpe_pax z where z.id_operacion=o.id),0) pax_planificado,
      (select count(*) from zarpe_pax z where z.id_operacion=o.id)::int pax_leidos,
      exists(select 1 from zarpe_pax z where z.id_operacion=o.id) jalado
    from operaciones o left join embarcaciones e on e.id = o.bote_id
    where coalesce(o.foto_zarpe_url,'') <> '' and not coalesce(o.zarpe_cerrado,false)
      and (p_desde is null or o.fecha >= p_desde) and (p_hasta is null or o.fecha <= p_hasta)
  ) x;
  return v;
end $$;
grant execute on function listar_zarpes_pendientes(date,date) to authenticated;

-- 2) registrar_zarpe_ocr(op, pax[]): re-lee → reemplaza los NO facturados con cantidad=1 + paquete default. Marca jalado (rows existen).
create or replace function registrar_zarpe_ocr(p_operacion text, p_pax jsonb, p_por text default null)
  returns jsonb language plpgsql security definer set search_path=public, auth as
$$ declare r jsonb; v_pkg jsonb; n int := 0; begin
  perform _req_staff();
  if coalesce(p_operacion,'') = '' then raise exception 'OPERACION_REQUERIDA'; end if;
  if jsonb_typeof(p_pax) <> 'array' then raise exception 'PAX_ARRAY: se requiere un array'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'nombre',nombre,'precio',precio_defecto,'unidad',unidad) order by orden),'[]'::jsonb)
    into v_pkg from servicios where paquete_zarpe and activo;
  delete from zarpe_pax where id_operacion = p_operacion and estado <> 'facturado';   -- re-lectura reemplaza lo no facturado
  for r in select * from jsonb_array_elements(p_pax) loop
    insert into zarpe_pax(id_operacion, documento, tipo_doc, nombre, empresa, cantidad, servicios, creado_por)
      values(p_operacion, nullif(r->>'documento',''), nullif(r->>'tipo_doc',''), nullif(r->>'nombre',''), nullif(r->>'empresa',''),
             coalesce((r->>'cantidad')::int, 1), coalesce(r->'servicios', v_pkg), p_por)
      on conflict (id_operacion, documento) where documento is not null do nothing;   -- ya facturado con ese doc → no duplica
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'leidos', n, 'paquete', v_pkg);
end $$;
grant execute on function registrar_zarpe_ocr(text,jsonb,text) to authenticated;

-- 3) guardar_zarpe_tablilla(op, filas[]): actualiza cantidad + servicios por fila (solo NO facturadas)
create or replace function guardar_zarpe_tablilla(p_operacion text, p_filas jsonb)
  returns jsonb language plpgsql security definer set search_path=public, auth as
$$ declare f jsonb; n int := 0; begin
  perform _req_staff();
  if jsonb_typeof(p_filas) <> 'array' then raise exception 'FILAS_ARRAY'; end if;
  for f in select * from jsonb_array_elements(p_filas) loop
    update zarpe_pax set
        cantidad  = greatest(coalesce((f->>'cantidad')::int, cantidad), 0),
        servicios = coalesce(f->'servicios', servicios)
      where id = f->>'id' and id_operacion = p_operacion and estado <> 'facturado';
    if found then n := n + 1; end if;
  end loop;
  return jsonb_build_object('ok', true, 'actualizados', n);
end $$;
grant execute on function guardar_zarpe_tablilla(text,jsonb) to authenticated;

-- 4) listar_zarpe_pax(op): AHORA incluye cantidad + servicios (recrea la de facturacion_modulos con los campos nuevos)
create or replace function listar_zarpe_pax(p_operacion text)
  returns jsonb language plpgsql stable security definer set search_path=public, auth as
$$ declare v jsonb; begin perform _req_staff();
  select coalesce(jsonb_agg(to_jsonb(x) order by x.creado_at), '[]'::jsonb) into v from (
    select z.id, z.documento, z.tipo_doc, z.nombre, z.empresa, z.cantidad, z.servicios, z.estado, z.id_comprobante, z.creado_at,
           c.serie, c.numero, c.estado est_cpe, c.enlace_pdf
    from zarpe_pax z left join comprobantes c on c.id = z.id_comprobante
    where z.id_operacion = p_operacion) x;
  return v; end $$;
grant execute on function listar_zarpe_pax(text) to authenticated;

-- 5) cerrar_zarpe(op): marca zarpe_cerrado → sale de la lista de pendientes
create or replace function cerrar_zarpe(p_operacion text, p_cerrar boolean default true)
  returns jsonb language plpgsql security definer set search_path=public, auth as
$$ begin perform _req_staff();
  update operaciones set zarpe_cerrado = coalesce(p_cerrar,true) where id = p_operacion;
  if not found then raise exception 'OPERACION_NO_EXISTE: %', p_operacion; end if;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function cerrar_zarpe(text,boolean) to authenticated;

-- 6) conciliacion_zarpe_op(op): pax declarado (aforo) vs Σ cantidad (planificado / facturado) + ids de CPE
create or replace function conciliacion_zarpe_op(p_operacion text)
  returns jsonb language plpgsql stable security definer set search_path=public, auth as
$$ declare v_dec int; v_plan int; v_fact int; v_cpe jsonb; v_cerr boolean; begin
  perform _req_staff();
  v_dec  := coalesce((select ocupados from _aforo(p_operacion)), 0);
  v_plan := coalesce((select sum(cantidad) from zarpe_pax where id_operacion=p_operacion), 0);
  v_fact := coalesce((select sum(cantidad) from zarpe_pax where id_operacion=p_operacion and estado='facturado'), 0);
  select coalesce(jsonb_agg(distinct id_comprobante), '[]'::jsonb) into v_cpe
    from zarpe_pax where id_operacion=p_operacion and id_comprobante is not null;
  select coalesce(zarpe_cerrado,false) into v_cerr from operaciones where id=p_operacion;
  return jsonb_build_object('operacion',p_operacion,'pax_declarado',v_dec,'pax_planificado',v_plan,
    'pax_facturado',v_fact,'concilia', (v_plan = v_dec), 'cerrado', coalesce(v_cerr,false), 'cpe_ids', v_cpe);
end $$;
grant execute on function conciliacion_zarpe_op(text) to authenticated;
