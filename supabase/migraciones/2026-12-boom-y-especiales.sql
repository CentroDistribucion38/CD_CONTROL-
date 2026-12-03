-- =====================================================================
-- 0172 · RECIBO: lo que amarra cada boom  ·  CONTROL: permisos especiales que decide el dueño
-- Se puede correr varias veces.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. EL BOOM AMARRA UNA CAJA Y SUS ENVASES. Por cada canasta: 1 caja (boom_caja) y boom_unidades envases
--    (boom_envase; en una fila de envase es ella misma). Así 1.620 canastas del boom de Costeña Bacana son
--    1.620 cajas 3500159 y 48.600 envases 3501430. Se corrige en Recibo › Maestro.
-- ---------------------------------------------------------------------
alter table public.recibo_materiales add column if not exists boom_caja text;
alter table public.recibo_materiales add column if not exists boom_envase text;
alter table public.recibo_materiales add column if not exists boom_unidades numeric(10,2);

update public.recibo_materiales set boom_caja = '3500159', boom_unidades = 30
 where codigo in ('3500162', '3500213', '3500232', '3500312', '3500446', '3501430') and boom_unidades is null;  -- 330 / 350 / 320 x 30
update public.recibo_materiales set boom_caja = '3500231', boom_unidades = 38 where codigo = '3500207' and boom_unidades is null;  -- 225 x 38
update public.recibo_materiales set boom_caja = '3500374', boom_unidades = 16 where codigo in ('3500373', '3500383') and boom_unidades is null;  -- 750 x 16
update public.recibo_materiales set boom_caja = '3501211', boom_unidades = 13 where codigo in ('3500887', '3500888') and boom_unidades is null;  -- 1000 x 13
update public.recibo_materiales set boom_caja = '3501224', boom_unidades = 38 where codigo in ('3501225', '3501226', '3503016') and boom_unidades is null;  -- 250 x 38
update public.recibo_materiales set boom_unidades = 42 where codigo in ('3500005', '3500472') and boom_unidades is null;  -- 175 x 42 (caja: ponerla en el Maestro)
update public.recibo_materiales set boom_unidades = 13 where codigo = '3501539' and boom_unidades is null;               -- 850 x 13 (caja: ponerla en el Maestro)

-- ---------------------------------------------------------------------
-- 2. PERMISOS ESPECIALES (no salen en Roles ni en Usuarios): los reparte SOLO el dueño de la plataforma.
--    Hoy hay uno: «ver quién» — ver qué usuario hizo cada movimiento. Un super administrador sin él no lo ve.
--    Nadie lee la tabla directo: todo pasa por las funciones de abajo.
-- ---------------------------------------------------------------------
create table if not exists public.control_especiales (
  usuario        uuid primary key references public.perfiles (id) on delete cascade,
  dueno          boolean not null default false,
  ver_quien      boolean not null default false,
  actualizado_en timestamptz not null default now()
);
alter table public.control_especiales enable row level security;
revoke all on public.control_especiales from anon, authenticated;

create or replace function public.control_soy_dueno()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select dueno from public.control_especiales where usuario = auth.uid()), false)
$$;
grant execute on function public.control_soy_dueno() to authenticated;

create or replace function public.control_puedo(p_que text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select e.dueno or (p_que = 'ver_quien' and e.ver_quien)
                     from public.control_especiales e where e.usuario = auth.uid()), false)
$$;
grant execute on function public.control_puedo(text) to authenticated;

create or replace function public.control_especiales_lista()
returns table (usuario uuid, nombre text, login text, rol text, ver_quien boolean, dueno boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.control_soy_dueno() then raise exception 'Solo el dueño de la plataforma'; end if;
  return query
    select p.id, p.nombre::text, p.usuario::text, p.rol::text, coalesce(e.ver_quien, false), coalesce(e.dueno, false)
      from public.perfiles p left join public.control_especiales e on e.usuario = p.id
     where coalesce(p.activo, true)
     order by p.nombre nulls last;
end $$;
grant execute on function public.control_especiales_lista() to authenticated;

create or replace function public.control_especial_poner(p_usuario uuid, p_ver_quien boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.control_soy_dueno() then raise exception 'Solo el dueño de la plataforma'; end if;
  insert into public.control_especiales (usuario, ver_quien) values (p_usuario, p_ver_quien)
  on conflict (usuario) do update set ver_quien = excluded.ver_quien, actualizado_en = now();
end $$;
grant execute on function public.control_especial_poner(uuid, boolean) to authenticated;

-- EL DUEÑO: tu usuario de CONTROL (con el que entras). Cambia TU_USUARIO por el tuyo antes de correr.
insert into public.control_especiales (usuario, dueno, ver_quien)
select id, true, true from public.perfiles where lower(usuario::text) = lower('TU_USUARIO')
on conflict (usuario) do update set dueno = true, ver_quien = true, actualizado_en = now();

commit;
notify pgrst, 'reload schema';

-- Para comprobar: debe salir tu nombre.
select p.nombre, p.usuario from public.control_especiales e join public.perfiles p on p.id = e.usuario where e.dueno;
