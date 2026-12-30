-- =====================================================================
-- BALANCE · PROYECCIÓN DE BAJA (30 dic 2026)
--
-- Se sube un Excel con CODIGO y CANTIDAD (en unidades) desde una fecha.
-- Desde ese día, el Balance descuenta esa proyección del pendiente por
-- baja: primero de Baja · Bodega 38 (AG22) y, si no alcanza, de
-- Baja · Fábrica (AG18). Si el pendiente por baja supera la proyección,
-- el Balance avisa.
--
-- Cada carga queda guardada con su fecha («vigente desde»): para un día
-- manda la carga más reciente hasta ese día; las anteriores quedan de
-- historial. «Quitar la proyección» es una carga vacía desde una fecha.
--
-- Solo crea dos tablas nuevas. No borra ni cambia nada de lo que ya existe;
-- se puede correr más de una vez.
-- =====================================================================
begin;

create table if not exists public.balance_proyeccion_cargas (
  desde          date primary key,
  archivo        text,
  materiales     integer not null default 0,
  cargado_por    uuid default auth.uid() references public.perfiles(id) on delete set null,
  cargado_nombre text,
  cargado_en     timestamptz not null default now()
);

create table if not exists public.balance_proyeccion (
  desde    date not null references public.balance_proyeccion_cargas(desde) on delete cascade,
  codigo   text not null,
  unidades numeric not null check (unidades > 0),
  primary key (desde, codigo)
);

-- Se leen con cualquier sesión (Pasivos y el Cuadre usan el mismo Balance);
-- se cargan con permiso de editar en Balance.
alter table public.balance_proyeccion_cargas enable row level security;
alter table public.balance_proyeccion enable row level security;

drop policy if exists bal_proy_c_ver on public.balance_proyeccion_cargas;
create policy bal_proy_c_ver on public.balance_proyeccion_cargas for select to authenticated using (true);
drop policy if exists bal_proy_c_esc on public.balance_proyeccion_cargas;
create policy bal_proy_c_esc on public.balance_proyeccion_cargas for all to authenticated
  using (public.mi_nivel_pantalla('/inventario/balance') not in ('ninguno', 'ver'))
  with check (public.mi_nivel_pantalla('/inventario/balance') not in ('ninguno', 'ver'));

drop policy if exists bal_proy_ver on public.balance_proyeccion;
create policy bal_proy_ver on public.balance_proyeccion for select to authenticated using (true);
drop policy if exists bal_proy_esc on public.balance_proyeccion;
create policy bal_proy_esc on public.balance_proyeccion for all to authenticated
  using (public.mi_nivel_pantalla('/inventario/balance') not in ('ninguno', 'ver'))
  with check (public.mi_nivel_pantalla('/inventario/balance') not in ('ninguno', 'ver'));

grant select, insert, update, delete on public.balance_proyeccion_cargas to authenticated;
grant select, insert, update, delete on public.balance_proyeccion to authenticated;

commit;

-- Verificación: las dos tablas, vacías al principio.
select (select count(*) from public.balance_proyeccion_cargas) as cargas,
       (select count(*) from public.balance_proyeccion) as materiales;
