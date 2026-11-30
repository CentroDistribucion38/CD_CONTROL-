-- =====================================================================
-- INVENTARIO · VERTIMIENTO — el producto que toca verter en BTS
--
-- «Dentro de inventario un módulo de vertimiento parecido al de casco de vidrio: yo importo el inventario inicial,
--  cargo la baja (con exclusiones) y el operario registra lo que se vierte, y eso se descuenta. Solo se vierte en
--  BTS y solo lo que hay en inventario; si se vierte de más, que deje registrar pero que en Control quede la
--  evidencia de cuánto fue de más, para hacerle seguimiento.»
--
--   PENDIENTE (por SKU, en cajas) = inventario inicial + bajas que SUMAN − (lo vertido − lo vertido de más)
--
--   vert_cargas     un archivo subido (inventario inicial o baja).
--   vert_entradas   sus filas: cada una suma al pendiente, queda excluida por una regla o solo en el registro.
--   vert_reglas     los textos de la baja que deciden qué hace cada fila (como en casco), editables.
--   vert_vertidos   lo que registra el operario: cajas, cuánto había, cuánto fue DE MÁS y por qué; el turno del CD
--                   (turno_cd) y la hora salen del servidor. Lo de más queda abierto hasta que alguien lo revisa.
--
--   vert_hl_caja(sku)   HL de una caja según el maestro (unidades por caja × HL por unidad).
--   vert_cargar(...)    guarda un archivo con sus filas (la baja no entra dos veces: la llave es única).
--   vert_quitar_carga   deshace un archivo entero.
--   vert_verter(...)    registra lo vertido; calcula lo de más contra el pendiente de ese momento.
--   vert_revisar / vert_anular  seguimiento de lo de más y quitar un registro equivocado.
--   v_vert_pendiente    el pendiente por SKU, con HL, familia y lo de más.
--
-- Permisos por pantalla (Roles): «Cargar» (/inventario/vertimiento/cargar) carga y revisa; «Verter»
-- (/inventario/vertimiento) registra. El super administrador puede todo.
-- Se puede correr varias veces.
-- =====================================================================
begin;

/* ---------------------------------------------------------------- quién puede */
create or replace function public.vert_puede_cargar()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.manda(), false) or coalesce(public.mi_nivel_pantalla('/inventario/vertimiento/cargar'), '') = 'editar' $$;
create or replace function public.vert_puede_verter()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(public.manda(), false) or coalesce(public.mi_nivel_pantalla('/inventario/vertimiento'), '') = 'editar' $$;
grant execute on function public.vert_puede_cargar() to authenticated;
grant execute on function public.vert_puede_verter() to authenticated;

/* ---------------------------------------------------------------- HL de una caja */
-- NULL si el maestro no alcanza (nunca un cero: un cero se leería como «no hay nada»).
create or replace function public.vert_hl_caja(p_sku text)
returns numeric language sql stable security definer set search_path = public
as $$
  select coalesce(
           nullif(p.unidades_por_caja, 0) * nullif(p.hl, 0),
           nullif(p.unidades_por_caja, 0) * nullif(p.contenido, 0) / 100000.0,
           nullif(p.unidades_por_caja, 0)::numeric / nullif(p.unidades_x_hl, 0))
    from public.productos p where p.sku = p_sku
$$;
grant execute on function public.vert_hl_caja(text) to authenticated;

/* ---------------------------------------------------------------- tablas */
create table if not exists public.vert_cargas (
  id          uuid primary key default gen_random_uuid(),
  tipo        text not null check (tipo in ('inicial', 'baja')),
  archivo     text not null,
  fecha       date not null,
  leidas      integer not null default 0,
  creado_por  uuid default auth.uid(),
  creado_en   timestamptz not null default now()
);

