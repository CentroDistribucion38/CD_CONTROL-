-- =====================================================================
-- TRÁNSITOS · CRUCE ZEXI · LA MB51 DEL DÍA
-- Los movimientos de hoy del almacén de tránsito (AG40) que se suben dentro del Cruce ZEXI, con el RANGO DE HORAS
-- en que se bajaron la ZLTIC y la ZEXI. Con eso cada diferencia dice qué documento la explica.
-- Cada subida reemplaza la del mismo día. No toca la MB51 de «Cargar» (las entradas 101 al AG40).
-- Se puede correr más de una vez.
-- =====================================================================
begin;

create table if not exists public.tr_mb51_dia (
  id         bigint generated always as identity primary key,
  fecha      date    not null,
  documento  text    not null,
  posicion   text,
  material   text    not null,
  texto      text,
  cantidad   numeric not null,          -- con su signo: + entra al almacén · − sale de él
  um         text,
  almacen    text,
  centro     text,
  clase      text,
  referencia text,
  usuario    text,
  hora       text                       -- hora de entrada, «09:33:02»
);
create index if not exists tr_mb51_dia_fecha on public.tr_mb51_dia (fecha, material);

/* Un renglón por día: el rango de horas y quién subió la MB51. */
create table if not exists public.tr_mb51_dia_rango (
  fecha             date primary key,
  desde             text not null,      -- «09:05»
  hasta             text not null,      -- «09:36»
  archivo           text,
  filas             integer not null default 0,
  subido_por        uuid default auth.uid() references public.perfiles(id) on delete set null,
  subido_por_nombre text,
  subido_en         timestamptz not null default now()
);

create or replace function public.tr_mb51_dia_quien() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.subido_por := auth.uid();
  new.subido_en := now();
  select coalesce(nullif(btrim(nombre), ''), usuario) into new.subido_por_nombre from public.perfiles where id = auth.uid();
  return new;
end $$;
drop trigger if exists tr_mb51_dia_quien on public.tr_mb51_dia_rango;
create trigger tr_mb51_dia_quien before insert or update on public.tr_mb51_dia_rango for each row execute function public.tr_mb51_dia_quien();

alter table public.tr_mb51_dia enable row level security;
alter table public.tr_mb51_dia_rango enable row level security;
grant select, insert, delete on public.tr_mb51_dia to authenticated;
grant select, insert, update, delete on public.tr_mb51_dia_rango to authenticated;

drop policy if exists tr_mb51_dia_ver on public.tr_mb51_dia;
create policy tr_mb51_dia_ver on public.tr_mb51_dia for select to authenticated using ((select public.tr_ve()));
drop policy if exists tr_mb51_dia_poner on public.tr_mb51_dia;
create policy tr_mb51_dia_poner on public.tr_mb51_dia for insert to authenticated with check ((select public.tr_puede('/inventario/transitos/zexi')));
drop policy if exists tr_mb51_dia_quitar on public.tr_mb51_dia;
create policy tr_mb51_dia_quitar on public.tr_mb51_dia for delete to authenticated using ((select public.tr_puede('/inventario/transitos/zexi')));

drop policy if exists tr_mb51_dia_rango_ver on public.tr_mb51_dia_rango;
create policy tr_mb51_dia_rango_ver on public.tr_mb51_dia_rango for select to authenticated using ((select public.tr_ve()));
drop policy if exists tr_mb51_dia_rango_poner on public.tr_mb51_dia_rango;
create policy tr_mb51_dia_rango_poner on public.tr_mb51_dia_rango for insert to authenticated with check ((select public.tr_puede('/inventario/transitos/zexi')));
drop policy if exists tr_mb51_dia_rango_cambiar on public.tr_mb51_dia_rango;
create policy tr_mb51_dia_rango_cambiar on public.tr_mb51_dia_rango for update to authenticated
  using ((select public.tr_puede('/inventario/transitos/zexi'))) with check ((select public.tr_puede('/inventario/transitos/zexi')));
drop policy if exists tr_mb51_dia_rango_quitar on public.tr_mb51_dia_rango;
create policy tr_mb51_dia_rango_quitar on public.tr_mb51_dia_rango for delete to authenticated using ((select public.tr_puede('/inventario/transitos/zexi')));

commit;

-- Verificación: las dos tablas existen (0 renglones al principio)
select (select count(*) from public.tr_mb51_dia) as movimientos, (select count(*) from public.tr_mb51_dia_rango) as dias;
