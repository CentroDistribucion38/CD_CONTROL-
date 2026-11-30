-- =====================================================================
-- LA CAMPANITA DEL SUPER ADMINISTRADOR: cada cambio a lo ENVIADO en La base
--
-- «Cuando yo actualizo un conteo o algo, que me salga en la campanita que hubo una modificación.
--  Solo a los super admin.»
--
-- bd_novedades           una fila por cambio: quién, cuándo, qué renglón, qué había y qué quedó.
--   · Se llena SOLA con disparadores, venga el cambio de donde venga:
--       - un renglón editado (cada vez que se escribe en conteo_lineas_correcciones: el editor del
--         renglón, «Corregir cantidad» y «Cambiar código»);
--       - renglones eliminados de un FEFO ya enviado (uno por recorrido, con cuántos fueron);
--       - un FEFO enviado eliminado completo.
--     Lo que se borra mientras alguien está contando (recorrido abierto) no avisa: eso es contar.
-- bd_novedades_vistas    hasta cuándo vio cada persona la campanita (para el número rojo).
-- bd_novedades_leer(n)   las últimas n y cuántas no ha visto quien pregunta.
-- bd_novedades_visto()   marca todo como visto.
--   Solo quien administra la plataforma (public.manda()) las ve.
--
-- Se puede correr varias veces.
-- =====================================================================
begin;

create table if not exists public.bd_novedades (
  id         bigserial primary key,
  en         timestamptz not null default now(),
  quien      uuid default auth.uid(),
  tipo       text not null check (tipo in ('editado', 'eliminado', 'fefo_eliminado')),
  conteo_id  uuid,
  linea_id   uuid,
  recorrido  text,
  sku        text,
  material   text,
  ubicacion  text,
  cuantos    integer,
  antes      jsonb,
  despues    jsonb
);
create index if not exists bd_novedades_en on public.bd_novedades (en desc);
alter table public.bd_novedades enable row level security;
drop policy if exists bd_novedades_ver on public.bd_novedades;
create policy bd_novedades_ver on public.bd_novedades for select to authenticated using (coalesce(public.manda(), false));

create table if not exists public.bd_novedades_vistas (
  user_id     uuid primary key,
  visto_hasta timestamptz not null default now()
);
alter table public.bd_novedades_vistas enable row level security;

/* ---------------- un renglón editado ---------------- */
create or replace function public.bd_novedad_editado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_sku text; v_mat text; v_ubi text;
begin
  select p.sku, p.nombre, u.clave into v_sku, v_mat, v_ubi
    from public.conteo_lineas cl
    join public.productos p on p.id = cl.producto_id
    left join public.ubicaciones u on u.id = cl.ubicacion_id
   where cl.id = new.linea_id;
  insert into public.bd_novedades (quien, tipo, conteo_id, linea_id, recorrido, sku, material, ubicacion, antes, despues)
  values (coalesce(new.quien, auth.uid()), 'editado', new.conteo_id, new.linea_id, new.codigo, v_sku, v_mat, v_ubi, new.antes, new.despues);
  return null;
end $$;
drop trigger if exists bd_novedad_editado on public.conteo_lineas_correcciones;
create trigger bd_novedad_editado after insert on public.conteo_lineas_correcciones
  for each row execute function public.bd_novedad_editado();

/* ---------------- renglones eliminados de un FEFO enviado (uno por recorrido) ---------------- */
create or replace function public.bd_novedad_lineas_borradas()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.bd_novedades (tipo, conteo_id, recorrido, cuantos, sku, material, ubicacion, antes)
  select 'eliminado', c.id, c.codigo, count(*)::int,
         case when count(*) = 1 then min(p.sku) end,
         case when count(*) = 1 then min(p.nombre) end,
         case when count(*) = 1 then min(u.clave) end,
         jsonb_build_object('cajas', sum(coalesce(p.cajas_por_estiba, 0) * coalesce(o.estibas, 0) + coalesce(o.saldo, 0) + coalesce(o.cajas, 0)))
    from viejas o
    join public.conteos c on c.id = o.conteo_id          -- si el FEFO entero se borró, ya no está: avisa el de abajo
    left join public.productos p on p.id = o.producto_id
    left join public.ubicaciones u on u.id = o.ubicacion_id
   where c.tipo = 'fefo' and c.estado::text = 'cerrado'
   group by c.id, c.codigo;
  return null;
end $$;
drop trigger if exists bd_novedad_lineas_borradas on public.conteo_lineas;
create trigger bd_novedad_lineas_borradas after delete on public.conteo_lineas
  referencing old table as viejas
  for each statement execute function public.bd_novedad_lineas_borradas();

/* ---------------- un FEFO enviado eliminado completo ---------------- */
create or replace function public.bd_novedad_fefo_borrado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.tipo = 'fefo' and old.estado::text = 'cerrado' then
    insert into public.bd_novedades (tipo, conteo_id, recorrido)
    values ('fefo_eliminado', old.id, old.codigo);
  end if;
  return null;
end $$;
drop trigger if exists bd_novedad_fefo_borrado on public.conteos;
create trigger bd_novedad_fefo_borrado after delete on public.conteos
  for each row execute function public.bd_novedad_fefo_borrado();

/* ---------------- leer y marcar visto ---------------- */
drop function if exists public.bd_novedades_leer(integer);
create function public.bd_novedades_leer(p_limite integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_hasta timestamptz;
begin
  if not coalesce(public.manda(), false) then
    return jsonb_build_object('sin_ver', 0, 'lista', '[]'::jsonb);
  end if;
  select visto_hasta into v_hasta from public.bd_novedades_vistas where user_id = auth.uid();
  return jsonb_build_object(
    'sin_ver', (select count(*) from public.bd_novedades where en > coalesce(v_hasta, '-infinity'::timestamptz)),
    'lista', coalesce((
      select jsonb_agg(x order by x.en desc) from (
        select n.id, n.en, n.tipo, n.conteo_id, n.linea_id, n.recorrido, n.sku, n.material, n.ubicacion, n.cuantos, n.antes, n.despues,
               coalesce(nullif(q.nombre, ''), q.usuario, '—') as quien,
               n.en > coalesce(v_hasta, '-infinity'::timestamptz) as nueva
          from public.bd_novedades n
          left join public.perfiles q on q.id = n.quien
         order by n.en desc
         limit greatest(1, least(coalesce(p_limite, 30), 100))
      ) x), '[]'::jsonb));
end $$;
revoke all on function public.bd_novedades_leer(integer) from public, anon;
grant execute on function public.bd_novedades_leer(integer) to authenticated;

drop function if exists public.bd_novedades_visto();
create function public.bd_novedades_visto()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not coalesce(public.manda(), false) or auth.uid() is null then return; end if;
  insert into public.bd_novedades_vistas (user_id, visto_hasta) values (auth.uid(), now())
  on conflict (user_id) do update set visto_hasta = excluded.visto_hasta;
end $$;
revoke all on function public.bd_novedades_visto() from public, anon;
grant execute on function public.bd_novedades_visto() to authenticated;

notify pgrst, 'reload schema';
commit;
select 'OK · la campanita del super administrador quedó lista' as resultado;
