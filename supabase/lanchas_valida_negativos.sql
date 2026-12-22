-- Auditoría senior 2026-07-08: rechazar valores negativos en las RPCs de dinero de movimientos.
-- (pax/monto/precio negativos corrompían aforo, KPIs y balances; 0 sigue permitido — PaseIn usa 0.)
create or replace function _mov_valida_no_negativo(p_pax int, p_precio numeric, p_monto numeric)
  returns void language plpgsql immutable as
$$ begin
  if coalesce(p_pax,0)    < 0 then raise exception 'PAX_NEGATIVO: pax no puede ser negativo'; end if;
  if coalesce(p_precio,0) < 0 then raise exception 'PRECIO_NEGATIVO: precio no puede ser negativo'; end if;
  if coalesce(p_monto,0)  < 0 then raise exception 'MONTO_NEGATIVO: monto no puede ser negativo'; end if;
end $$;
