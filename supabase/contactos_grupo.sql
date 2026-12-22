-- ============================================================
-- Contactos: edición por GRUPO (1 card por nombre, N tipos) + limpieza. (2026-07-09)
-- El card de contacto agrupa por nombre; al editar se marcan/desmarcan tipos como al crear.
-- Reglas: Libre/VARIOS (CON-00) es ÚNICO e intocable en tipo (solo su precio se edita).
-- Quitar un tipo con movimientos → BLOQUEADO (preserva historial). Sin refs → se borra.
-- ============================================================

-- Limpieza: "CARMEN PACHECO" era un libre intruso (el único libre válido es VARIOS/CON-00).
-- Sin referencias (verificado) → borrado directo.
delete from contactos c
 where c.tipo='libre' and c.id<>'CON-00'
   and not exists (select 1 from movimientos m where m.contacto_id=c.id or m.contacto_pase_id=c.id or m.agencia_comprada_id=c.id)
   and not exists (select 1 from caja_operador k where k.contacto_id=c.id);

-- Guardar un GRUPO de contacto (todas las filas que comparten nombre) de una sola vez.
-- p_items = set final deseado: [{"tipo":"Agencia","precio":25},{"tipo":"Aliado","precio":0}]
--   · crea los tipos nuevos, actualiza precio de los existentes, y QUITA los desmarcados
--     (si el tipo desmarcado tiene movimientos → excepción, no se pierde historial).
--   · Libre/VARIOS jamás se toca por aquí (su tipo no se agrega ni se quita).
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

  -- upsert de cada tipo deseado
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

  -- quitar tipos existentes NO marcados (nunca libre / CON-00)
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
end $$;
grant execute on function admin_guardar_contacto_grupo(text,text,jsonb) to authenticated;
