-- El PANEL (admin) puede registrar movimientos en operaciones CERRADAS/PASADAS (retroactivo, sin aforo en vivo).
-- El MUELLE (operador) sigue restringido a operaciones 'Abierta' con aforo (regla en vivo). No toca la idempotencia.
create or replace function registrar_movimiento(
    p_op text, p_tipo text, p_contacto text, p_nombre text, p_pax int,
    p_precio numeric, p_monto numeric, p_operador text, p_id text default null, p_local_id text default null)
  returns text language plpgsql security definer set search_path=public as
$$
declare v_estado text; v_oc int; v_cap int; v_id text; v_existing text; v_admin boolean;
begin
  perform _req_staff();
  v_admin := es_admin();
  if p_local_id is not null then
    select id into v_existing from movimientos where local_id = p_local_id;
    if found then return v_existing; end if;
  end if;
  perform 1 from operaciones where id=p_op for update;
  select estado into v_estado from operaciones where id=p_op;
  if v_estado is distinct from 'Abierta' then
    -- cerrada/pasada: operador NO; admin (panel) SÍ, registro retroactivo sin aforo en vivo
    if not v_admin then raise exception 'CERRADA: la lancha ya zarpó o está cerrada'; end if;
  else
    -- abierta: el aforo aplica a todos (regla en vivo)
    select ocupados,capacidad into v_oc,v_cap from _aforo(p_op);
    if v_cap is not null and v_oc + p_pax > v_cap then
      raise exception 'AFORO: solo quedan % cupos', v_cap - v_oc;
    end if;
  end if;
  v_id := coalesce(p_id, gen_id('MOV-','seq_mov'));
  insert into movimientos(id,operacion_id,tipo,contacto_id,nombre_contacto,cant_pax,precio_unit,monto_total,operador,registrado_at,estado,local_id)
    values(v_id,p_op,p_tipo,p_contacto,p_nombre,p_pax,p_precio,p_monto,p_operador,now(),'Embarcado',p_local_id)
    on conflict (local_id) where local_id is not null do nothing;
  if not found and p_local_id is not null then
    select id into v_id from movimientos where local_id = p_local_id;
  end if;
  return v_id;
end $$;
grant execute on function registrar_movimiento(text,text,text,text,int,numeric,numeric,text,text,text) to anon, authenticated;
