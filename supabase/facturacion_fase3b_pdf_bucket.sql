-- ============================================================
-- OperacionesPS · Facturación — FASE 3B: bucket para PDF de comprobantes (compartir por WhatsApp)
-- ------------------------------------------------------------
-- Bucket PRIVADO. 1 archivo por comprobante (<id>.pdf, upsert → no duplica al re-compartir).
-- Solo se sube al compartir (no en cada emisión). Se comparte por SIGNED URL (TTL largo).
-- Auto-purga de PDFs > 12 meses (el CPE oficial vive en NubeFact). 100% Supabase.
-- ============================================================

insert into storage.buckets (id, name, public)
  values ('comprobante-pdfs','comprobante-pdfs', false)
  on conflict (id) do nothing;

-- RLS: staff sube/actualiza/lee (para generar signed URLs). El cliente abre por signed URL (sin auth).
drop policy if exists cpe_pdf_write  on storage.objects;
create policy cpe_pdf_write  on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobante-pdfs' and es_staff());
drop policy if exists cpe_pdf_update on storage.objects;
create policy cpe_pdf_update on storage.objects for update to authenticated
  using (bucket_id = 'comprobante-pdfs' and es_staff());
drop policy if exists cpe_pdf_read  on storage.objects;
create policy cpe_pdf_read  on storage.objects for select to authenticated
  using (bucket_id = 'comprobante-pdfs' and es_staff());

-- Auto-purga: borra PDFs con más de 12 meses (mantiene el espacio acotado).
create or replace function purgar_pdfs_comprobantes()
  returns int language plpgsql security definer set search_path=public, storage as
$$ declare n int; begin
  delete from storage.objects
    where bucket_id = 'comprobante-pdfs' and created_at < now() - interval '12 months';
  get diagnostics n = row_count; return n;
end $$;

-- Programar mensual (idempotente): requiere pg_cron. Si ya existe, lo reprograma.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('purgar-pdfs-comprobantes') where exists (select 1 from cron.job where jobname='purgar-pdfs-comprobantes');
    perform cron.schedule('purgar-pdfs-comprobantes', '0 4 1 * *', 'select purgar_pdfs_comprobantes()');
  end if;
end $$;
