-- Búsqueda inteligente de clientes frecuentes (por documento O nombre) + guardar-por-búsqueda. 100% Supabase.
create or replace function buscar_clientes_like(p_q text)
  returns jsonb language plpgsql stable security definer set search_path=public, auth as
$$ declare v jsonb; q text; qn text; begin
  perform _req_staff();
  q := trim(coalesce(p_q,''));
  if char_length(q) < 3 then return '[]'::jsonb; end if;
  qn := regexp_replace(q, '\D', '', 'g');   -- solo dígitos del query
  select coalesce(jsonb_agg(jsonb_build_object(
      'doc_tipo', doc_tipo, 'doc_numero', doc_numero, 'nombre', nombre,
      'direccion', direccion, 'email', email, 'telefono', telefono, 'es_extranjero', es_extranjero)), '[]'::jsonb)
    into v from (
      select doc_tipo, doc_numero, nombre, direccion, email, telefono, es_extranjero, coalesce(veces,0) veces
      from clientes
      where (char_length(qn) >= 3 and doc_numero like qn || '%')
         or (nombre ilike '%' || q || '%')
      order by (case when char_length(qn) >= 3 and doc_numero like qn || '%' then 0 else 1 end), coalesce(veces,0) desc, nombre
      limit 8
    ) s;
  return v;
end $$;
grant execute on function buscar_clientes_like(text) to authenticated;

-- Guardar/actualizar cliente frecuente AL BUSCAR (no al emitir). Upsert por (doc_tipo, doc_numero).
create or replace function guardar_cliente(p jsonb)
  returns jsonb language plpgsql security definer set search_path=public, auth as
$$ declare v_dt text; v_dn text; begin
  perform _req_staff();
  v_dt := nullif(p->>'doc_tipo',''); v_dn := nullif(p->>'doc_numero','');
  if v_dt is null or v_dn is null then raise exception 'DOC_REQUERIDO: doc_tipo y doc_numero'; end if;
  insert into clientes(doc_tipo, doc_numero, nombre, direccion, email, telefono, es_extranjero, veces)
    values(v_dt, v_dn, coalesce(nullif(p->>'nombre',''),'Cliente'), nullif(p->>'direccion',''),
           nullif(p->>'email',''), nullif(p->>'telefono',''), coalesce((p->>'es_extranjero')::boolean,false), 1)
  on conflict (doc_tipo, doc_numero) do update set
      nombre    = coalesce(nullif(excluded.nombre,''), clientes.nombre),
      direccion = coalesce(excluded.direccion, clientes.direccion),
      email     = coalesce(excluded.email, clientes.email),
      telefono  = coalesce(excluded.telefono, clientes.telefono),
      actualizado_at = now();
  return jsonb_build_object('ok', true, 'doc_tipo', v_dt, 'doc_numero', v_dn);
end $$;
grant execute on function guardar_cliente(jsonb) to authenticated;
