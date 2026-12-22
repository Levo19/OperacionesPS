-- ============================================================
-- Guards money-safety del 100x (2026-07-10). OperacionesPS + PS (backend compartido).
-- A1: admin_editar_contacto no bloqueaba cambio de tipo con historial → borraba receivables.
-- A2: admin_editar_contacto podía mutar CON-00 (VARIOS) nombre/tipo → contaminaba balance.
-- A3: actualizar_adicionales aceptaba jsonb no-objeto → reventaba vista/board. + helpers a prueba de contenedor.
-- A4: colisión de nombre en grupo/edición lanzaba error crudo → mensaje amable.
-- ============================================================

-- A3.1 — _adic_sum a prueba del CONTENEDOR (si no es objeto → 0, nunca lanza)
create or replace function _adic_sum(p jsonb)
  returns numeric language sql immutable as
$$
  select coalesce(sum(
    case
      when jsonb_typeof(e.value) = 'number' then (e.value #>> '{}')::numeric
      when jsonb_typeof(e.value) = 'string'
           and trim(e.value #>> '{}') ~ '^-?[0-9]+(\.[0-9]+)?$'
        then trim(e.value #>> '{}')::numeric
      else 0
    end
  ), 0)
  from jsonb_each(case when jsonb_typeof(coalesce(p,'{}'::jsonb)) = 'object' then p else '{}'::jsonb end) as e(k, value);
$$;

-- A3.2 — _adic_txt a prueba del contenedor
create or replace function _adic_txt(p jsonb)
  returns text language sql immutable as
$$
  select coalesce(string_agg(k||':'||v, ','), '')
  from jsonb_each_text(case when jsonb_typeof(coalesce(p,'{}'::jsonb)) = 'object' then p else '{}'::jsonb end) as t(k,v);
$$;

-- A3.3 — actualizar_adicionales valida que sea objeto {clave:monto}
create or replace function actualizar_adicionales(p_mov text, p_adic jsonb)
  returns void language plpgsql security definer set search_path to 'public' as
$$
begin
  perform _req_staff();
  if p_adic is not null and jsonb_typeof(p_adic) <> 'object' then
    raise exception 'ADICIONALES_INVALIDO: debe ser un objeto {clave:monto}';
  end if;
  update movimientos set adicionales = coalesce(p_adic, '{}'::jsonb) where id = p_mov;
  if not found then raise exception 'NO_EXISTE: movimiento %', p_mov; end if;
end $$;

-- A1 + A2 + A4 — admin_editar_contacto con guards:
--   · CON-00 (VARIOS): único e intocable en nombre/tipo; SOLO su precio se edita.
--   · Cambiar el tipo de un contacto CON historial → prohibido (movería/borraría receivables).
--   · Colisión de (nombre,tipo) → mensaje amable.
create or replace function admin_editar_contacto(p_id text, p_nombre text, p_tipo text, p_precio numeric)
  returns void language plpgsql security definer set search_path to 'public','auth' as
$$
declare v_t text; v_nom text; v_cur record; v_refs int;
begin
  perform _req_admin();
  select id, nombre, tipo into v_cur from contactos where id = p_id;
  if not found then raise exception 'NO_EXISTE: contacto %', p_id; end if;

  -- A2: VARIOS/CON-00 es único → solo precio
  if p_id = 'CON-00' then
    if p_precio is not null then update contactos set precio_defecto = p_precio where id = 'CON-00'; end if;
    return;
  end if;

  v_t   := case when p_tipo   is null then v_cur.tipo else _tipo_con(p_tipo) end;
  v_nom := case when p_nombre is null then null else upper(regexp_replace(btrim(p_nombre), '\s+', ' ', 'g')) end;

  -- A1: cambio de tipo con historial → bloqueado
  if v_t is distinct from v_cur.tipo then
    v_refs := (select count(*) from movimientos where contacto_id=p_id or contacto_pase_id=p_id or agencia_comprada_id=p_id)
            + (select count(*) from caja_operador where contacto_id=p_id);
    if v_refs > 0 then
      raise exception 'TIENE_MOVIMIENTOS: no se puede cambiar el tipo de % (tiene % registros); crea otro tipo desde el modal', v_cur.nombre, v_refs;
    end if;
  end if;

  update contactos set
      nombre = coalesce(v_nom, nombre),
      tipo   = v_t,
      precio_defecto = case when v_t='aliado' then 0 when p_precio is not null then p_precio else precio_defecto end
    where id = p_id;
exception
  when unique_violation then
    raise exception 'NOMBRE_YA_EXISTE: ya existe un contacto con ese nombre en ese tipo';
end $$;
grant execute on function admin_editar_contacto(text,text,text,numeric) to authenticated;

-- A4 — admin_guardar_contacto_grupo: mismo cuerpo + mensaje amable en colisión
create or replace function admin_guardar_contacto_grupo(p_nombre_old text, p_nombre text, p_items jsonb)
  returns jsonb language plpgsql security definer set search_path to 'public','auth' as
$$
declare
  v_old text := _norm_nom(p_nombre_old);
  v_nom text := upper(regexp_replace(btrim(coalesce(p_nombre,'')), '\s+', ' ', 'g'));
  it jsonb; v_t text; r record; v_refs int;
  v_created int := 0; v_updated int := 0; v_deleted int := 0;
  v_keep text[] := '{}';
begin
  perform _req_admin();
  if v_nom = '' then raise exception 'NOMBRE_REQUERIDO'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'TIPOS_REQUERIDOS: marca al menos un tipo';
  end if;

  for it in select value from jsonb_array_elements(p_items) loop
    v_t := _tipo_con(it->>'tipo');
    if v_t = 'libre' then raise exception 'LIBRE_NO_PERMITIDO: el tipo Libre/Varios es único y no se edita aquí'; end if;
    v_keep := v_keep || v_t;
    select id into r from contactos where _norm_nom(nombre) = v_old and tipo = v_t limit 1;
    if found then
      update contactos set nombre = v_nom,
        precio_defecto = case when v_t='aliado' then 0 else coalesce(nullif(it->>'precio','')::numeric,0) end
       where id = r.id;
      v_updated := v_updated + 1;
    else
      perform admin_crear_contacto(v_nom, it->>'tipo', coalesce(nullif(it->>'precio','')::numeric,0));
      v_created := v_created + 1;
    end if;
  end loop;

  for r in select id, tipo from contactos
             where _norm_nom(nombre) = v_old and tipo <> all(v_keep) and tipo <> 'libre' and id <> 'CON-00' loop
    v_refs := (select count(*) from movimientos where contacto_id=r.id or contacto_pase_id=r.id or agencia_comprada_id=r.id)
            + (select count(*) from caja_operador where contacto_id=r.id);
    if v_refs > 0 then
      raise exception 'TIENE_MOVIMIENTOS: no se puede quitar el tipo % de % (tiene % registros)', r.tipo, v_nom, v_refs;
    end if;
    delete from contactos where id = r.id;
    v_deleted := v_deleted + 1;
  end loop;

  return jsonb_build_object('created',v_created,'updated',v_updated,'deleted',v_deleted,'nombre',v_nom);
exception
  when unique_violation then
    raise exception 'NOMBRE_YA_EXISTE: ya existe un contacto con ese nombre en ese tipo';
end $$;
grant execute on function admin_guardar_contacto_grupo(text,text,jsonb) to authenticated;
