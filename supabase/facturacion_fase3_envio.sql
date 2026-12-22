-- ============================================================
-- OperacionesPS · Facturación — FASE 3: contacto de cliente (para envío WhatsApp/correo)
-- ------------------------------------------------------------
-- clientes YA tiene email + telefono (facturacion_base.sql). Esto solo agrega el RPC
-- para GUARDAR/actualizar el contacto desde el layout de envío del PDF, y crear el
-- cliente si aún no existe. 100% Supabase, security-definer, admin-only. Idempotente.
-- ============================================================

create or replace function actualizar_contacto_cliente(p jsonb)
  returns jsonb language plpgsql security definer set search_path=public, auth as
$$ declare v_dt text; v_dn text; v_em text; v_tel text; begin
  perform _req_admin();
  v_dt := nullif(p->>'doc_tipo',''); v_dn := nullif(p->>'doc_numero','');
  if v_dt is null or v_dn is null then raise exception 'DOC_REQUERIDO: doc_tipo y doc_numero'; end if;
  v_em  := nullif(p->>'email','');
  v_tel := nullif(p->>'telefono','');
  update clientes set
      email          = coalesce(v_em,  email),
      telefono       = coalesce(v_tel, telefono),
      actualizado_at = now()
    where doc_tipo = v_dt and doc_numero = v_dn;
  if not found then
    insert into clientes(doc_tipo, doc_numero, nombre, email, telefono)
      values(v_dt, v_dn, coalesce(nullif(p->>'nombre',''), 'Cliente'), v_em, v_tel)
      on conflict (doc_tipo, doc_numero) do update
        set email = coalesce(excluded.email, clientes.email),
            telefono = coalesce(excluded.telefono, clientes.telefono),
            actualizado_at = now();
  end if;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function actualizar_contacto_cliente(jsonb) to authenticated;

-- ── Fase 3 fix (200x): listar_comprobantes proyecta el DESGLOSE tributario real + items ──
-- Antes solo mandaba `total` → el PDF impreso re-derivaba IGV 18% e INVENTABA impuesto en
-- comprobantes exonerados/inafectos/exportación. Ahora manda los montos reales para que la
-- representación impresa coincida con el CPE. Aditivo (más campos; el front viejo los ignora).
create or replace function listar_comprobantes(p_desde date default null, p_hasta date default null)
  returns jsonb language plpgsql stable security definer set search_path=public, auth as
$$ declare v jsonb; begin
  perform _req_staff();
  select coalesce(jsonb_agg(to_jsonb(x) order by x.creado_at desc), '[]'::jsonb) into v
  from (select id, tipo, serie, numero, cliente_nombre, cliente_doc, cliente_doc_tipo, moneda,
          exonerado, total_gravada, total_exonerada, total_inafecta, total_exportacion, total_igv, total,
          items, estado, enlace_pdf, qr, hash,
          to_char(creado_at at time zone 'America/Lima','YYYY-MM-DD HH24:MI') creado, creado_por, creado_at
        from comprobantes
        where (p_desde is null or (creado_at at time zone 'America/Lima')::date >= p_desde)
          and (p_hasta is null or (creado_at at time zone 'America/Lima')::date <= p_hasta)) x;
  return v;
end $$;
grant execute on function listar_comprobantes(date,date) to authenticated;
