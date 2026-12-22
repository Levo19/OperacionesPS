-- ============================================================
-- Panel PS · Lanchas: fecha retroactiva en movimientos + pase suelto directo
-- 1) registrar_movimiento acepta p_registrado_at (SOLO admin lo puede usar; muelle intacto)
-- 2) registrar_pase_directo: pase suelto sin reserva (operacion_id=PASE_DIRECTO)
--    OJO: los pases se cuentan en PAX, no en dinero → precio/monto SIEMPRE 0.
-- ============================================================

-- 1) drop+create atómico (firma nueva con default → sin ambigüedad PostgREST)
drop function if exists registrar_movimiento(text,text,text,text,int,numeric,numeric,text,text,text);
create or replace function registrar_movimiento(
    p_op text, p_tipo text, p_contacto text, p_nombre text, p_pax int,
    p_precio numeric, p_monto numeric, p_operador text, p_id text default null, p_local_id text default null,
    p_registrado_at timestamptz default null)
  returns text language plpgsql security definer set search_path=public as
$$
declare v_estado text; v_oc int; v_cap int; v_id text; v_existing text; v_admin boolean; v_ts timestamptz;
begin
  perform _req_staff();
  v_admin := es_admin();
  v_ts := case when v_admin and p_registrado_at is not null then p_registrado_at else now() end;  -- retroactivo SOLO admin
  if p_local_id is not null then
    select id into v_existing from movimientos where local_id = p_local_id;
    if found then return v_existing; end if;
  end if;
  perform 1 from operaciones where id=p_op for update;
  select estado into v_estado from operaciones where id=p_op;
  if v_estado is distinct from 'Abierta' then
    if not v_admin then raise exception 'CERRADA: la lancha ya zarpó o está cerrada'; end if;
  else
    select ocupados,capacidad into v_oc,v_cap from _aforo(p_op);
    if v_cap is not null and v_oc + p_pax > v_cap then
      raise exception 'AFORO: solo quedan % cupos', v_cap - v_oc;
    end if;
  end if;
  v_id := coalesce(p_id, gen_id('MOV-','seq_mov'));
  insert into movimientos(id,operacion_id,tipo,contacto_id,nombre_contacto,cant_pax,precio_unit,monto_total,operador,registrado_at,estado,local_id)
    values(v_id,p_op,p_tipo,p_contacto,p_nombre,p_pax,p_precio,p_monto,p_operador,v_ts,'Embarcado',p_local_id)
    on conflict (local_id) where local_id is not null do nothing;
  if not found and p_local_id is not null then
    select id into v_id from movimientos where local_id = p_local_id;
  end if;
  return v_id;
end $$;
grant execute on function registrar_movimiento(text,text,text,text,int,numeric,numeric,text,text,text,timestamptz) to anon, authenticated;

-- 2) pase suelto directo (sin reserva). Origen informativo (contacto o texto libre); aliado destino = le debemos.
--    Los pases van en PAX (monto 0 fijo). Fecha: get_lanchas_dia agrupa por (registrado_at AT Lima)::date
--    → guardamos mediodía Lima de p_fecha (TZ-safe). Retroactivo solo admin.
create or replace function registrar_pase_directo(
    p_contacto text, p_nombre text, p_aliado text, p_pax int,
    p_operador text default null, p_fecha date default null, p_local_id text default null)
  returns text language plpgsql security definer set search_path=public as
$$
declare v_id text; v_existing text; v_hoy date; v_ts timestamptz;
begin
  perform _req_staff();
  if coalesce(p_aliado,'') = '' then raise exception 'ALIADO_REQUERIDO: elige el aliado que lleva el pase'; end if;
  if coalesce(p_pax,0) < 1 then raise exception 'PAX_INVALIDO: minimo 1 pasajero'; end if;
  v_hoy := (now() at time zone 'America/Lima')::date;
  if p_fecha is not null and p_fecha <> v_hoy and not es_admin() then
    raise exception 'RETROACTIVO_SOLO_ADMIN: solo el administrador registra pases de otra fecha';
  end if;
  v_ts := case when p_fecha is null or p_fecha = v_hoy then now()
               else (p_fecha::timestamp + interval '12 hours') at time zone 'America/Lima' end;
  if p_local_id is not null then
    select id into v_existing from movimientos where local_id = p_local_id;
    if found then return v_existing; end if;
  end if;
  v_id := gen_id('MOV-','seq_mov');
  insert into movimientos(id,operacion_id,tipo,contacto_id,nombre_contacto,cant_pax,precio_unit,monto_total,operador,registrado_at,estado,contacto_pase_id,local_id)
    values(v_id,'PASE_DIRECTO','Aliado(PaseOut)',nullif(p_contacto,''),nullif(p_nombre,''),p_pax,0,0,coalesce(p_operador,'Panel'),v_ts,'Pasado',p_aliado,p_local_id)
    on conflict (local_id) where local_id is not null do nothing;
  if not found and p_local_id is not null then
    select id into v_id from movimientos where local_id = p_local_id;
  end if;
  return v_id;
end $$;
grant execute on function registrar_pase_directo(text,text,text,int,text,date,text) to authenticated;