create table if not exists public.vert_entradas (
  id          uuid primary key default gen_random_uuid(),
  carga_id    uuid not null references public.vert_cargas(id) on delete cascade,
  tipo        text not null check (tipo in ('inicial', 'baja')),
  fecha       date not null,
  almacen     text,
  ubicacion   text,
  documento   text,
  sku         text not null,
  descripcion text,
  cajas       numeric(14,3) not null check (cajas >= 0),
  texto       text,
  destino     text not null default 'pendiente' check (destino in ('pendiente', 'excluida', 'registro')),
  regla       text,
  hl_caja     numeric(14,6),
  hl          numeric(14,4),
  llave       text,
  creado_en   timestamptz not null default now()
);
create unique index if not exists vert_entradas_llave on public.vert_entradas (llave) where llave is not null;
create index if not exists vert_entradas_sku on public.vert_entradas (sku);
create index if not exists vert_entradas_carga on public.vert_entradas (carga_id);

create table if not exists public.vert_reglas (
  id             uuid primary key default gen_random_uuid(),
  patron         text not null check (length(btrim(patron)) > 0),
  busca          text not null default 'texto' check (busca in ('texto', 'texto_desc')),
  destino        text not null check (destino in ('pendiente', 'excluida', 'registro')),
  orden          integer not null default 0,
  activo         boolean not null default true,
  nota           text,
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid default auth.uid()
);
insert into public.vert_reglas (patron, busca, destino, orden, nota)
select * from (values
  ('ROTURA MAQUINA', 'texto', 'excluida', 10, 'La rotura de máquina no se vierte'),
  ('AJUSTE INV',     'texto', 'registro', 20, 'Ajuste de inventario: queda para que conste')
) v(patron, busca, destino, orden, nota)
where not exists (select 1 from public.vert_reglas);

create table if not exists public.vert_vertidos (
  id            uuid primary key default gen_random_uuid(),
  sku           text not null,
  descripcion   text,
  cajas         numeric(14,3) not null check (cajas > 0),
  habia         numeric(14,3) not null default 0,   -- el pendiente de ese SKU justo antes de registrar
  de_mas        numeric(14,3) not null default 0 check (de_mas >= 0),
  motivo        text,                                -- obligatorio si hubo de más
  hl_caja       numeric(14,6),
  hl            numeric(14,4),
  turno         smallint not null default public.turno_cd(now()),
  fecha         date not null default (now() at time zone 'America/Bogota')::date,
  creado_por    uuid default auth.uid(),
  creado_en     timestamptz not null default now(),
  revisado      boolean not null default false,
  revisado_por  uuid,
  revisado_en   timestamptz,
  nota_revision text
);
create index if not exists vert_vertidos_sku on public.vert_vertidos (sku);
create index if not exists vert_vertidos_fecha on public.vert_vertidos (fecha);

/* ---------------------------------------------------------------- lectura (todos los que entran a CONTROL) */
alter table public.vert_cargas   enable row level security;
alter table public.vert_entradas enable row level security;
alter table public.vert_reglas   enable row level security;
alter table public.vert_vertidos enable row level security;
drop policy if exists vert_cargas_ver on public.vert_cargas;
create policy vert_cargas_ver on public.vert_cargas for select to authenticated using (true);
drop policy if exists vert_entradas_ver on public.vert_entradas;
create policy vert_entradas_ver on public.vert_entradas for select to authenticated using (true);
drop policy if exists vert_vertidos_ver on public.vert_vertidos;
create policy vert_vertidos_ver on public.vert_vertidos for select to authenticated using (true);
drop policy if exists vert_reglas_ver on public.vert_reglas;
create policy vert_reglas_ver on public.vert_reglas for select to authenticated using (true);
drop policy if exists vert_reglas_ins on public.vert_reglas;
create policy vert_reglas_ins on public.vert_reglas for insert to authenticated with check (public.vert_puede_cargar());
drop policy if exists vert_reglas_upd on public.vert_reglas;
create policy vert_reglas_upd on public.vert_reglas for update to authenticated using (public.vert_puede_cargar()) with check (public.vert_puede_cargar());
drop policy if exists vert_reglas_del on public.vert_reglas;
create policy vert_reglas_del on public.vert_reglas for delete to authenticated using (public.vert_puede_cargar());
grant select on public.vert_cargas, public.vert_entradas, public.vert_vertidos to authenticated;
grant select, insert, update, delete on public.vert_reglas to authenticated;

