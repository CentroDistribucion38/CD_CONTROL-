-- =====================================================================
-- INVENTARIO · VERTIMIENTO — TRASLADO A BTS, ISOTANQUES Y SUELTAS
--
-- «Solo se vierte lo que está en BTS.» El inventario inicial trae lo por verter en BODEGA 38, BTS, EXPORTACIÓN y
-- CARNAVAL; lo de fuera se PASA A BTS y ahí se vierte. Desde ahora:
--
--   EN CADA UBICACIÓN (por SKU, en cajas) = lo que entró ahí (inventario inicial y bajas que suman)
--                                         + lo que llegó por traslado − lo que salió por traslado
--                                         − en BTS: lo vertido (sin lo de más)
--
--   vert_traslados      cada «Pasar a BTS»: SKU, desde dónde, cuántas cajas (y unidades), quién, turno.
--   v_vert_ubicacion    lo que hay de cada SKU en cada ubicación.
--   vert_trasladar      registra un traslado; no deja sacar más de lo que hay en la ubicación de origen.
--   vert_anular_traslado  lo quita (quien carga, o quien lo hizo en los primeros 15 minutos), si no se ha vertido ya.
--   vert_verter         ahora mide lo de más contra lo que hay EN BTS; guarda las unidades y los isotanques.
--
-- Las cajas pasan a seis decimales: «2 cajas y 1 suelta» de un ×6 son 2,166667 cajas y el HL tiene que cuadrar.
-- Correr después de 2026-11-vertimiento.sql. Se puede correr varias veces.
-- =====================================================================
begin;

