-- ============================================================
-- Contactos: idempotencia (una fila por nombre+tipo) + creación multi-tipo. (2026-07-09)
-- Regla del dueño: "solo debe existir UNA fila por nombreContacto+tipoContacto;
-- si existen dos, se elimina una. Idempotente para que no se duplique. El modal nuevo
-- crea varias filas pero con tipos distintos. Libre NO se crea aquí (único/exclusivo).
-- Normalizar nombre: quitar espacios inicio/fin, colapsar los del medio a uno, y que
-- mayús/minús/combinado sean el MISMO (SIX PASANGER == six pasanger == Six  Pasanger)."
-- Modelo intacto: un contacto multi-tipo = varias filas (Almora → agencia:25 + aliado:0).
-- Backend compartido OPS + PS.
-- ============================================================

-- Helper: clave canónica del nombre (trim + colapsar espacios internos + minúsculas).
-- Se usa idéntico en dedup, índice único e idempotencia → nunca se desalinean.
create or replace function _norm_nom(t text)
  returns text language sql immutable as
$$ select lower(regexp_replace(btrim(coalesce(t,'')), '\s+', ' ', 'g')) $$;

-- 1) DEDUP: colapsar (nombre-normalizado, tipo) duplicados. Repunta refs al sobreviviente y borra el resto.
do $mig$
declare g record; surv text; loser text;
begin
  for g in
    select _norm_nom(nombre) nn, tipo, array_agg(id) ids
    from contactos group by _norm_nom(nombre), tipo having count(*) > 1
  loop
    select ct.id into surv from contactos ct
     where ct.id = any(g.ids)
     order by (
       (select count(*) from movimientos where contacto_id = ct.id) +
       (select count(*) from movimientos where contacto_pase_id = ct.id) +
       (select count(*) from movimientos where agencia_comprada_id = ct.id) +
       (select count(*) from caja_operador where contacto_id = ct.id)
     ) desc, ct.id asc
     limit 1;
    for loser in select unnest(g.ids) except select surv loop
      update movimientos    set contacto_id        = surv where contacto_id        = loser;
      update movimientos    set contacto_pase_id    = surv where contacto_pase_id    = loser;
      update movimientos    set agencia_comprada_id = surv where agencia_comprada_id = loser;
      update caja_operador  set contacto_id        = surv where contacto_id        = loser;
      delete from contactos where id = loser;
    end loop;
  end loop;
end $mig$;

-- 2) UNICIDAD por (nombre-normalizado, tipo) → nunca más duplicados (case/space-insensitive)
create unique index if not exists uq_contactos_nombre_tipo on contactos (_norm_nom(nombre), tipo);

-- 3) admin_crear_contacto: IDEMPOTENTE + nombre normalizado a MAYÚSCULAS + aliado→0.
create or replace function admin_crear_contacto(p_nombre text, p_tipo text, p_precio numeric)
  returns text language plpgsql security definer set search_path to 'public','auth' as
$$
declare
  v_t   text := _tipo_con(p_tipo);
  v_nom text := upper(regexp_replace(btrim(coalesce(p_nombre,'')), '\s+', ' ', 'g'));  -- display: MAYÚS, trim, 1 espacio
  v_id text; v_ex text;
begin
  perform _req_admin();
  if v_nom = '' then raise exception 'NOMBRE_REQUERIDO'; end if;
  select id into v_ex from contactos where _norm_nom(nombre) = _norm_nom(v_nom) and tipo = v_t limit 1;
  if v_ex is not null then return v_ex; end if;                          -- ya existe → idempotente
  v_id := 'CON-'||lpad(nextval('seq_con')::text,7,'0');
  insert into contactos(id,nombre,tipo,precio_defecto)
    values(v_id, v_nom, v_t, case when v_t='aliado' then 0 else coalesce(p_precio,0) end)
    on conflict (_norm_nom(nombre), tipo) do nothing;
  if not found then                                                     -- carrera: alguien lo creó
    select id into v_id from contactos where _norm_nom(nombre) = _norm_nom(v_nom) and tipo = v_t limit 1;
  end if;
  return v_id;
end $$;
grant execute on function admin_crear_contacto(text,text,numeric) to authenticated;

-- 4) admin_editar_contacto: normaliza nombre al editar también (mantiene la unicidad).
create or replace function admin_editar_contacto(p_id text, p_nombre text, p_tipo text, p_precio numeric)
  returns void language plpgsql security definer set search_path to 'public','auth' as
$$
declare v_t text; v_nom text;
begin
  perform _req_admin();
  v_t   := case when p_tipo is null then (select tipo from contactos where id=p_id) else _tipo_con(p_tipo) end;
  v_nom := case when p_nombre is null then null else upper(regexp_replace(btrim(p_nombre), '\s+', ' ', 'g')) end;
  update contactos set
      nombre = coalesce(v_nom, nombre),
      tipo   = v_t,
      precio_defecto = case when v_t='aliado' then 0 when p_precio is not null then p_precio else precio_defecto end
    where id = p_id;
  if not found then raise exception 'NO_EXISTE: contacto %', p_id; end if;
end $$;
grant execute on function admin_editar_contacto(text,text,text,numeric) to authenticated;

-- 5) admin_crear_contacto_multi: crea VARIAS filas (una por tipo) en un solo llamado, idempotente.
--    p_items = [{"tipo":"Agencia","precio":25},{"tipo":"Aliado","precio":0}, ...]  (Libre NO permitido)
create or replace function admin_crear_contacto_multi(p_nombre text, p_items jsonb)
  returns jsonb language plpgsql security definer set search_path to 'public','auth' as
$$
declare v_nom text := upper(regexp_replace(btrim(coalesce(p_nombre,'')), '\s+', ' ', 'g'));
        it jsonb; v_t text; v_id text; v_out jsonb := '[]'::jsonb;
begin
  perform _req_admin();
  if v_nom = '' then raise exception 'NOMBRE_REQUERIDO'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'TIPOS_REQUERIDOS: marca al menos un tipo';
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    v_t := _tipo_con(it->>'tipo');
    if v_t = 'libre' then raise exception 'LIBRE_NO_PERMITIDO: el Libre es único y no se crea aquí'; end if;
    v_id := admin_crear_contacto(v_nom, it->>'tipo', coalesce(nullif(it->>'precio','')::numeric, 0));
    v_out := v_out || jsonb_build_object(
      'tipo', v_t, 'id', v_id, 'nombre', v_nom,
      'precio', case when v_t='aliado' then 0 else coalesce(nullif(it->>'precio','')::numeric,0) end);
  end loop;
  return v_out;
end $$;
grant execute on function admin_crear_contacto_multi(text,jsonb) to authenticated;