/* ---------------------------------------------------------------- el pendiente por SKU */
create or replace view public.v_vert_pendiente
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

/* ---------------------------------------------------------------- cargar un archivo */
drop function if exists public.vert_cargar(text, text, date, integer, jsonb);
create function public.vert_cargar(p_tipo text, p_archivo text, p_fecha date, p_leidas integer, p_filas jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_ins integer := 0; v_rep integer := 0; f jsonb; v_llave text; v_cajas numeric; v_hl numeric;
begin
  if not public.vert_puede_cargar() then
    raise exception 'Tu rol no puede cargar archivos de vertimiento (pantalla «Cargar», Roles).';
  end if;
  if p_tipo not in ('inicial', 'baja') then raise exception 'Tipo de archivo desconocido.'; end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then raise exception 'El archivo no trae filas para cargar.'; end if;
  insert into public.vert_cargas (tipo, archivo, fecha, leidas) values (p_tipo, coalesce(nullif(btrim(p_archivo), ''), 'archivo'), coalesce(p_fecha, (now() at time zone 'America/Bogota')::date), coalesce(p_leidas, 0))
  returning id into v_id;
  for f in select * from jsonb_array_elements(p_filas) loop
    v_cajas := abs(coalesce((f->>'cajas')::numeric, 0));
    if btrim(coalesce(f->>'sku', '')) = '' or v_cajas = 0 then continue; end if;
    v_llave := nullif(btrim(coalesce(f->>'llave', '')), '');
    if v_llave is not null and exists (select 1 from public.vert_entradas where llave = v_llave) then v_rep := v_rep + 1; continue; end if;
    v_hl := public.vert_hl_caja(btrim(f->>'sku'));
    insert into public.vert_entradas (carga_id, tipo, fecha, almacen, ubicacion, documento, sku, descripcion, cajas, texto, destino, regla, hl_caja, hl, llave)
    values (v_id, p_tipo, coalesce((f->>'fecha')::date, p_fecha, (now() at time zone 'America/Bogota')::date),
            nullif(btrim(coalesce(f->>'almacen', '')), ''), nullif(btrim(coalesce(f->>'ubicacion', '')), ''),
            nullif(btrim(coalesce(f->>'documento', '')), ''), btrim(f->>'sku'), nullif(btrim(coalesce(f->>'descripcion', '')), ''),
            v_cajas, nullif(btrim(coalesce(f->>'texto', '')), ''),
            case when f->>'destino' in ('pendiente', 'excluida', 'registro') then f->>'destino' else 'pendiente' end,
            nullif(btrim(coalesce(f->>'regla', '')), ''), v_hl, round(v_cajas * v_hl, 4), v_llave);
    v_ins := v_ins + 1;
  end loop;
  if v_ins = 0 then
    delete from public.vert_cargas where id = v_id;
    return jsonb_build_object('carga_id', null, 'insertadas', 0, 'repetidas', v_rep);
  end if;
  return jsonb_build_object('carga_id', v_id, 'insertadas', v_ins, 'repetidas', v_rep);
end $$;
revoke all on function public.vert_cargar(text, text, date, integer, jsonb) from public, anon;
grant execute on function public.vert_cargar(text, text, date, integer, jsonb) to authenticated;

drop function if exists public.vert_quitar_carga(uuid);
create function public.vert_quitar_carga(p_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.vert_puede_cargar() then raise exception 'Tu rol no puede deshacer archivos de vertimiento.'; end if;
  delete from public.vert_cargas where id = p_id;
end $$;
revoke all on function public.vert_quitar_carga(uuid) from public, anon;
grant execute on function public.vert_quitar_carga(uuid) to authenticated;

/* ---------------------------------------------------------------- verter */
drop function if exists public.vert_verter(text, numeric, text);
create function public.vert_verter(p_sku text, p_cajas numeric, p_motivo text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_pend numeric; v_mas numeric; v_hl numeric; v_desc text; v_id uuid;
begin
  if not public.vert_puede_verter() then raise exception 'Tu rol no puede registrar vertimiento (pantalla «Verter», Roles).'; end if;
  if btrim(coalesce(p_sku, '')) = '' then raise exception 'Escoge qué SKU vertiste.'; end if;
  if coalesce(p_cajas, 0) <= 0 then raise exception 'La cantidad tiene que ser mayor que cero.'; end if;
  -- Un SKU a la vez: si dos operarios registran el mismo al tiempo, el segundo ve lo que dejó el primero.
  perform pg_advisory_xact_lock(hashtext('vert:' || btrim(p_sku)));
  select pendiente, descripcion, hl_caja into v_pend, v_desc, v_hl from public.v_vert_pendiente where sku = btrim(p_sku);
  v_pend := coalesce(v_pend, 0);
  v_mas := greatest(p_cajas - v_pend, 0);
  if v_mas > 0 and btrim(coalesce(p_motivo, '')) = '' then
    raise exception 'Vas a verter % cajas más de las que hay en inventario: escoge por qué.', trim_scale(v_mas);
  end if;
  if v_hl is null then v_hl := public.vert_hl_caja(btrim(p_sku)); end if;
  if v_desc is null then select nombre into v_desc from public.productos where sku = btrim(p_sku); end if;
  insert into public.vert_vertidos (sku, descripcion, cajas, habia, de_mas, motivo, hl_caja, hl)
  values (btrim(p_sku), v_desc, p_cajas, v_pend, v_mas, case when v_mas > 0 then btrim(p_motivo) end, v_hl, round(p_cajas * v_hl, 4))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'habia', v_pend, 'de_mas', v_mas, 'quedan', greatest(v_pend - p_cajas, 0), 'hl', round(p_cajas * coalesce(v_hl, 0), 4));
end $$;
revoke all on function public.vert_verter(text, numeric, text) from public, anon;
grant execute on function public.vert_verter(text, numeric, text) to authenticated;

drop function if exists public.vert_revisar(uuid, text);
create function public.vert_revisar(p_id uuid, p_nota text default null)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.vert_puede_cargar() then raise exception 'Tu rol no puede revisar lo vertido de más.'; end if;
  update public.vert_vertidos set revisado = true, revisado_por = auth.uid(), revisado_en = now(), nota_revision = nullif(btrim(coalesce(p_nota, '')), '')
   where id = p_id and de_mas > 0;
end $$;
revoke all on function public.vert_revisar(uuid, text) from public, anon;
grant execute on function public.vert_revisar(uuid, text) to authenticated;

drop function if exists public.vert_anular(uuid);
create function public.vert_anular(p_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_quien uuid; v_cuando timestamptz;
begin
  select creado_por, creado_en into v_quien, v_cuando from public.vert_vertidos where id = p_id;
  if not found then return; end if;
  -- Quien carga puede quitar cualquiera; el operario solo el suyo y dentro de los 15 minutos (se equivocó al teclear).
  if not (public.vert_puede_cargar() or (v_quien = auth.uid() and v_cuando > now() - interval '15 minutes')) then
    raise exception 'Solo quien registró (en los primeros 15 minutos) o quien carga puede quitar un registro de vertimiento.';
  end if;
  delete from public.vert_vertidos where id = p_id;
end $$;
revoke all on function public.vert_anular(uuid) from public, anon;
grant execute on function public.vert_anular(uuid) to authenticated;

do $$
begin
  if to_regprocedure('public.vert_verter(text,numeric,text)') is null then raise exception 'No quedó vert_verter.'; end if;
end $$;

notify pgrst, 'reload schema';
commit;
select 'OK · Vertimiento listo' as resultado;
