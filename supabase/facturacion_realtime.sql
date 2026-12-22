-- Realtime en comprobantes para el historial en vivo (panel + muelle). Solo el ADMIN lo lee directo
-- (los operadores siguen por RPC). Los RPCs security-definer no se ven afectados por esta política.
create or replace function es_admin() returns boolean language sql stable security definer set search_path=public, auth as
$$ select exists(select 1 from app_usuarios where auth_uid = auth.uid() and rol='Administrador' and coalesce(activo,true)) $$;
grant execute on function es_admin() to authenticated;

drop policy if exists cmp_admin_read on comprobantes;
create policy cmp_admin_read on comprobantes for select to authenticated using (es_admin());

alter table comprobantes replica identity full;   -- Realtime manda el row completo (incl. cambios de estado)
