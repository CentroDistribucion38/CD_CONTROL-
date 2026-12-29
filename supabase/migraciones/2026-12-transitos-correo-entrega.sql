-- =====================================================================
-- TRÁNSITOS · NOVEDADES · EL CORREO DE UNA ENTREGA (con su verificador)
-- «Me toca enviar correo: que pueda seleccionar la entrega, me arme la tablita en un toolbox y me pida lo que falte,
--  el verificador, para llevar el ranking.» Cada correo armado queda aquí (uno por entrega: si se vuelve a armar, se
-- actualiza). De aquí sale la lista de verificadores y su ranking. Se puede correr varias veces.
-- =====================================================================
begin;

create table if not exists public.tr_nov_correos (
  id                uuid primary key default gen_random_uuid(),
  entrega           text not null unique,
  fecha             date,
  verificador       text not null check (btrim(verificador) <> ''),
  placa             text,
  origen            text,
  factura           text,
  renglones         jsonb not null default '[]'::jsonb,
  diferencia        numeric,
  creado_por        uuid default auth.uid() references public.perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en         timestamptz not null default now(),
  actualizado_en    timestamptz not null default now()
);
create index if not exists tr_nov_correos_verificador on public.tr_nov_correos (verificador);

create or replace function public.tr_nov_correos_quien() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.creado_por := auth.uid();
  select coalesce(nullif(btrim(nombre), ''), usuario) into new.creado_por_nombre from public.perfiles where id = auth.uid();
  new.verificador := upper(btrim(regexp_replace(new.verificador, '\s+', ' ', 'g')));
  new.actualizado_en := now();
  return new;
end $$;
drop trigger if exists tr_nov_correos_quien on public.tr_nov_correos;
create trigger tr_nov_correos_quien before insert or update on public.tr_nov_correos for each row execute function public.tr_nov_correos_quien();

alter table public.tr_nov_correos enable row level security;
grant select, insert, update on public.tr_nov_correos to authenticated;
drop policy if exists tr_nov_correos_ver on public.tr_nov_correos;
create policy tr_nov_correos_ver on public.tr_nov_correos for select to authenticated using ((select public.tr_ve()));
drop policy if exists tr_nov_correos_poner on public.tr_nov_correos;
create policy tr_nov_correos_poner on public.tr_nov_correos for insert to authenticated
  with check ((select public.tr_puede('/inventario/transitos/novedades')) or (select public.tr_puede('/inventario/transitos')));
drop policy if exists tr_nov_correos_cambiar on public.tr_nov_correos;
create policy tr_nov_correos_cambiar on public.tr_nov_correos for update to authenticated
  using ((select public.tr_puede('/inventario/transitos/novedades')) or (select public.tr_puede('/inventario/transitos')))
  with check ((select public.tr_puede('/inventario/transitos/novedades')) or (select public.tr_puede('/inventario/transitos')));

commit;

-- Comprobación: debe salir la tabla vacía (o con lo que ya haya).
select count(*) as correos_guardados from public.tr_nov_correos;
