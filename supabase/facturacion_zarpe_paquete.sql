-- Paquete por defecto del flujo "jalar zarpe" = 2 servicios (paseo bote + guiado). 100% Supabase.
alter table servicios add column if not exists paquete_zarpe boolean default false;
alter table servicios add column if not exists orden int default 100;
do $$ declare v text; begin
  select id into v from servicios where lower(nombre) like 'paseo en bote%islas ballestas%';
  if v is null then insert into servicios(nombre,descripcion,precio_defecto,unidad,activo,paquete_zarpe,orden)
      values('Paseo en bote — Islas Ballestas','Paseo en bote a las Islas Ballestas / Reserva Nacional de Paracas',100,'ZZ',true,true,1);
  else update servicios set paquete_zarpe=true, activo=true, orden=1 where id=v; end if;
  select id into v from servicios where lower(nombre) like 'guiado%islas ballestas%';
  if v is null then insert into servicios(nombre,descripcion,precio_defecto,unidad,activo,paquete_zarpe,orden)
      values('Guiado — recorrido Islas Ballestas','Guiado turístico del recorrido a las Islas Ballestas',20,'ZZ',true,true,2);
  else update servicios set paquete_zarpe=true, activo=true, orden=2 where id=v; end if;
end $$;
-- RPC: paquete por defecto (servicios marcados, ordenados)
create or replace function listar_paquete_zarpe()
  returns jsonb language plpgsql stable security definer set search_path=public,auth as
$$ declare v jsonb; begin
  perform _req_staff();
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'nombre',nombre,'precio',precio_defecto,'unidad',unidad) order by orden,nombre),'[]'::jsonb)
    into v from servicios where paquete_zarpe and activo;
  return v;
end $$;
grant execute on function listar_paquete_zarpe() to authenticated;
