-- ============================================================
-- Normalización de nombres en TODO el sistema. (2026-07-09)
-- Regla del dueño: el nombre normalizado (trim + colapsar espacios internos + MAYÚS)
-- debe respetarse en TODOS lados (contactos, movimientos, reportes) para no tener
-- dos reportes por el mismo nombre (uno mayús, otro minús).
-- Estrategia: (a) helper display, (b) migrar data existente, (c) triggers BEFORE que
-- garantizan la forma canónica en cada escritura futura (cubre las 5 RPCs y cualquier ruta).
-- Dinero intacto: los balances agrupan por contacto_id, no por texto → normalizar solo
-- uniforma etiquetas, no mueve montos.
-- ============================================================

-- Helper display: forma canónica visible (MAYÚS, sin espacios extremos, 1 espacio interno).
-- Respeta las palabras del medio (SIX PASANGER queda SIX PASANGER). Complementa a _norm_nom (clave lower).
create or replace function _norm_disp(t text)
  returns text language sql immutable as
$$ select upper(regexp_replace(btrim(coalesce(t,'')), '\s+', ' ', 'g')) $$;

-- (a) MIGRAR data existente ---------------------------------------------------
update contactos   set nombre = _norm_disp(nombre)
  where nombre is not null and nombre <> _norm_disp(nombre);
update movimientos set nombre_contacto = _norm_disp(nombre_contacto)
  where nombre_contacto is not null and nombre_contacto <> _norm_disp(nombre_contacto);

-- (b) TRIGGERS: canónico en cada escritura ------------------------------------
create or replace function _tg_norm_contacto() returns trigger language plpgsql as
$$ begin if new.nombre is not null then new.nombre := _norm_disp(new.nombre); end if; return new; end $$;

drop trigger if exists tg_norm_contactos on contactos;
create trigger tg_norm_contactos before insert or update of nombre on contactos
  for each row execute function _tg_norm_contacto();

create or replace function _tg_norm_movimiento() returns trigger language plpgsql as
$$ begin if new.nombre_contacto is not null then new.nombre_contacto := _norm_disp(new.nombre_contacto); end if; return new; end $$;

drop trigger if exists tg_norm_movimientos on movimientos;
create trigger tg_norm_movimientos before insert or update of nombre_contacto on movimientos
  for each row execute function _tg_norm_movimiento();
