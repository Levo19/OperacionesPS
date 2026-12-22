-- ============================================================
-- Fix cadena de pase→compra (2026-07-09) — CONSERVA el rastro del aliado
-- 1) convertir_pase_compra: NO borra contacto_pase_id (a quién intenté pasar). Agrega agencia_comprada_id+monto+nota.
-- 2) get_balance_aliados: se parchea en el script (2 cambios) — es el consumidor real.
-- 3) v_balance_aliados (vista, por consistencia): PaseOut resuelto por compra no cuenta pax.
-- ============================================================

-- (nota: NO se guarda texto en `adicionales` — esa columna es de montos numéricos y v_balance_agencias
--  los suma con ::numeric; un texto reventaría el balance. Una nota necesitaría columna propia.)
create or replace function convertir_pase_compra(p_mov text, p_agencia text, p_monto numeric)
  returns void language plpgsql security definer set search_path=public as
$$
begin
  perform _req_staff();
  if coalesce(p_agencia,'') = '' then raise exception 'AGENCIA_REQUERIDA: solo se compra espacio a una agencia'; end if;
  if not exists (select 1 from contactos where id=p_agencia and lower(tipo)='agencia') then
    raise exception 'NO_ES_AGENCIA: el espacio solo se compra a una agencia';
  end if;
  if coalesce(p_monto,0) <= 0 then raise exception 'MONTO: requerido > 0'; end if;
  update movimientos set
      agencia_comprada_id = p_agencia,
      monto_comprado      = p_monto
      -- contacto_pase_id se CONSERVA (rastro del aliado a quien intenté pasar)
    where id = p_mov;
  if not found then raise exception 'NO_EXISTE: movimiento %', p_mov; end if;
end $$;
grant execute on function convertir_pase_compra(text,text,numeric) to anon, authenticated;

-- Vista (consistencia): pax_out excluye PaseOut resuelto por compra
create or replace view v_balance_aliados as
with pin as (
  select m.contacto_id as ali_id, sum(m.cant_pax) as pax_in
  from movimientos m join contactos c on c.id=m.contacto_id and c.tipo='aliado'
  where m.tipo = any(array['Aliado(PaseIn)','Aliado']) and lower(coalesce(m.estado,'')) not like '%cancel%'
  group by m.contacto_id
), pout as (
  select m.contacto_pase_id as ali_id, sum(m.cant_pax) as pax_out
  from movimientos m join contactos c on c.id=m.contacto_pase_id and c.tipo='aliado'
  where m.tipo='Aliado(PaseOut)' and lower(coalesce(m.estado,'')) not like '%cancel%'
    and coalesce(m.agencia_comprada_id,'') = ''
  group by m.contacto_pase_id
)
select c.id, c.nombre,
  coalesce(i.pax_in,0)::bigint  as pax_in,
  coalesce(o.pax_out,0)::bigint as pax_out,
  (coalesce(i.pax_in,0) - coalesce(o.pax_out,0))::bigint as neto
from contactos c
left join pin i on i.ali_id=c.id
left join pout o on o.ali_id=c.id
where c.tipo='aliado' and coalesce(i.pax_in,o.pax_out) is not null;
