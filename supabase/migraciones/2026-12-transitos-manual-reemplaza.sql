-- =====================================================================
-- Tránsitos · lo agregado a mano en el Cruce ZEXI vale solo hasta la siguiente carga.
-- ZLTIC y ZEXI REEMPLAZAN todo: cada carga nueva es una existencia nueva, así que al cargar cualquiera de las
-- dos se quita TODO lo agregado a mano (de los dos lados). Sin esto, lo que se agregó a mano ayer (p. ej. una factura que aún no
-- salía en la ZLTIC) se sumaba otra vez cuando hoy ya viene en el archivo, y quedaban materiales fantasma.
-- No se borra nada para siempre: se pasa a tr_manual_hist con la carga que lo reemplazó.
-- Se puede correr varias veces.
-- =====================================================================
begin;

create table if not exists public.tr_manual_hist (
  id uuid primary key,
  material text not null,
  descripcion text,
  cantidad numeric not null,
  lado text not null,
  observacion text,
  creado_por uuid,
  creado_por_nombre text,
  creado_en timestamptz,
  reemplazado_en timestamptz not null default now(),
  carga_id uuid
);
alter table public.tr_manual_hist enable row level security;
grant select on public.tr_manual_hist to authenticated;
drop policy if exists tr_manual_hist_ver on public.tr_manual_hist;
create policy tr_manual_hist_ver on public.tr_manual_hist for select to authenticated using ((select public.tr_ve()));

create or replace function public.tr_manual_al_cargar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.tipo in ('zltic', 'zexi') then
    with fuera as (delete from public.tr_manual where true returning *)
    insert into public.tr_manual_hist (id, material, descripcion, cantidad, lado, observacion, creado_por, creado_por_nombre, creado_en, carga_id)
    select id, material, descripcion, cantidad, lado, observacion, creado_por, creado_por_nombre, creado_en, new.id from fuera
    on conflict (id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists tr_manual_al_cargar on public.tr_cargas;
create trigger tr_manual_al_cargar after insert on public.tr_cargas for each row execute function public.tr_manual_al_cargar();

-- Lo de hoy: todo lo hecho a mano antes de la última carga (ZLTIC o ZEXI) ya quedó reemplazado.
with ult as (select id as carga_id, creado_en as en from public.tr_cargas
              where tipo in ('zltic', 'zexi') order by creado_en desc limit 1),
fuera as (
  delete from public.tr_manual m using ult
   where m.creado_en < ult.en
  returning m.*, ult.carga_id)
insert into public.tr_manual_hist (id, material, descripcion, cantidad, lado, observacion, creado_por, creado_por_nombre, creado_en, carga_id)
select id, material, descripcion, cantidad, lado, observacion, creado_por, creado_por_nombre, creado_en, carga_id from fuera
on conflict (id) do nothing;

commit;
notify pgrst, 'reload schema';