/* ---------------------------------------------------------------- el nombre de una ubicación, siempre igual */
create or replace function public.vert_ubic(p text)
returns text language sql immutable
as $$ select coalesce(nullif(upper(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')), ''), 'SIN UBICACIÓN') $$;
grant execute on function public.vert_ubic(text) to authenticated;

/* ---------------------------------------------------------------- más decimales (hay que soltar las vistas) */
drop view if exists public.v_vert_ubicacion;
drop view if exists public.v_vert_pendiente;
alter table public.vert_entradas alter column cajas type numeric(16,6);
alter table public.vert_vertidos alter column cajas type numeric(16,6);
alter table public.vert_vertidos alter column habia type numeric(16,6);
alter table public.vert_vertidos alter column de_mas type numeric(16,6);
alter table public.vert_vertidos add column if not exists unidades numeric(14,3);
alter table public.vert_vertidos add column if not exists isotanques numeric(8,2) not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'vert_vertidos_isotanques_ok') then
    alter table public.vert_vertidos add constraint vert_vertidos_isotanques_ok check (isotanques >= 0);
  end if;
end $$;

/* Lo cargado antes de que el lector tomara la UBICACIÓN del Excel como almacén quedó con la ubicación en la otra columna. */
update public.vert_entradas set almacen = ubicacion, ubicacion = null where almacen is null and ubicacion is not null;

/* ---------------------------------------------------------------- traslados */
create table if not exists public.vert_traslados (
  id          uuid primary key default gen_random_uuid(),
  sku         text not null,
  descripcion text,
  desde       text not null,
  hasta       text not null default 'BTS',
  cajas       numeric(16,6) not null check (cajas > 0),
  unidades    numeric(14,3),
  nota        text,
  turno       smallint not null default public.turno_cd(now()),
  fecha       date not null default (now() at time zone 'America/Bogota')::date,
  creado_por  uuid default auth.uid(),
  creado_en   timestamptz not null default now()
);
create index if not exists vert_traslados_sku on public.vert_traslados (sku);
alter table public.vert_traslados enable row level security;
drop policy if exists vert_traslados_ver on public.vert_traslados;
create policy vert_traslados_ver on public.vert_traslados for select to authenticated using (true);
grant select on public.vert_traslados to authenticated;

/* ---------------------------------------------------------------- el pendiente por SKU (igual que antes) */
create view public.v_vert_pendiente
with (security_invoker = true) as
with e as (
  select sku, max(descripcion) as descripcion,
         sum(cajas) filter (where destino = 'pendiente' and tipo = 'inicial') as inicial,
         sum(cajas) filter (where destino = 'pendiente' and tipo = 'baja') as bajas
    from public.vert_entradas group by sku
), v as (
  select sku, max(descripcion) as descripcion, sum(cajas) as vertido, sum(de_mas) as de_mas,
         count(*) filter (where de_mas > 0 and not revisado) as de_mas_abiertos
    from public.vert_vertidos group by sku
)
select coalesce(e.sku, v.sku) as sku,
       coalesce(p.nombre, e.descripcion, v.descripcion) as descripcion,
       coalesce(nullif(btrim(p.familia), ''), 'Sin familia') as familia,
       coalesce(e.inicial, 0) as inicial,
       coalesce(e.bajas, 0) as bajas,
       coalesce(v.vertido, 0) as vertido,
       coalesce(v.de_mas, 0) as de_mas,
       coalesce(v.de_mas_abiertos, 0) as de_mas_abiertos,
       greatest(coalesce(e.inicial, 0) + coalesce(e.bajas, 0) - (coalesce(v.vertido, 0) - coalesce(v.de_mas, 0)), 0) as pendiente,
       public.vert_hl_caja(coalesce(e.sku, v.sku)) as hl_caja
  from e full join v on v.sku = e.sku
  left join public.productos p on p.sku = coalesce(e.sku, v.sku);
grant select on public.v_vert_pendiente to authenticated;

/* ---------------------------------------------------------------- lo que hay de cada SKU en cada ubicación */
create view public.v_vert_ubicacion
with (security_invoker = true) as
with m as (
  select sku, public.vert_ubic(coalesce(almacen, ubicacion)) as ubicacion, cajas from public.vert_entradas where destino = 'pendiente'
  union all select sku, public.vert_ubic(hasta), cajas from public.vert_traslados
  union all select sku, public.vert_ubic(desde), -cajas from public.vert_traslados
  union all select sku, 'BTS', -(cajas - de_mas) from public.vert_vertidos
)
select sku, ubicacion,
       sum(cajas) as cajas_libro,                 -- puede quedar negativo si se deshace un traslado ya vertido
       greatest(sum(cajas), 0) as cajas,
       public.vert_hl_caja(sku) as hl_caja
  from m group by sku, ubicacion;
grant select on public.v_vert_ubicacion to authenticated;

/* ---------------------------------------------------------------- pasar a BTS */
drop function if exists public.vert_trasladar(text, text, numeric, numeric, text);
create function public.vert_trasladar(p_sku text, p_desde text, p_cajas numeric, p_unidades numeric default null, p_nota text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_desde text := public.vert_ubic(p_desde); v_hay numeric; v_id uuid; v_desc text;
begin
  if not (public.vert_puede_verter() or public.vert_puede_cargar()) then
    raise exception 'Tu rol no puede pasar producto a BTS (pantalla «Verter», Roles).';
  end if;
  if btrim(coalesce(p_sku, '')) = '' then raise exception 'Escoge qué SKU pasas a BTS.'; end if;
  if v_desde = 'BTS' then raise exception 'Ese producto ya está en BTS.'; end if;
  if coalesce(p_cajas, 0) <= 0 then raise exception 'La cantidad tiene que ser mayor que cero.'; end if;
  perform pg_advisory_xact_lock(hashtext('vert:' || btrim(p_sku)));
  select cajas into v_hay from public.v_vert_ubicacion where sku = btrim(p_sku) and ubicacion = v_desde;
  v_hay := coalesce(v_hay, 0);
  if p_cajas > v_hay + 0.0005 then
    raise exception 'En % solo hay % cajas de este SKU por verter.', v_desde, trim_scale(round(v_hay, 3));
  end if;
  select coalesce(p.nombre, (select max(e.descripcion) from public.vert_entradas e where e.sku = btrim(p_sku)))
    into v_desc from (select 1) x left join public.productos p on p.sku = btrim(p_sku);
  insert into public.vert_traslados (sku, descripcion, desde, cajas, unidades, nota)
  values (btrim(p_sku), v_desc, v_desde, least(p_cajas, v_hay), p_unidades, nullif(btrim(coalesce(p_nota, '')), ''))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'quedan_origen', greatest(v_hay - p_cajas, 0));
end $$;
revoke all on function public.vert_trasladar(text, text, numeric, numeric, text) from public, anon;
grant execute on function public.vert_trasladar(text, text, numeric, numeric, text) to authenticated;

drop function if exists public.vert_anular_traslado(uuid);
create function public.vert_anular_traslado(p_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare t public.vert_traslados; v_bts numeric;
begin
  select * into t from public.vert_traslados where id = p_id;
  if not found then return; end if;
  if not (public.vert_puede_cargar() or (t.creado_por = auth.uid() and t.creado_en > now() - interval '15 minutes')) then
    raise exception 'Solo quien lo registró (en los primeros 15 minutos) o quien carga puede quitar un traslado.';
  end if;
  perform pg_advisory_xact_lock(hashtext('vert:' || t.sku));
  select cajas_libro into v_bts from public.v_vert_ubicacion where sku = t.sku and ubicacion = public.vert_ubic(t.hasta);
  if coalesce(v_bts, 0) - t.cajas < -0.0005 then
    raise exception 'Ese producto ya se vertió en BTS: quita primero el registro de vertimiento.';
  end if;
  delete from public.vert_traslados where id = p_id;
end $$;
revoke all on function public.vert_anular_traslado(uuid) from public, anon;
grant execute on function public.vert_anular_traslado(uuid) to authenticated;

/* ---------------------------------------------------------------- verter: lo de más se mide contra BTS */
drop function if exists public.vert_verter(text, numeric, text);
drop function if exists public.vert_verter(text, numeric, text, numeric, numeric);
create function public.vert_verter(p_sku text, p_cajas numeric, p_motivo text default null, p_unidades numeric default null, p_isotanques numeric default 0)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_bts numeric; v_mas numeric; v_hl numeric; v_desc text; v_id uuid;
begin
  if not public.vert_puede_verter() then raise exception 'Tu rol no puede registrar vertimiento (pantalla «Verter», Roles).'; end if;
  if btrim(coalesce(p_sku, '')) = '' then raise exception 'Escoge qué SKU vertiste.'; end if;
  if coalesce(p_cajas, 0) <= 0 then raise exception 'La cantidad tiene que ser mayor que cero.'; end if;
  if coalesce(p_isotanques, 0) < 0 then raise exception 'Los isotanques no pueden ser negativos.'; end if;
  perform pg_advisory_xact_lock(hashtext('vert:' || btrim(p_sku)));
  select cajas into v_bts from public.v_vert_ubicacion where sku = btrim(p_sku) and ubicacion = 'BTS';
  v_bts := coalesce(v_bts, 0);
  v_mas := greatest(p_cajas - v_bts, 0);
  if v_mas < 0.0005 then v_mas := 0; end if;
  if v_mas > 0 and btrim(coalesce(p_motivo, '')) = '' then
    raise exception 'Vas a verter % cajas más de las que hay en BTS: escoge por qué.', trim_scale(round(v_mas, 3));
  end if;
  v_hl := public.vert_hl_caja(btrim(p_sku));
  select coalesce(p.nombre, (select max(e.descripcion) from public.vert_entradas e where e.sku = btrim(p_sku)))
    into v_desc from (select 1) x left join public.productos p on p.sku = btrim(p_sku);
  insert into public.vert_vertidos (sku, descripcion, cajas, unidades, habia, de_mas, motivo, hl_caja, hl, isotanques)
  values (btrim(p_sku), v_desc, p_cajas, p_unidades, v_bts, v_mas, case when v_mas > 0 then btrim(p_motivo) end, v_hl,
          round(p_cajas * v_hl, 4), coalesce(p_isotanques, 0))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'habia', v_bts, 'de_mas', v_mas, 'quedan', greatest(v_bts - p_cajas, 0), 'hl', round(p_cajas * coalesce(v_hl, 0), 4));
end $$;
revoke all on function public.vert_verter(text, numeric, text, numeric, numeric) from public, anon;
grant execute on function public.vert_verter(text, numeric, text, numeric, numeric) to authenticated;

do $$
begin
  if to_regprocedure('public.vert_trasladar(text,text,numeric,numeric,text)') is null then raise exception 'No quedó vert_trasladar.'; end if;
end $$;

notify pgrst, 'reload schema';
commit;
select 'OK · Traslado a BTS, isotanques y sueltas listos' as resultado;
