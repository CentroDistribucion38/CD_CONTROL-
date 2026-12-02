-- =====================================================================
-- CONTROL · RECIBO — soporte fotográfico del vehículo (para quien ya corrió recibo.sql).
-- Se puede correr varias veces.
-- =====================================================================
begin;
-- ---------------------------------------------------------------------
-- SOPORTE FOTOGRÁFICO DEL VEHÍCULO: fotos selladas (placa, hora) tomadas por el verificador.
-- Bucket privado «recibo»: ve quien ve Recibo, sube quien verifica, borra quien verifica o la torre.
-- ---------------------------------------------------------------------
create table if not exists public.recibo_fotos (
  id         uuid primary key default gen_random_uuid(),
  viaje_id   uuid not null references public.recibo_viajes (id) on delete cascade,
  ruta       text not null unique,
  etiqueta   text not null default 'Vehículo',
  bytes      integer,
  tomada_en  timestamptz,
  subido_por uuid default auth.uid(),
  creado_en  timestamptz not null default now()
);
create index if not exists recibo_fotos_viaje on public.recibo_fotos (viaje_id, creado_en);
alter table public.recibo_fotos enable row level security;
grant select, insert, update, delete on public.recibo_fotos to authenticated;
drop policy if exists recibo_fotos_ver on public.recibo_fotos;
create policy recibo_fotos_ver on public.recibo_fotos for select using (public.recibo_puede_ver());
drop policy if exists recibo_fotos_ins on public.recibo_fotos;
create policy recibo_fotos_ins on public.recibo_fotos for insert with check (public.mi_nivel_pantalla('/recibo') = 'editar');
drop policy if exists recibo_fotos_del on public.recibo_fotos;
create policy recibo_fotos_del on public.recibo_fotos for delete
  using (public.mi_nivel_pantalla('/recibo') = 'editar' or public.mi_nivel_pantalla('/recibo/llegadas') = 'editar');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recibo', 'recibo', false, 15728640, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 15728640,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists recibo_fotos_obj_ver on storage.objects;
create policy recibo_fotos_obj_ver on storage.objects
  for select to authenticated using (bucket_id = 'recibo' and public.recibo_puede_ver());
drop policy if exists recibo_fotos_obj_subir on storage.objects;
create policy recibo_fotos_obj_subir on storage.objects
  for insert to authenticated with check (bucket_id = 'recibo' and public.mi_nivel_pantalla('/recibo') = 'editar');
drop policy if exists recibo_fotos_obj_borrar on storage.objects;
create policy recibo_fotos_obj_borrar on storage.objects
  for delete to authenticated using (bucket_id = 'recibo'
    and (public.mi_nivel_pantalla('/recibo') = 'editar' or public.mi_nivel_pantalla('/recibo/llegadas') = 'editar'));

commit;
notify pgrst, 'reload schema';
