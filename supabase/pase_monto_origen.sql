-- ============================================================
-- Fix: el pase debe cargar el MONTO DEL ORIGEN (precio agencia × pax), no 0. (2026-07-09)
-- "Te deben = monto + adicionales" → el monto_total = precio_defecto(agencia) × pax.
-- Origen aliado → 0 (no se cobra). Libre/Comisionado → se respeta el monto dado (fijado al registrar).
-- Aplica a OPS y PS (backend compartido: pase_desde_reserva + registrar_pase_directo).
-- ============================================================

-- Helper: cargo del origen. Si viene monto explícito (>0) se respeta (libre/comisionado/precio especial).
-- Si no, y el origen es AGENCIA con precio_defecto>0 → precio_defecto × pax. Si no, 0 (aliado, etc.).
create or replace function _cargo_origen(p_contacto text, p_pax int, p_monto numeric)
  returns numeric language sql stable set search_path=public as
$$
  select case
    when coalesce(p_monto,0) > 0 then p_monto
    else coalesce((select precio_defecto from contactos where id=p_contacto and lower(tipo)='agencia'),0) * coalesce(p_pax,0)
  end;
$$;

-- pase_desde_reserva: calcula el cargo del origen
create or replace function pase_desde_reserva(p_reserva text, p_contacto_orig text, p_nombre_orig text, p_aliado text, p_pax integer, p_precio numeric, p_monto numeric, p_creador text, p_id text default null, p_local_id text default null)
  returns text language plpgsql security definer set search_path=public as
$$
declare v_id text; v_existing text; v_monto numeric; v_precio numeric;
begin
  perform _req_staff();
  if p_local_id is not null then
    select id into v_existing from movimientos where local_id = p_local_id;
    if found then return v_existing; end if;
  end if;
  v_monto  := _cargo_origen(p_contacto_orig, p_pax, p_monto);          -- ← cargo del origen (agencia = precio×pax)
  v_precio := case when coalesce(p_pax,0)>0 then round(v_monto/p_pax,2) else coalesce(p_precio,0) end;
  update reservas set estado='Pasado' where id=p_reserva;
  v_id := coalesce(p_id, gen_id('MOV-','seq_mov'));
  insert into movimientos(id,operacion_id,tipo,contacto_id,nombre_contacto,cant_pax,precio_unit,monto_total,operador,registrado_at,estado,contacto_pase_id,local_id)
    values(v_id,'PASE_DIRECTO','Aliado(PaseOut)',nullif(p_contacto_orig,''),p_nombre_orig,p_pax,
           v_precio,v_monto,p_creador,now(),'Pasado',p_aliado,p_local_id)
    on conflict (local_id) where local_id is not null do nothing;
  if not found and p_local_id is not null then
    select id into v_id from movimientos where local_id = p_local_id;
  end if;
  return v_id;
end $$;
grant execute on function pase_desde_reserva(text,text,text,text,integer,numeric,numeric,text,text,text) to anon, authenticated;

-- registrar_pase_directo (pase suelto del panel/muelle): también carga el origen si es agencia
create or replace function registrar_pase_directo(
    p_contacto text, p_nombre text, p_aliado text, p_pax int,
    p_operador text default null, p_fecha date default null, p_local_id text default null)
  returns text language plpgsql security definer set search_path=public as
$$
declare v_id text; v_existing text; v_hoy date; v_ts timestamptz; v_monto numeric; v_precio numeric;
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
  v_monto  := _cargo_origen(nullif(p_contacto,''), p_pax, 0);          -- origen agencia → precio×pax; aliado/otros → 0
  v_precio := case when coalesce(p_pax,0)>0 then round(v_monto/p_pax,2) else 0 end;
  v_id := gen_id('MOV-','seq_mov');
  insert into movimientos(id,operacion_id,tipo,contacto_id,nombre_contacto,cant_pax,precio_unit,monto_total,operador,registrado_at,estado,contacto_pase_id,local_id)
    values(v_id,'PASE_DIRECTO','Aliado(PaseOut)',nullif(p_contacto,''),nullif(p_nombre,''),p_pax,v_precio,v_monto,coalesce(p_operador,'Panel'),v_ts,'Pasado',p_aliado,p_local_id)
    on conflict (local_id) where local_id is not null do nothing;
  if not found and p_local_id is not null then
    select id into v_id from movimientos where local_id = p_local_id;
  end if;
  return v_id;
end $$;
grant execute on function registrar_pase_directo(text,text,text,int,text,date,text) to authenticated;
