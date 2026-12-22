-- ============================================================
-- Blindaje: sumar adicionales = SOLO los montos del JSON. (2026-07-09)
-- Regla del dueño: "una deuda debe considerar los extras, pero solo los MONTOS,
-- osea debe jalar del json los montos". Si alguien mete texto (ej. una nota),
-- el balance de agencias NO debe reventar: se ignora lo no-numérico.
-- Un solo punto de verdad: _adic_sum() → lo usan v_balance_agencias y get_lanchas_dia
-- (backend compartido OPS + PS).
-- ============================================================

-- Helper blindado: suma solo valores numéricos.
--  · número JSON  → se suma
--  · string numérica ("10", "10.5") → se suma (defensivo por si un cliente guarda string)
--  · cualquier otra cosa (texto, bool, objeto, array) → 0 (se ignora, nunca lanza)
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
  from jsonb_each(coalesce(p, '{}'::jsonb)) as e(k, value);
$$;

-- Vista de balance de agencias: deja de inlinear el cast crudo y usa el helper blindado.
-- (mismas columnas/orden que la versión previa → create or replace seguro)
create or replace view v_balance_agencias as
with cargos as (
  select m.contacto_id as ag_id, m.id as mov_id,
         coalesce(m.monto_total,0::numeric) + _adic_sum(m.adicionales) as cargo
  from movimientos m
    join contactos c_1 on c_1.id = m.contacto_id and c_1.tipo = 'agencia'
  where lower(coalesce(m.estado,'')) not like '%cancel%'
),
cobros_mov as (
  select ca.ag_id, sum(k.monto) as cobrado_mov
  from caja_operador k
    join cargos ca on ca.mov_id = k.movimiento_id
  where k.categoria = 'Cobro' and coalesce(k.movimiento_id,'') <> ''
  group by ca.ag_id
),
abonos as (
  select k.contacto_id as ag_id, sum(k.monto) as abonado
  from caja_operador k
    join contactos c_1 on c_1.id = k.contacto_id and c_1.tipo = 'agencia'
  where k.categoria = 'Cobro' and coalesce(k.movimiento_id,'') = ''
  group by k.contacto_id
),
ventas as (
  select m.agencia_comprada_id as ag_id, sum(m.monto_comprado) as comprado
  from movimientos m
    join contactos c_1 on c_1.id = m.agencia_comprada_id and c_1.tipo = 'agencia'
  where coalesce(m.monto_comprado,0) > 0 and lower(coalesce(m.estado,'')) not like '%cancel%'
  group by m.agencia_comprada_id
),
pagos as (
  select k.contacto_id as ag_id, sum(k.monto) as pagado
  from caja_operador k
    join contactos c_1 on c_1.id = k.contacto_id and c_1.tipo = 'agencia'
  where k.categoria = 'Pago Agencia'
  group by k.contacto_id
),
fact as (
  select ag_id, sum(cargo) as facturado from cargos group by ag_id
)
select c.id, c.nombre,
  coalesce(f.facturado,0::numeric) as facturado,
  coalesce(cm.cobrado_mov,0::numeric) + coalesce(ab.abonado,0::numeric) as cobrado,
  coalesce(v.comprado,0::numeric) as comprado,
  coalesce(p.pagado,0::numeric) as pagado,
  coalesce(f.facturado,0::numeric) - (coalesce(cm.cobrado_mov,0::numeric) + coalesce(ab.abonado,0::numeric)) as te_debe,
  coalesce(v.comprado,0::numeric) - coalesce(p.pagado,0::numeric) as le_debo,
  coalesce(f.facturado,0::numeric) - (coalesce(cm.cobrado_mov,0::numeric) + coalesce(ab.abonado,0::numeric))
    - (coalesce(v.comprado,0::numeric) - coalesce(p.pagado,0::numeric)) as neto
from contactos c
  left join fact f on f.ag_id = c.id
  left join cobros_mov cm on cm.ag_id = c.id
  left join abonos ab on ab.ag_id = c.id
  left join ventas v on v.ag_id = c.id
  left join pagos p on p.ag_id = c.id
where c.tipo = 'agencia'
  and (coalesce(f.facturado,0) <> 0
       or (coalesce(cm.cobrado_mov,0) + coalesce(ab.abonado,0)) <> 0
       or coalesce(v.comprado,0) <> 0
       or coalesce(p.pagado,0) <> 0);
