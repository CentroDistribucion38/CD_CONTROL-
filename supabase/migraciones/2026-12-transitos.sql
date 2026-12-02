-- =====================================================================
-- INVENTARIO · TRÁNSITOS (paso 1)
--
-- «El archivo de tránsitos: la ZLTIC la bajo de SAP y se reemplaza todos los días; la ZCR1 (entradas de portería) se
--  va agregando de acuerdo a lo que vaya subiendo, para que se haga el cruce. Y en el resultado poder asignar a varios
--  renglones, como en Excel, el tipo de novedad, la causal y las observaciones.»
--
--   tr_centros      el ALM de origen → su centro de distribución y los días que tarda (la hoja ETA)
--   tr_materiales   material → unidades por estiba, familia y grupo (la hoja MAESTRO; PT o envase)
--   tr_zltic        la foto de HOY de la ZLTIC (se reemplaza entera con cada carga)
--   tr_zcr1         las entradas de portería (se acumulan; una fila repetida no entra dos veces)
--   tr_zexi         el stock del almacén de tránsito (AG40) por material, de HOY (se reemplaza con cada carga)
--   v_tr_zexi       el cruce ZEXI contra ZLTIC por material: lo que dice el stock, lo que suman los tránsitos y la diferencia
--   tr_tipos / tr_causales   las listas de novedad (tipo → causales), editables
--   tr_novedades    lo asignado a cada renglón (entrega + posición): sobrevive a que la ZLTIC se reemplace
--   v_tr_transitos  el cruce: cada renglón de la ZLTIC con su CD, ETA, arribo estimado, días en tránsito, A TIEMPO /
--                   ATRASADO, la entrada de portería (fecha y hora, por la factura), estibas y su novedad
--
-- Permisos: «Tránsitos» (/inventario/transitos) asigna novedades; «Cargar» (/inventario/transitos/cargar) sube los
-- archivos; «Maestro» (/inventario/transitos/maestro) cambia listas, centros y materiales. Quien manda, todo.
-- Se puede correr varias veces.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. PERMISOS
-- ---------------------------------------------------------------------
create or replace function public.tr_puede(p_pantalla text) returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce(public.manda(), false) or coalesce(public.mi_nivel_pantalla(p_pantalla), '') = 'editar' $$;
grant execute on function public.tr_puede(text) to authenticated;
create or replace function public.tr_ve() returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce(public.manda(), false)
         or coalesce(public.mi_nivel_pantalla('/inventario/transitos'), 'ninguno') <> 'ninguno'
         or coalesce(public.mi_nivel_pantalla('/inventario/transitos/cargar'), 'ninguno') <> 'ninguno'
         or coalesce(public.mi_nivel_pantalla('/inventario/transitos/maestro'), 'ninguno') <> 'ninguno' $$;
grant execute on function public.tr_ve() to authenticated;

-- ---------------------------------------------------------------------
-- 2. TABLAS
-- ---------------------------------------------------------------------
create table if not exists public.tr_centros (
  centro    text primary key,
  cd        text not null,
  eta_dias  integer not null check (eta_dias >= 0)
);
create table if not exists public.tr_materiales (
  material         text primary key,
  descripcion      text,
  unidades_estiba  numeric check (unidades_estiba is null or unidades_estiba > 0),
  familia          text,
  grupo            text
);
create table if not exists public.tr_cargas (
  id         uuid primary key default gen_random_uuid(),
  tipo       text not null check (tipo in ('zltic', 'zcr1', 'zexi')),
  archivo    text,
  filas      integer not null default 0,
  nuevas     integer not null default 0,
  creado_por uuid default auth.uid() references public.perfiles(id) on delete set null,
  creado_en  timestamptz not null default now()
);
alter table public.tr_cargas drop constraint if exists tr_cargas_tipo_check;
alter table public.tr_cargas add constraint tr_cargas_tipo_check check (tipo in ('zltic', 'zcr1', 'zexi'));
create table if not exists public.tr_zltic (
  id              bigserial primary key,
  material        text not null,
  descripcion     text,
  entrega         text not null,
  pos             text not null,
  fecha_sm        date,
  factura         text,
  destino         text,
  alm_origen      text,
  origen          text,
  lote            text,
  cantidad        numeric not null default 0,
  umb             text,
  pedido          text,
  alm_destino     text,
  centro_destino  text,
  placa           text,
  carga_id        uuid references public.tr_cargas(id) on delete set null
);
create index if not exists tr_zltic_factura on public.tr_zltic (factura);
create index if not exists tr_zltic_linea on public.tr_zltic (entrega, pos);
create table if not exists public.tr_zcr1 (
  id           bigserial primary key,
  placa        text,
  f_entrada    date,
  doc_exter    text,
  documento    text,
  caj_ent      numeric,
  f_salida     date,
  documento2   text,
  caj_sal      numeric,
  tv           text,
  no_entrada   text,
  no_salida    text,
  h_llegada    time,
  h_entrada    time,
  h_salida     time,
  supervisor   text,
  supervisor2  text,
  tde          text,
  llave        text generated always as (coalesce(no_entrada, '') || '|' || coalesce(documento, '') || '|' || coalesce(documento2, '') || '|' || coalesce(placa, '')) stored,
  carga_id     uuid references public.tr_cargas(id) on delete set null
);
create unique index if not exists tr_zcr1_llave on public.tr_zcr1 (llave);
create index if not exists tr_zcr1_documento on public.tr_zcr1 (documento);
create index if not exists tr_zcr1_documento2 on public.tr_zcr1 (documento2);
create table if not exists public.tr_zexi (
  id           bigserial primary key,
  material     text not null,
  descripcion  text,
  centro       text,
  almacen      text,
  libre        numeric not null default 0,
  control_cal  numeric not null default 0,
  bloqueado    numeric not null default 0,
  total        numeric not null default 0,
  umb          text,
  carga_id     uuid references public.tr_cargas(id) on delete set null
);
create index if not exists tr_zexi_material on public.tr_zexi (material);
create table if not exists public.tr_tipos (
  id      uuid primary key default gen_random_uuid(),
  nombre  text not null unique,
  orden   integer not null default 100,
  activo  boolean not null default true
);
create table if not exists public.tr_causales (
  id       uuid primary key default gen_random_uuid(),
  tipo_id  uuid not null references public.tr_tipos(id) on delete cascade,
  nombre   text not null,
  orden    integer not null default 100,
  activo   boolean not null default true,
  unique (tipo_id, nombre)
);
create table if not exists public.tr_novedades (
  entrega         text not null,
  pos             text not null,
  tipo_id         uuid not null references public.tr_tipos(id) on delete restrict,
  causal_id       uuid references public.tr_causales(id) on delete set null,
  observacion     text,
  factura         text,
  material        text,
  descripcion     text,
  actualizado_por uuid default auth.uid() references public.perfiles(id) on delete set null,
  actualizado_por_nombre text,
  actualizado_en  timestamptz not null default now(),
  primary key (entrega, pos)
);

-- ---------------------------------------------------------------------
-- 3. RLS: leen quienes tienen Tránsitos; escriben las funciones y el maestro
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['tr_centros','tr_materiales','tr_cargas','tr_zltic','tr_zcr1','tr_zexi','tr_tipos','tr_causales','tr_novedades'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_ver', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.tr_ve()))', t || '_ver', t);
  end loop;
  foreach t in array array['tr_centros','tr_materiales','tr_tipos','tr_causales'] loop
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_editar', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.tr_puede(''/inventario/transitos/maestro''))) with check ((select public.tr_puede(''/inventario/transitos/maestro'')))', t || '_editar', t);
  end loop;
end $$;
revoke insert, update, delete on public.tr_zltic, public.tr_zcr1, public.tr_zexi, public.tr_cargas, public.tr_novedades from authenticated;

-- ---------------------------------------------------------------------
-- 4. CARGAR
-- ---------------------------------------------------------------------
/* LA ZLTIC DE HOY REEMPLAZA LA DE AYER. Las novedades no se pierden: van por entrega + posición. */
create or replace function public.tr_cargar_zltic(p_filas jsonb, p_archivo text default null) returns integer
language plpgsql security definer set search_path = public
as $$
declare v_carga uuid; v_n integer;
begin
  if not public.tr_puede('/inventario/transitos/cargar') then raise exception 'Tu rol no puede cargar tránsitos (pantalla «Cargar», Roles).'; end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then raise exception 'El archivo no trae renglones.'; end if;
  insert into public.tr_cargas (tipo, archivo) values ('zltic', p_archivo) returning id into v_carga;
  delete from public.tr_zltic where true;
  insert into public.tr_zltic (material, descripcion, entrega, pos, fecha_sm, factura, destino, alm_origen, origen, lote, cantidad, umb, pedido, alm_destino, centro_destino, placa, carga_id)
  select btrim(f->>'material'), nullif(btrim(f->>'descripcion'), ''), btrim(f->>'entrega'), btrim(f->>'pos'), nullif(f->>'fecha_sm', '')::date,
         nullif(btrim(f->>'factura'), ''), nullif(btrim(f->>'destino'), ''), nullif(btrim(f->>'alm_origen'), ''), nullif(btrim(f->>'origen'), ''),
         nullif(btrim(f->>'lote'), ''), coalesce(nullif(f->>'cantidad', '')::numeric, 0), nullif(btrim(f->>'umb'), ''), nullif(btrim(f->>'pedido'), ''),
         nullif(btrim(f->>'alm_destino'), ''), nullif(btrim(f->>'centro_destino'), ''), nullif(btrim(f->>'placa'), ''), v_carga
    from jsonb_array_elements(p_filas) f
   where btrim(coalesce(f->>'material', '')) <> '' and btrim(coalesce(f->>'entrega', '')) <> '';
  get diagnostics v_n = row_count;
  update public.tr_cargas set filas = v_n, nuevas = v_n where id = v_carga;
  return v_n;
end $$;
revoke all on function public.tr_cargar_zltic(jsonb, text) from public, anon;
grant execute on function public.tr_cargar_zltic(jsonb, text) to authenticated;

/* LA ZCR1 SE ACUMULA: lo que ya estaba (misma entrada, documentos y placa) no entra otra vez.
   Un archivo grande se manda en tandas: la primera crea la carga y las siguientes la reusan (p_carga), así el historial
   muestra UNA carga por archivo. */
drop function if exists public.tr_cargar_zcr1(jsonb, text);
create or replace function public.tr_cargar_zcr1(p_filas jsonb, p_archivo text default null, p_carga uuid default null) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_carga uuid; v_total integer; v_n integer;
begin
  if not public.tr_puede('/inventario/transitos/cargar') then raise exception 'Tu rol no puede cargar tránsitos (pantalla «Cargar», Roles).'; end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then raise exception 'El archivo no trae renglones.'; end if;
  v_total := jsonb_array_length(p_filas);
  if p_carga is not null and exists (select 1 from public.tr_cargas where id = p_carga and tipo = 'zcr1' and creado_por = auth.uid()) then
    v_carga := p_carga;
  else
    insert into public.tr_cargas (tipo, archivo, filas, nuevas) values ('zcr1', p_archivo, 0, 0) returning id into v_carga;
  end if;
  insert into public.tr_zcr1 (placa, f_entrada, doc_exter, documento, caj_ent, f_salida, documento2, caj_sal, tv, no_entrada, no_salida, h_llegada, h_entrada, h_salida, supervisor, supervisor2, tde, carga_id)
  select nullif(btrim(f->>'placa'), ''), nullif(f->>'f_entrada', '')::date, nullif(btrim(f->>'doc_exter'), ''), nullif(btrim(f->>'documento'), ''),
         nullif(f->>'caj_ent', '')::numeric, nullif(f->>'f_salida', '')::date, nullif(btrim(f->>'documento2'), ''), nullif(f->>'caj_sal', '')::numeric,
         nullif(btrim(f->>'tv'), ''), nullif(btrim(f->>'no_entrada'), ''), nullif(btrim(f->>'no_salida'), ''),
         nullif(f->>'h_llegada', '')::time, nullif(f->>'h_entrada', '')::time, nullif(f->>'h_salida', '')::time,
         nullif(btrim(f->>'supervisor'), ''), nullif(btrim(f->>'supervisor2'), ''), nullif(btrim(f->>'tde'), ''), v_carga
    from jsonb_array_elements(p_filas) f
  on conflict (llave) do nothing;
  get diagnostics v_n = row_count;
  update public.tr_cargas set filas = filas + v_total, nuevas = nuevas + v_n where id = v_carga;
  return jsonb_build_object('filas', v_total, 'nuevas', v_n, 'carga', v_carga);
end $$;
revoke all on function public.tr_cargar_zcr1(jsonb, text, uuid) from public, anon;
grant execute on function public.tr_cargar_zcr1(jsonb, text, uuid) to authenticated;

/* LA ZEXI DE HOY REEMPLAZA LA DE AYER (el stock del almacén de tránsito, por material). */
create or replace function public.tr_cargar_zexi(p_filas jsonb, p_archivo text default null) returns integer
language plpgsql security definer set search_path = public
as $$
declare v_carga uuid; v_n integer;
begin
  if not public.tr_puede('/inventario/transitos/cargar') then raise exception 'Tu rol no puede cargar tránsitos (pantalla «Cargar», Roles).'; end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then raise exception 'El archivo no trae renglones.'; end if;
  insert into public.tr_cargas (tipo, archivo) values ('zexi', p_archivo) returning id into v_carga;
  delete from public.tr_zexi where true;
  insert into public.tr_zexi (material, descripcion, centro, almacen, libre, control_cal, bloqueado, total, umb, carga_id)
  select btrim(f->>'material'), nullif(btrim(f->>'descripcion'), ''), nullif(btrim(f->>'centro'), ''), nullif(btrim(f->>'almacen'), ''),
         coalesce(nullif(f->>'libre', '')::numeric, 0), coalesce(nullif(f->>'control_cal', '')::numeric, 0), coalesce(nullif(f->>'bloqueado', '')::numeric, 0),
         coalesce(nullif(f->>'total', '')::numeric, 0), nullif(btrim(f->>'umb'), ''), v_carga
    from jsonb_array_elements(p_filas) f
   where btrim(coalesce(f->>'material', '')) <> '';
  get diagnostics v_n = row_count;
  update public.tr_cargas set filas = v_n, nuevas = v_n where id = v_carga;
  return v_n;
end $$;
revoke all on function public.tr_cargar_zexi(jsonb, text) from public, anon;
grant execute on function public.tr_cargar_zexi(jsonb, text) to authenticated;

-- ---------------------------------------------------------------------
-- 5. ASIGNAR LA NOVEDAD A VARIOS RENGLONES A LA VEZ
--    p_lineas = [{entrega, pos}, …]. Lo mismo para todos: tipo (obligatorio), causal y observación.
-- ---------------------------------------------------------------------
create or replace function public.tr_asignar(p_lineas jsonb, p_tipo uuid, p_causal uuid default null, p_observacion text default null) returns integer
language plpgsql security definer set search_path = public
as $$
declare v_n integer; v_quien text;
begin
  if not public.tr_puede('/inventario/transitos') then raise exception 'Tu rol no puede asignar novedades de tránsito.'; end if;
  if p_tipo is null or not exists (select 1 from public.tr_tipos where id = p_tipo) then raise exception 'Escoge el tipo de novedad.'; end if;
  if p_causal is not null and not exists (select 1 from public.tr_causales where id = p_causal and tipo_id = p_tipo) then raise exception 'Esa causal no es de ese tipo de novedad.'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'Escoge al menos un renglón.'; end if;
  select coalesce(nullif(btrim(nombre), ''), usuario) into v_quien from public.perfiles where id = auth.uid();
  insert into public.tr_novedades (entrega, pos, tipo_id, causal_id, observacion, factura, material, descripcion, actualizado_por, actualizado_por_nombre, actualizado_en)
  select l.e, l.p, p_tipo, p_causal, nullif(btrim(coalesce(p_observacion, '')), ''), z.factura, z.material, z.descripcion, auth.uid(), v_quien, now()
    from (select distinct x->>'entrega' as e, x->>'pos' as p from jsonb_array_elements(p_lineas) x
           where btrim(coalesce(x->>'entrega', '')) <> '') l
    left join lateral (select factura, material, descripcion from public.tr_zltic where entrega = l.e and pos = l.p limit 1) z on true
  on conflict (entrega, pos) do update
    set tipo_id = excluded.tipo_id, causal_id = excluded.causal_id, observacion = excluded.observacion,
        factura = coalesce(excluded.factura, tr_novedades.factura), material = coalesce(excluded.material, tr_novedades.material),
        descripcion = coalesce(excluded.descripcion, tr_novedades.descripcion),
        actualizado_por = excluded.actualizado_por, actualizado_por_nombre = excluded.actualizado_por_nombre, actualizado_en = now();
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.tr_asignar(jsonb, uuid, uuid, text) from public, anon;
grant execute on function public.tr_asignar(jsonb, uuid, uuid, text) to authenticated;

create or replace function public.tr_quitar(p_lineas jsonb) returns integer
language plpgsql security definer set search_path = public
as $$
declare v_n integer;
begin
  if not public.tr_puede('/inventario/transitos') then raise exception 'Tu rol no puede quitar novedades de tránsito.'; end if;
  delete from public.tr_novedades n using jsonb_array_elements(p_lineas) l where n.entrega = l->>'entrega' and n.pos = l->>'pos';
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.tr_quitar(jsonb) from public, anon;
grant execute on function public.tr_quitar(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 6. EL CRUCE
-- ---------------------------------------------------------------------
drop view if exists public.v_tr_transitos;
create view public.v_tr_transitos with (security_invoker = true) as
with h as (select (now() at time zone 'America/Bogota')::date as hoy)
select z.id, z.material, z.descripcion, z.entrega, z.pos, z.fecha_sm, z.factura, z.destino, z.alm_origen, z.origen, z.lote, z.cantidad, z.umb,
       z.pedido, z.alm_destino, z.centro_destino, z.placa,
       c.cd, c.eta_dias,
       case when c.eta_dias is not null then z.fecha_sm + c.eta_dias end as arribo,
       h.hoy - z.fecha_sm as dias_transito,
       e.f_entrada, e.h_entrada, e.placa as placa_entrada, s.f_salida,
       case when c.eta_dias is null or z.fecha_sm is null then 'SIN ETA'
            when z.fecha_sm + c.eta_dias >= h.hoy then 'A TIEMPO' else 'ATRASADO' end as estado,
       m.grupo, m.familia,
       case when m.unidades_estiba > 0 then round(z.cantidad / m.unidades_estiba, 2) end as estibas,
       n.tipo_id, t.nombre as tipo, n.causal_id, ca.nombre as causal, n.observacion, n.actualizado_por_nombre, n.actualizado_en
  from public.tr_zltic z
  cross join h
  left join public.tr_centros c on c.centro = z.alm_origen
  left join public.tr_materiales m on m.material = z.material
  left join lateral (select x.f_entrada, x.h_entrada, x.placa from public.tr_zcr1 x where x.documento = z.factura order by x.f_entrada, x.h_entrada limit 1) e on true
  left join lateral (select x.f_salida from public.tr_zcr1 x where x.documento2 = z.factura order by x.f_salida limit 1) s on true
  left join public.tr_novedades n on n.entrega = z.entrega and n.pos = z.pos
  left join public.tr_tipos t on t.id = n.tipo_id
  left join public.tr_causales ca on ca.id = n.causal_id;
grant select on public.v_tr_transitos to authenticated;

/* LO QUE SE AGREGA A MANO EN EL CRUCE ZEXI (el «toolbox»): un SKU con su cantidad que suma al tránsito (ZLTIC) o al
   stock del almacén de tránsito (ZEXI). Sirve para lo que se sabe y SAP todavía no muestra. No se borra al cargar la
   ZLTIC o la ZEXI nuevas: se quita a mano cuando ya no hace falta. */
create table if not exists public.tr_manual (
  id                uuid primary key default gen_random_uuid(),
  material          text not null,
  descripcion       text,
  cantidad          numeric not null check (cantidad <> 0),
  lado              text not null default 'zltic' check (lado in ('zltic', 'zexi')),
  observacion       text,
  creado_por        uuid default auth.uid() references public.perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en         timestamptz not null default now()
);
create index if not exists tr_manual_material on public.tr_manual (material);

create or replace function public.tr_manual_quien() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.creado_por := auth.uid();
  select coalesce(nullif(btrim(nombre), ''), usuario) into new.creado_por_nombre from public.perfiles where id = auth.uid();
  new.material := btrim(new.material);
  return new;
end $$;
drop trigger if exists tr_manual_quien on public.tr_manual;
create trigger tr_manual_quien before insert on public.tr_manual for each row execute function public.tr_manual_quien();

alter table public.tr_manual enable row level security;
grant select, insert, delete on public.tr_manual to authenticated;
drop policy if exists tr_manual_ver on public.tr_manual;
create policy tr_manual_ver on public.tr_manual for select to authenticated using ((select public.tr_ve()));
drop policy if exists tr_manual_poner on public.tr_manual;
create policy tr_manual_poner on public.tr_manual for insert to authenticated with check ((select public.tr_puede('/inventario/transitos/zexi')));
drop policy if exists tr_manual_quitar on public.tr_manual;
create policy tr_manual_quitar on public.tr_manual for delete to authenticated using ((select public.tr_puede('/inventario/transitos/zexi')));

/* ZEXI CONTRA ZLTIC, POR MATERIAL: el stock del almacén de tránsito debe ser lo mismo que suman los renglones en
   tránsito. Diferencia = ZEXI − ZLTIC (positiva: SAP tiene stock en tránsito que la ZLTIC no explica). Lo agregado a
   mano (tr_manual) suma a su lado y se ve aparte en manual_zexi / manual_zltic. */
drop view if exists public.v_tr_zexi;
create view public.v_tr_zexi with (security_invoker = true) as
with e as (
  select material, max(descripcion) as descripcion, max(centro) as centro, max(almacen) as almacen, max(umb) as umb,
         sum(libre) as libre, sum(control_cal) as control_cal, sum(bloqueado) as bloqueado, sum(total) as total
    from public.tr_zexi group by material
), z as (
  select material, max(descripcion) as descripcion, max(umb) as umb, sum(cantidad) as transitos, count(*) as renglones,
         count(distinct factura) as facturas
    from public.tr_zltic group by material
), m as (
  select material, max(descripcion) as descripcion,
         sum(cantidad) filter (where lado = 'zexi') as mz, sum(cantidad) filter (where lado = 'zltic') as ml, count(*) as manuales
    from public.tr_manual group by material
), k as (
  select material from e union select material from z union select material from m
)
select k.material,
       coalesce(e.descripcion, z.descripcion, m.descripcion, mt.descripcion) as descripcion,
       e.centro, e.almacen, coalesce(e.umb, z.umb) as umb,
       coalesce(e.libre, 0) as libre, coalesce(e.control_cal, 0) as control_cal, coalesce(e.bloqueado, 0) as bloqueado,
       coalesce(e.total, 0) + coalesce(m.mz, 0) as zexi,
       coalesce(z.transitos, 0) + coalesce(m.ml, 0) as transitos,
       coalesce(z.renglones, 0) as renglones, coalesce(z.facturas, 0) as facturas,
       coalesce(m.mz, 0) as manual_zexi, coalesce(m.ml, 0) as manual_zltic, coalesce(m.manuales, 0) as manuales,
       (coalesce(e.total, 0) + coalesce(m.mz, 0)) - (coalesce(z.transitos, 0) + coalesce(m.ml, 0)) as diferencia,
       case when e.material is null and m.mz is null then 'SOLO ZLTIC'
            when z.material is null and m.ml is null then 'SOLO ZEXI'
            when coalesce(e.total, 0) + coalesce(m.mz, 0) = coalesce(z.transitos, 0) + coalesce(m.ml, 0) then 'CUADRA'
            else 'DIFERENCIA' end as estado,
       mt.grupo, mt.familia
  from k
  left join e on e.material = k.material
  left join z on z.material = k.material
  left join m on m.material = k.material
  left join public.tr_materiales mt on mt.material = k.material;
grant select on public.v_tr_zexi to authenticated;

-- ---------------------------------------------------------------------
-- 7. LO DE ARRANQUE (de las hojas ETA y MAESTRO del archivo de tránsitos; se cambia en «Maestro»)
-- ---------------------------------------------------------------------
insert into public.tr_centros (centro, cd, eta_dias) values
  ('AG01', 'Barranquilla', 1),
  ('AG03', 'Santa Marta', 2),
  ('AG04', 'Valledupar', 2),
  ('AG05', 'Corozal', 2),
  ('AV01', 'Yumbo', 4),
  ('AV02', 'Bucaramanga', 3),
  ('AV03', 'Barranquilla', 1),
  ('AV04', 'Tibasosa', 4),
  ('AV05', 'Itagüí', 4),
  ('AV06', 'Tocancipá', 4),
  ('AV10', 'Turbaco', 2),
  ('AV11', 'Santa Marta', 2),
  ('AV12', 'Valledupar', 2),
  ('AV13', 'Corozal', 2),
  ('AV16', 'PEREIRA', 4),
  ('AV18', 'NEIVA', 4),
  ('AV19', 'VILLAVICENCIO', 3),
  ('AV20', 'Cúcuta', 4),
  ('AV23', 'Bga Girón', 4),
  ('AV25', 'HONDA', 1),
  ('AV26', 'Autosur', 4),
  ('AV29', 'San Andrés', 30),
  ('AV30', 'Riohacha', 2),
  ('AV31', 'Bosconia', 2),
  ('AV32', 'Magangué', 2),
  ('AV33', 'Aguachica', 2),
  ('AV35', 'San Gil', 5),
  ('AV36', 'Fonseca', 2),
  ('AV37', 'Barrancabermeja', 4),
  ('AV38', 'Curumaní', 2),
  ('AV39', 'Montería', 2),
  ('AV40', 'Caucasia', 4),
  ('AV41', 'Apartadó', 4),
  ('AV48', 'KACartagena', 2),
  ('AV49', 'Barranquilla 2', 2),
  ('AV50', 'Funza', 4),
  ('AV55', 'Girardota', 4),
  ('AV74', 'Arenosa', 1),
  ('AV76', 'Galapa', 1),
  ('AV77', 'FORJANDES', 4),
  ('BA02', 'Bucaramanga', 4),
  ('BA04', 'Tibasosa', 4),
  ('BA10', 'Cúcuta', 4),
  ('BA20', 'FABRICA DE TAPAS', 4),
  ('BA26', 'Tocancipá', 4),
  ('BA27', 'Cerveceria Tocancipá', 4),
  ('BA28', 'ATLANTICO', 2),
  ('BA35', 'Santa Marta FERREO', 2),
  ('CV01', 'Yumbo', 4),
  ('IG01', 'INDUGRAL', 4),
  ('MC04', 'CARTAGENA', 10),
  ('UN01', 'Itagüí', 4),
  ('UN02', 'Montería', 2),
  ('UN03', 'Honda - Unión', 4),
  ('UN05', 'Caucasia', 4),
  ('UN06', 'Apartadó', 4),
  ('UN07', 'Rionegro', 4),
  ('UN14', 'Cartagena Unión', 4)
on conflict (centro) do nothing;

insert into public.tr_materiales (material, descripcion, unidades_estiba, familia, grupo) values
  ('26', 'Aguila Brr 50L X 1', 450.0, 'Barril', 'PT'),
  ('27', 'Pilsen Brr 50L X 1', 450.0, 'Barril', 'PT'),
  ('31', 'Club Col Brr 30L X 1', 270.0, 'Barril', 'PT'),
  ('1262', 'Peroni  Tw 330cc X 24', 1800.0, 'Tw', 'PT'),
  ('1413', 'Costeña Lta 330cc X 6', 2880.0, 'Lata', 'PT'),
  ('1416', 'Costeña Lta 330cc X 24', 2880.0, 'Lata', 'PT'),
  ('1421', 'Cola&Pola Lt 330cc X 24', 2880.0, 'Lata', 'PT'),
  ('1428', 'Poker Lta 330cc X 6', 2880.0, 'Lata', 'PT'),
  ('1431', 'Poker Lta 330ccX 24', 2880.0, 'Lata', 'PT'),
  ('2154', 'Aguila TW 330cc X 24', 1800.0, 'Tw', 'PT'),
  ('2157', 'Aguila Lig TW 330cc X 24', 1800.0, 'Tw', 'PT'),
  ('2160', 'Aguila Lig R 330cc X 30', 1350.0, 'Ret', 'PT'),
  ('2169', 'Aguila Lig Lta N 330ccX12', 2880.0, 'Lata', 'PT'),
  ('2170', 'Aguila Lig LtaN 330ccX24', 2880.0, 'Lata', 'PT'),
  ('2171', 'Aguila Lig LtaN 330ccX6', 2880.0, 'Lata', 'PT'),
  ('2173', 'Aguila Lta N 330cc X 24', 2880.0, 'Lata', 'PT'),
  ('2174', 'Aguila Lta N 330cc X 6', 2880.0, 'Lata', 'PT'),
  ('2182', 'Pony Malta R 330cc X 30', 1350.0, 'Ret', 'PT'),
  ('2183', 'Pony Malta R 225cc X 38', 2052.0, 'Ret', 'PT'),
  ('2206', 'Pony Malta LtaN 330ccX24', 2880.0, 'Lata', 'PT'),
  ('2208', 'Pony Malta Lt N 330ccX6', 2880.0, 'Lata', 'PT'),
  ('2222', 'Pony Malta Pet 330cc X 24', 2304.0, 'Pet', 'PT'),
  ('2223', 'Pony Malta Pet 330cc X 6', 2304.0, 'Pet', 'PT'),
  ('2224', 'Pony Malta Pet 1.5LX 6', 528.0, 'Pet', 'PT'),
  ('2226', 'Aguila EXP TW 330 mls X 24 CC/CE USA', 1800.0, 'Tw', 'PT'),
  ('2227', 'Aguila EXP TW 330 mls X 24 CD/CE USA', 1800.0, 'Tw', 'PT'),
  ('2228', 'Aguila EXP BNR 330cc X 30 USA', 1350.0, 'Tw', 'PT'),
  ('2298', 'Redds Cold R 330cc X 30', 1350.0, 'Ret', 'PT'),
  ('2302', 'Redds Cold TW 250cc X 24', 1800.0, 'Tw', 'PT'),
  ('2511', 'Cola&Pola RN 330cc X 30', 1350.0, 'Ret', 'PT'),
  ('2512', 'Poker R 330cc X 30', 1350.0, 'Ret', 'PT'),
  ('2558', 'Pony Mlta Pet 1.5LX2 Agr', 324.0, 'Pet', 'PT'),
  ('2559', 'Peroni TW 330cc X 6', 1800.0, 'Tw', 'PT'),
  ('2634', 'Pilsen R 330cc X 30', 1350.0, 'Ret', 'PT'),
  ('2637', 'Pilsen Tw 330cc X 24', 1800.0, 'Tw', 'PT'),
  ('2640', 'Pilsen LtaN 330cc X 24', 2880.0, 'Lata', 'PT'),
  ('2641', 'Pilsen LtaN 330cc  X  6', 2880.0, 'Lata', 'PT'),
  ('2729', 'Pony Malta Exp Lta 330Ccx24', 2880.0, 'Lata', 'PT'),
  ('2759', 'Pony Malta Pet 200cc X 6', 3072.0, 'Pet', 'PT'),
  ('2772', 'Pony Malta R 330ccX30 Pro', 1350.0, 'Ret', 'PT'),
  ('2776', 'Pony Mlta Pet 330ccX6 Pro', 2304.0, 'Pet', 'PT'),
  ('2882', 'Cola&Pola Pet 1.5L X 6', 600.0, 'Pet', 'PT'),
  ('2912', 'Pony Malta EXP BNR 330cc X 30 USA - Prod', 1350.0, 'Tw', 'PT'),
  ('2976', 'Cola&Pola Lt 330cc X 6', 2880.0, 'Lata', 'PT'),
  ('2986', 'Aguila R 330cc X 30 Pro', 1350.0, 'Ret', 'PT'),
  ('2999', 'Redds Cold TW 250X6', 1800.0, 'Tw', 'PT'),
  ('3059', 'Aguila R 330Cc X 30 Evt', 1350.0, 'Tw', 'PT'),
  ('3128', 'Aguila RN 330cc X 30', 1350.0, 'Ret', 'PT'),
  ('3130', 'Aguila RN 225cc X 38', 2052.0, 'Ret', 'PT'),
  ('3162', 'Poker Lig R 330cc X 30', 1350.0, 'Ret', 'PT'),
  ('3198', 'Costeña RN 350 X 30', 1350.0, 'Ret', 'PT'),
  ('3203', 'Redds Cold Lt 269cc X 24', 3120.0, 'Lata', 'PT'),
  ('3221', 'Aguila TW 330cc X 6 Lna', 1800.0, 'Tw', 'PT'),
  ('3222', 'Aguila Lig TW 330X6 Lna', 1800.0, 'Tw', 'PT'),
  ('3228', 'Redds Cold Lt 269X6', 3600.0, 'Lata', 'PT'),
  ('3229', 'Aguila Lta 330ccX 12 Lna', 2880.0, 'Lata', 'PT'),
  ('3232', 'Poker Lta 330X12 Lna', 2880.0, 'Lata', 'PT'),
  ('3260', 'Grolsch PL NR 330cc X 24', 1800.0, 'Tw', 'PT'),
  ('3261', 'Grolsch PL NR 450cc X 20', 1100.0, 'Tw', 'PT'),
  ('3262', 'GROLSCH PL Lta 330ccX 24', 2880.0, 'Lata', 'PT'),
  ('3345', 'Pilsen Tw 330 X 6 Lna', 1800.0, 'Tw', 'PT'),
  ('3479', 'Pony Malta EXP TW 330cc X 24 ESP', 5760.0, 'Tw', 'PT'),
  ('3485', 'Pony Malta EXP BNR 330cc X 30 ESP', 1350.0, 'Tw', 'PT'),
  ('3529', 'Pony Malta Pet 200X6 Pro', 2940.0, 'Pet', 'PT'),
  ('3583', 'Aguila R 750cc X 16', 576.0, 'Ret', 'PT'),
  ('3617', 'Costeñita R 175cc X 38', 2052.0, 'Ret', 'PT'),
  ('3647', 'Aguila Lig R 330 X 30 Pro', 1350.0, 'Ret', 'PT'),
  ('3656', 'Aguila Lta 269cc X 24', 3120.0, 'Lata', 'PT'),
  ('3658', 'Pilsen R 750cc X 16', 576.0, 'Ret', 'PT'),
  ('3659', 'Poker R 750cc X 16', 576.0, 'Ret', 'PT'),
  ('3664', 'Aguila Lig R 750cc X 16', 576.0, 'Ret', 'PT'),
  ('3669', 'Club Col Exp Tw 330Cc X 24 Esp', 1800.0, 'Tw', 'PT'),
  ('3751', 'Club Col R 330cc X 30 N', 1350.0, 'Ret', 'PT'),
  ('3753', 'Club Col Tw 330cc X 24 N', 1800.0, 'Tw', 'PT'),
  ('3756', 'Club Col RJ Tw 330ccX24 N', 1800.0, 'Tw', 'PT'),
  ('3758', 'Club Col NG Tw 330cc X 24 N', 1800.0, 'Tw', 'PT'),
  ('3759', 'Club Col RJ R 330cc X 30 N', 1350.0, 'Ret', 'PT'),
  ('3760', 'Club Col NG R 330cc X 30 N', 1350.0, 'Ret', 'PT'),
  ('3787', 'Club Col TW 330ccX6 N', 1440.0, 'Tw', 'PT'),
  ('3788', 'Club Col RJ TW 330X6 N', 1560.0, 'Tw', 'PT'),
  ('3789', 'Club Col NG Tw 330ccX6 N', 1560.0, 'Tw', 'PT'),
  ('3803', 'Aguila Lig Lta 330Ccx6 Pro', 2880.0, 'Lata', 'PT'),
  ('3810', 'Pony Malta Pet 200ccX30', 3840.0, 'Pet', 'PT'),
  ('3819', 'Pony Malta EXP TW 330ccX6 USA', 2880.0, 'Tw', 'PT'),
  ('3829', 'Pony Malta EXP Lta 330ccX24 ESP', 2880.0, 'Lata', 'PT'),
  ('3864', 'Pony Malta Pet 330Ccx24 Evt', 2304.0, 'Pet', 'PT'),
  ('3867', 'Aguila Lig Lta 330Ccx24 Evt', 2880.0, 'Lata', 'PT'),
  ('3878', 'Aguila Lig Lta 330Ccx6 Evt', 2880.0, 'Lata', 'PT'),
  ('3888', 'Aguila Exp Tw 330Ccx24 Suecia', 1800.0, 'Tw', 'PT'),
  ('4477', 'AGUILA LIG LTA 269CCX24', 3120.0, 'Lata', 'PT'),
  ('5049', 'Pony Malta EXP TW 330cc X 30 PAN - Prod', 1350.0, 'Tw', 'PT'),
  ('5050', 'Pony Malta EXP TW 330ccX6 PAN', 2880.0, 'Tw', 'PT'),
  ('5119', 'Aguila Cero R 330cc X 30', 1350.0, 'Ret', 'PT'),
  ('5120', 'Aguila Cero TW 330cc X 24', 1800.0, 'Tw', 'PT'),
  ('5121', 'Aguila Cero Lta 330cc X 24', 2880.0, 'Lata', 'PT'),
  ('5150', 'Poker Lta 473cc X 6', 2016.0, 'Lata', 'PT'),
  ('5250', 'Club Col Lta 330cc X 24 N', 2880.0, 'Lata', 'PT'),
  ('5251', 'Club Col Lta 330cc X 12 N', 2880.0, 'Lata', 'PT'),
  ('5252', 'Club Col Lta 330X6 N', 2880.0, 'Lata', 'PT'),
  ('5253', 'Club Col RJ Lta 330ccX 24 N', 2880.0, 'Lata', 'PT'),
  ('5254', 'Club Col RJ Lta 330X12 N', 2880.0, 'Lata', 'PT'),
  ('5255', 'Club Col RJ Lta 330X6 N', 2880.0, 'Lata', 'PT'),
  ('5256', 'Club Col NG Lta 330X24 N', 2880.0, 'Lata', 'PT'),
  ('5257', 'Club Col NG Lta 330ccX6 N', 2880.0, 'Lata', 'PT'),
  ('5268', 'Poker Lta 473ccX 18', 1620.0, 'Lata', 'PT'),
  ('5409', 'Club Col RJ Tw 330X 24 KRAFT N', 1800.0, 'Tw', 'PT'),
  ('5410', 'CLUB COL TW 330CCX24 KRAFT N', 1800.0, 'Tw', 'PT'),
  ('5505', 'Aguila Cero Lta 330cc X 6', 2880.0, 'Lata', 'PT'),
  ('5506', 'Aguila Cero TW 330cc X 6', 1560.0, 'Tw', 'PT'),
  ('5507', 'Aguila Lig Lta 330Ccx24 Pro', 2880.0, 'Lata', 'PT'),
  ('5541', 'Club Col RE Tw 900cc x 6', 396.0, 'Tw', 'PT'),
  ('5623', 'Club Col R 330Cc X 30 Okf', 1350.0, 'Ret', 'PT'),
  ('5624', 'CLUB COL LTA 330CCX24 OKF', 2880.0, 'Lata', 'PT'),
  ('5626', 'Club Col Brr 30L X 1 Okf', 270.0, 'Barril', 'PT'),
  ('5630', 'Aguila Lta 473cc X 6', 2016.0, 'Lata', 'PT'),
  ('5632', 'Aguila Lig Lta 473ccX6', 1890.0, 'Lata', 'PT'),
  ('5726', 'Aguila Lig R 330 X 30 Pro2', 1350.0, 'Tw', 'PT'),
  ('5729', 'Club Col Rj Lta 330 X 9', 1440.0, 'Lata', 'PT'),
  ('5733', 'Club Col Ng Lta 330X9', 1440.0, 'Lata', 'PT'),
  ('5739', 'Aguila Cero R 330Cc X 30 Pro', 1350.0, 'Ret', 'PT'),
  ('5768', 'Aguila Lig R 175cc X 38', 2052.0, 'Ret', 'PT'),
  ('5904', 'Aguila Lta 473cc X 18', 1890.0, 'Lata', 'PT'),
  ('5905', 'Aguila Lig Lta 473ccX18', 1890.0, 'Lata', 'PT'),
  ('6121', 'Redds App Tw 250cc X 24', 1800.0, 'Tw', 'PT'),
  ('6122', 'Redds App Lta 269cc X 24', 3120.0, 'Lata', 'PT'),
  ('6718', 'Club Col Nr 330Cc X 24 Exp Ci', 1800.0, 'Tw', 'PT'),
  ('6860', 'Club Col Lta 330Cc X 9 Navidad Agr', 1440.0, 'Lata', 'PT'),
  ('6861', 'Club Col Ng Ltaa 330Cc X 9 Navidad Agr', 1440.0, 'Lata', 'PT'),
  ('6862', 'Club Col Rj Lta 330Cc X 9 Navidad Agr', 1440.0, 'Lata', 'PT'),
  ('7078', 'Pony Malta Pet 1.0L X 15', 780.0, 'Pet', 'PT'),
  ('7089', 'Aguila Lig Exp Nr 330Cc X 24 Aruba', 1800.0, 'Tw', 'PT'),
  ('7167', 'Poker R 330Cc X 30 Dda', 1350.0, 'Ret', 'PT'),
  ('7218', 'Cola&Pola RJ LT 330cc X 6', 2880.0, 'Lata', 'PT'),
  ('7326', 'Club Col Tw 330Cc X 10 Ka', 1050.0, 'Tw', 'PT'),
  ('7410', 'Club Col Lta 330Cc X 6 Okf', 2880.0, 'Lata', 'PT'),
  ('7450', 'Redds App Lta 269Cc X 4 Ka', 2808.0, 'Lata', 'PT'),
  ('7474', 'Club Col TG R 330cc X 30', 1350.0, 'Ret', 'PT'),
  ('7475', 'CLUB COL TG NR 330CC X 6', 1800.0, 'Tw', 'PT'),
  ('7476', 'Club Col TG Nr 330cc X 24', 1800.0, 'Tw', 'PT'),
  ('7487', 'CLUB COL LTA 269CC X 24', 3120.0, 'Lata', 'PT'),
  ('7575', 'Coronita Extra Tw 207cc 4PX6U', 2304.0, 'Tw', 'PT'),
  ('7576', 'Corona Extra Tw 355cc 4PX6U', 1440.0, 'Tw', 'PT'),
  ('7577', 'Corona Extra Tw 710cc X 12', 720.0, 'Tw', 'PT'),
  ('7579', 'Budweiser Tw 355cc 4PX6U', 1440.0, 'Tw', 'PT'),
  ('7581', 'Stella Artois Tw 330cc 4PX6U', 1728.0, 'Tw', 'PT'),
  ('7584', 'Aguila Lig Lta 269Cc X 6', 3600.0, 'Lata', 'PT'),
  ('7586', 'Negra Modelo Tw 355Cc 4Px6U', 1296.0, 'Tw', 'PT'),
  ('7593', 'BBC Bacata Blanca Nr330ccX24', 1440.0, 'Tw', 'PT'),
  ('7594', 'BBC Bacata Blanca Nr330ccX4', 1440.0, 'Tw', 'PT'),
  ('7595', 'BBC Lager Nr330ccX24', 1440.0, 'Tw', 'PT'),
  ('7596', 'BBC Lager Nr330ccX6', 1440.0, 'Tw', 'PT'),
  ('7597', 'BBC Lager Nr330Ccx12', 1440.0, 'Tw', 'PT'),
  ('7598', 'BBC Cajica Miel Nr330ccX24', 1440.0, 'Tw', 'PT'),
  ('7599', 'BBC Cajica Miel Nr330ccX4', 1440.0, 'Tw', 'PT'),
  ('7600', 'BBC Candelaria Clasic Nr 330x24', 1440.0, 'Tw', 'PT'),
  ('7601', 'BBC Candelaria Clasic Nr 330x4 Four PK', 1440.0, 'Tw', 'PT'),
  ('7602', 'BBC Chapinero Porter Nr 330x24', 1440.0, 'Tw', 'PT'),
  ('7603', 'BBC Chapinero Porter Nr 330x4 Four PK', 1440.0, 'Tw', 'PT'),
  ('7604', 'BBC Monserrate Rj Nr330ccX24', 1440.0, 'Tw', 'PT'),
  ('7605', 'BBC Monserrate Rj Nr330ccX4', 1440.0, 'Tw', 'PT'),
  ('7606', 'BBC Zanahoria Nr330Ccx24', 1440.0, 'Tw', 'PT'),
  ('7607', 'BBC Aguinaldo Mix Nr330Ccx6', 2160.0, 'Tw', 'PT'),
  ('7608', 'PATAGONIA BOHEMIA NR 355CC X 12', 1440.0, 'Tw', 'PT'),
  ('7609', 'Budweiser Lta 295cc X 12', 2592.0, 'Lata', 'PT'),
  ('7611', 'Stella Artois Tw 330 X 6', 1560.0, 'Tw', 'PT'),
  ('7612', 'Modelo Especial Tw 355cc 4PX6U', 1296.0, 'Tw', 'PT'),
  ('7613', 'Coronita Extra Tw 207cc X 6', 2304.0, 'Tw', 'PT'),
  ('7614', 'Corona Extra Tw 355cc X 6', 1440.0, 'Tw', 'PT'),
  ('7617', 'Budweiser Tw 355cc X 6', 1440.0, 'Tw', 'PT'),
  ('7659', 'Corona Extra Nr 355cc X12Pricesmart', 1440.0, 'Tw', 'PT'),
  ('7660', 'BBC SEPTIMAZO IPA NR330CCX4', 1440.0, 'Tw', 'PT'),
  ('7674', 'Budweiser Lta 295cc 2PX12U', 2592.0, 'Lata', 'PT'),
  ('7675', 'BBC Septimazo Ipa Nr330Ccx24', 1440.0, 'Tw', 'PT'),
  ('7676', 'BBC Monserrate Rj Nr330Ccx12', 1440.0, 'Tw', 'PT'),
  ('7686', 'Poker Lta 330Cc X 10 Agr', 1600.0, 'Lata', 'PT'),
  ('7692', 'Pony Malta Pet 1.0LX2 + PlusPet200 Gtis', 104.0, 'Pet', 'PT'),
  ('7760', 'Corona Extra Tw 355cc X 6 Cubeta', 720.0, 'Tw', 'PT'),
  ('7780', 'BBC LAGER BRR 30L x 1', 480.0, 'Barril', 'PT'),
  ('7781', 'BBC Bacata Blanca Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7782', 'BBC Bacata Blanca Brr 30L x 1', 270.0, 'Barril', 'PT'),
  ('7783', 'BBC Lager Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7790', 'BBC CAJICA MIEL BRR 30L X 1', 480.0, 'Barril', 'PT'),
  ('7797', 'BBC Chia Weiss Brr 30L X 1', 480.0, 'Barril', 'PT'),
  ('7804', 'BBC Cajica Miel Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7805', 'BBC Candelaria Clasica Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7806', 'BBC Candelaria Clásica Brr 30L X 1', 480.0, 'Barril', 'PT'),
  ('7807', 'BBC CHAPINERO PORTER BRR 30L X 1', 270.0, 'Barril', 'PT'),
  ('7814', 'BBC Chapinero Porter Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7815', 'BBC Chia Weiss Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7832', 'BBC Don Rufino Brr 30L X 1', 480.0, 'Barril', 'PT'),
  ('7833', 'BBC Don Rufino Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7836', 'BBC MONSERRATE ROJA BRR 30L x 1', 480.0, 'Barril', 'PT'),
  ('7838', 'BBC Monserrate Roja Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7839', 'BBC Policarpa Fte Brr 30L X 1', 480.0, 'Barril', 'PT'),
  ('7840', 'BBC Policarpa Fte Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7857', 'BBC SEPTIMAZO IPA BRR 30L x 1', 270.0, 'Barril', 'PT'),
  ('7858', 'BBC Septimazo Ipa Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7859', 'BBC Triqui Tri Brr 30L X 1', 480.0, 'Barril', 'PT'),
  ('7861', 'BBC Tutaina Brr 30L X 1', 480.0, 'Barril', 'PT'),
  ('7872', 'Bahia Lig R 225Cc X 38', 2052.0, 'Ret', 'PT'),
  ('7883', 'BBC Usaquen Stout Brr 30L X 1', 480.0, 'Barril', 'PT'),
  ('7884', 'BBC Usaquen Stout Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7887', 'BBC Zipaquira Aba Brr 30L X 1', 480.0, 'Barril', 'PT'),
  ('7888', 'BBC Zipaquira Aba Brr 58L X 1', 928.0, 'Barril', 'PT'),
  ('7897', 'BBC Bacata Blanca Nr330Ccx12', 1440.0, 'Tw', 'PT'),
  ('7898', 'BBC Cajica Miel Nr330Ccx12', 1440.0, 'Tw', 'PT'),
  ('7899', 'BBC Zanahoria Nr330Ccx12', 1440.0, 'Tw', 'PT'),
  ('7900', 'BBC Septimazo Ipa Nr330Ccx12', 1440.0, 'Tw', 'PT'),
  ('7902', 'BBC Chapinero Porter Nr330Ccx12', 1440.0, 'Tw', 'PT'),
  ('7903', 'BBC Candelaria Clasica Nr330Ccx12', 1440.0, 'Tw', 'PT'),
  ('7926', 'Grolsch PL TW 450cc X 5 KA Agr', 600.0, 'Tw', 'PT'),
  ('7951', 'Aguila Lig Lta 330Ccx8 Tat', null, 'Lata', 'PT'),
  ('7952', 'Aguila Lig Lta 330Ccx8 Ka', null, 'Lata', 'PT'),
  ('7981', 'Corona Extra Al 473Cc X 24', 1440.0, 'Tw', 'PT'),
  ('7986', 'Corona Extra Tw 355Cc 4Px6U Cooler', 672.0, 'Tw', 'PT'),
  ('7990', 'Budweiser Lta  269Ccx6 Pack', 3240.0, 'Lata', 'PT'),
  ('7991', 'Budweiser Nr 250Ccx24', 2160.0, 'Tw', 'PT'),
  ('7993', 'Budweiser Lta  269Ccx24 Pack', 3600.0, 'Lata', 'PT'),
  ('7994', 'Budweiser Nr 315Ccx24', 1800.0, 'Tw', 'PT'),
  ('7996', 'Budweiser Lta  269Ccx12 Pack', 3240.0, 'Lata', 'PT'),
  ('8042', 'Budweiser Nr 250Ccx6', 2160.0, 'Tw', 'PT'),
  ('8061', 'Budweiser Nr 315Ccx6', 1560.0, 'Tw', 'PT'),
  ('8062', 'Aguila Cero Tw 330Cc X 24 Evt', 1800.0, 'Tw', 'PT'),
  ('8063', 'Aguila Lta 355Ccx 24', 2880.0, 'Lata', 'PT'),
  ('8065', 'Poker Lta 355Cc X 6', 2880.0, 'Lata', 'PT'),
  ('8066', 'Poker Lta 355Cc X 24', 2880.0, 'Lata', 'PT'),
  ('8069', 'Pilsen Lta 355Ccx 12', 2880.0, 'Lata', 'PT'),
  ('8070', 'Poker Lta 355Cc X 12', 2880.0, 'Lata', 'PT'),
  ('8071', 'Pilsen Lta 355Ccx 6', 2880.0, 'Lata', 'PT'),
  ('8072', 'Aguila Lta 355Ccx12', 2880.0, 'Lata', 'PT'),
  ('8073', 'Aguila Lta 355Ccx6', 2880.0, 'Lata', 'PT'),
  ('8074', 'Pilsen Lta 355Ccx24', 2880.0, 'Lata', 'PT'),
  ('8075', 'Budweiser Al 355Cc X 24', 1440.0, 'Tw', 'PT'),
  ('8085', 'BBC Macondo Nr330Cc 4Px6U', 1440.0, 'Tw', 'PT'),
  ('8086', 'Redds Mix Lta 269X4', 2808.0, 'Lata', 'PT'),
  ('8122', 'Club Col Okt Lta 330Ccx6 Agr', 2880.0, 'Lata', 'PT'),
  ('8123', 'Corona Extra Nr 355Cc X6 Bucket', 420.0, 'Tw', 'PT'),
  ('8130', 'BBC Cerro De Guadalupe Nr 330Cc X 4', 1440.0, 'Tw', 'PT'),
  ('8135', 'Club Col Ng Lta 355X6', 2880.0, 'Lata', 'PT'),
  ('8136', 'Club Col Ng Lta 355Cc X 24', 2880.0, 'Lata', 'PT'),
  ('8156', 'Club Col Lta 355Cc X 24', 2880.0, 'Lata', 'PT'),
  ('8157', 'Club Col Lta 355Cc X 6', 2880.0, 'Lata', 'PT'),
  ('8158', 'Club Col Lta 355Cc X 12', 2880.0, 'Lata', 'PT'),
  ('8160', 'Club Col Rj Lta 355Cc X 24', 2880.0, 'Lata', 'PT'),
  ('8161', 'Club Col Rj Lta 355Cc X 6', 2880.0, 'Lata', 'PT'),
  ('8163', 'Aguila Cero Lta 355Cc X 6', 2880.0, 'Lata', 'PT'),
  ('8165', 'Aguila Cero Lta 355Cc X 24', 2880.0, 'Lata', 'PT'),
  ('8166', 'BBC Triqui Tri Nr 330Cc X 4', 1440.0, 'Tw', 'PT'),
  ('8180', 'Stella Artois Nr 750Cc X 6 Nav', 528.0, 'Tw', 'PT'),
  ('8186', 'BBC Tutatina Nr 330 X 4 Growl', 512.0, 'Tw', 'PT'),
  ('8212', 'Busch Light Lta 330Ccx24', 2880.0, 'Lata', 'PT'),
  ('8213', 'Busch Light Lta 330Ccx6', 2880.0, 'Lata', 'PT'),
  ('8221', 'Becks Nr 275Cc 4Px6U', 1560.0, 'Tw', 'PT'),
  ('8223', 'Corona Extra Nr 355Cc X12 Mini Cooler', 396.0, 'Tw', 'PT'),
  ('8224', 'Club Col Rj Lta 355Cc X 12', 2880.0, 'Lata', 'PT'),
  ('8225', 'Poker Lta 355Cc X 24 Dda', 2880.0, 'Lata', 'PT'),
  ('8228', 'Poker R 750Cc X 16 Dda', 576.0, 'Ret', 'PT'),
  ('8229', 'Poker Lta 355Cc X 6 Dda', 2880.0, 'Lata', 'PT'),
  ('8234', 'Patagonia Weisse 355Nr X 12', 1440.0, 'Tw', 'PT'),
  ('8245', 'Quilmes Nr 340 X 24', null, 'Tw', 'PT'),
  ('8262', 'Pony Malta Pet 200Cc 6U X 2P Tat', 1728.0, 'Pet', 'PT'),
  ('8287', 'Pony Malta Pet 200Cc 6U X 2P Ka', 1920.0, 'Pet', 'PT'),
  ('8306', 'Club Col Ng Lata 269Cc X 24', 3120.0, 'Lata', 'PT'),
  ('8307', 'Club Colombia Roja 269 Ccx 24', 3120.0, 'Lata', 'PT'),
  ('8311', 'Hoegaarden Lta 330Cc X 24', 2880.0, 'Lata', 'PT'),
  ('8312', 'Presidente Nr 355Cc X 24', 1440.0, 'Tw', 'PT'),
  ('8322', 'Pony Malta Pet 1.0L X 15 Evt', 780.0, 'Pet', 'PT'),
  ('8343', 'Leffe Nr 330Cc X 24', 1560.0, 'Tw', 'PT'),
  ('8367', 'Patagonia Amber Lager Nr 355Cc X 12', 1440.0, 'Tw', 'PT'),
  ('8507', 'Aguila Lta 355Ccx 6 Evt', 2880.0, 'Lata', 'PT'),
  ('8515', 'Aguila Lta 355Ccx 24 Pro', 2880.0, 'Lata', 'PT'),
  ('8517', 'Aguila Cero Lta 355Cc X 6 Pro', 2880.0, 'Lata', 'PT'),
  ('8518', 'Aguila Cero Lta 355Cc X 24 Pro', 2880.0, 'Lata', 'PT'),
  ('8532', 'Club Col Lata 269Cc X 6', 3600.0, 'Lata', 'PT'),
  ('8533', 'Club Col Ng Lata 269Cc X 6 Ka', 3120.0, 'Lata', 'PT'),
  ('8547', 'Club Col Rj Lata 269Cc X6', 3120.0, 'Lata', 'PT'),
  ('8567', 'Budweiser Lta 269Ccx24 Exp', 3120.0, 'Lata', 'PT'),
  ('8570', 'Coronita Extra 210Cc X', 1920.0, 'Tw', 'PT'),
  ('8573', 'Coronita Extra 210Cc X 24', 1920.0, 'Tw', 'PT'),
  ('8703', 'Club Col Rj Lata 269Cc X 6 Tat', 3120.0, 'Lata', 'PT'),
  ('8722', 'Club Col Lata 269Cc X 6', 3120.0, 'Lata', 'PT'),
  ('8723', 'Busch Light Lta 330Ccx6 Funda', 2880.0, 'Lata', 'PT'),
  ('8727', 'Club Col Ng Lata 269Cc X 6 Tat', 3120.0, 'Lata', 'PT'),
  ('8732', 'Hoegaarden Radler Lemon Lime Nr 250 X24', 1560.0, 'Tw', 'PT'),
  ('8813', 'Becks Lta 355Cc X 24', 2880.0, 'Lata', 'PT'),
  ('8814', 'Busch Light Rb 330Ccx30', 1350.0, 'Ret', 'PT'),
  ('8815', 'Becks Nr 275Cc X 6', 1872.0, 'Tw', 'PT'),
  ('8828', 'Becks Lta 355Cc X 6', 2880.0, 'Lata', 'PT'),
  ('8878', 'Malta Leona Pet 400Cc X 6', 2160.0, 'Pet', 'PT'),
  ('8880', 'Malta Leona Rb 330Cc X 30', 1350.0, 'Ret', 'PT'),
  ('8881', 'Malta Leona Pet 400Cc X 24', 2160.0, 'Pet', 'PT'),
  ('8923', 'Azteca Lata-330 X 6', 2880.0, 'Lata', 'PT'),
  ('9074', 'Cusqueña Red Nr 330 X24', 1440.0, 'Tw', 'PT'),
  ('9075', 'Cusqueña Trigo Nr 330 X24', 1440.0, 'Tw', 'PT'),
  ('9076', 'Cusqueña Dorada Nr 330 X24', 1440.0, 'Tw', 'PT'),
  ('9077', 'Cusqueña Negra Nr 330 X24', 1440.0, 'Tw', 'PT'),
  ('9084', 'Kaufmann Lata 330 X24', 2880.0, 'Lata', 'PT'),
  ('9116', 'Club Col Mix Lta 330X8 Pro', 2304.0, 'Lata', 'PT'),
  ('9127', 'Aguila Lig Tw 330X6 Canastilla', 1440.0, 'Tw', 'PT'),
  ('9128', 'Aguila Tw 330Cc X 6 Canastilla', 1440.0, 'Tw', 'PT'),
  ('9130', 'Club Col Nr330 X 6 Siembra', 1560.0, 'Tw', 'PT'),
  ('9139', 'Aguila Light RN 250cc X 38', 1710.0, 'Ret', 'PT'),
  ('9141', 'Aguila Fusion Limon 269Cc Lata X 24', 3120.0, 'Lata', 'PT'),
  ('9142', 'Aguila Fusion Limon 330cc BOT NR X 30', 1350.0, 'Tw', 'PT'),
  ('9143', 'Aguila Fusion Limon 330Cc Bot Rb X 30', 1350.0, 'Ret', 'PT'),
  ('9150', 'Poker Rn 250Cc X 38', 1710.0, 'Ret', 'PT'),
  ('9161', 'Club Col Nr330 X 24 Siembra', 1800.0, 'Tw', 'PT'),
  ('9196', 'BBC Cajica Miel Nr330Ccx5 Agr', 800.0, 'Tw', 'PT'),
  ('9228', 'Hoegaarden White Nr 330X24', 1440.0, 'Tw', 'PT'),
  ('9230', 'Hoegaarden Grand Cru Nr 330X24', 1560.0, 'Tw', 'PT'),
  ('9458', 'Pony Malta EXP NR 330ccX6 CHI', 2304.0, 'Tw', 'PT'),
  ('9480', 'Poker Rn 1000Cc X 13', 468.0, 'Ret', 'PT'),
  ('9482', 'Aguila Lig Rn 1000Cc X 13', 468.0, 'Ret', 'PT'),
  ('9494', 'Aguila Rn 1000Cc X 13', 468.0, 'Ret', 'PT'),
  ('9500', 'Club Col Lata 269Cc X 12', 3120.0, 'Lata', 'PT'),
  ('9504', 'Malta Leona Pet 1.5L X 6', 528.0, 'Pet', 'PT'),
  ('9508', 'Coronita Nr 210Cc X 6', 2304.0, 'Tw', 'PT'),
  ('9509', 'Corona Nr 355Cc X 6', 1440.0, 'Tw', 'PT'),
  ('9529', 'Stella Artois Nr 330Cc X 4 + 2 Caliz', 600.0, 'Tw', 'PT'),
  ('9551', 'Aguila 0,0 RB 330CC X 30', 1350.0, 'Ret', 'PT'),
  ('9553', 'Aguila 0,0 LTA 355CCX6', 2880.0, 'Lata', 'PT'),
  ('9557', 'Aguila 0.0 TW 330CC X 6', 1560.0, 'Tw', 'PT'),
  ('9581', 'Aguila 0,0 TW 330CC X 24', 1800.0, 'Tw', 'PT'),
  ('9672', 'Budweiser Lta 269ccX6 TERMO', 3600.0, 'Lata', 'PT'),
  ('9675', 'Azteca Rb 330 X 30', 1350.0, 'Ret', 'PT'),
  ('9793', 'Club Col Ng Tw 330Cc X 24 Manual', 1800.0, 'Tw', 'PT'),
  ('9797', 'Poker Lta 355Cc X 12 Prom', 2880.0, 'Lata', 'PT'),
  ('9798', 'Club Col Tw 330Cc X 30', 1350.0, 'Tw', 'PT'),
  ('9799', 'OZ TW 330cc X 30', 1350.0, 'Tw', 'PT'),
  ('9800', 'Club Col Rj Tw 330Ccx30', 1350.0, 'Tw', 'PT'),
  ('9801', 'Club Col Tg Nr 330Cc X 30', 1350.0, 'Tw', 'PT'),
  ('9802', 'Club Col Ng Tw 330Cc X 30', 900.0, 'Tw', 'PT'),
  ('9803', 'Club Col Nr330 X 30 Siembra', 1350.0, 'Tw', 'PT'),
  ('9845', 'Aguila Tw 330Cc X 30', 1350.0, 'Tw', 'PT'),
  ('9846', 'Aguila Lig Tw 330Cc X 30', 1350.0, 'Tw', 'PT'),
  ('9847', 'Aguila Cero Tw 330Cc X 30', 1350.0, 'Tw', 'PT'),
  ('9849', 'Club Col Tw 330Cc X 24 Manual', 1800.0, 'Tw', 'PT'),
  ('9851', 'Club Col Rj Tw 330Ccx24 Manual', 1800.0, 'Tw', 'PT'),
  ('9856', 'Aguila Tw 330Cc X 24 Manual', 1440.0, 'Tw', 'PT'),
  ('9857', 'Aguila Cero Tw 330Cc X 24 Manual', 1800.0, 'Tw', 'PT'),
  ('9858', 'Aguila Lig Tw 330Cc X 24 Manual', 1440.0, 'Tw', 'PT'),
  ('9859', 'Club Col Tg Nr 330Cc X 24 Manual', 1800.0, 'Tw', 'PT'),
  ('9893', 'Stella Artois Bib Nr 12 L', 480.0, 'Barril', 'PT'),
  ('9909', 'Aguila Lta 269Cc X 6', 3600.0, 'Lata', 'PT'),
  ('9963', 'Bahia Lta 330Cc X 24', 2880.0, 'Lata', 'PT'),
  ('9965', 'Cola&Pola Pet 400Cc X 6', 2160.0, 'Pet', 'PT'),
  ('11120', 'Aguila Rn 1000Cc X 12', 360.0, 'Ret', 'PT'),
  ('11123', 'Aguila Lig RN 1000cc X 12.', 360.0, 'Ret', 'PT'),
  ('11162', 'Aguila Fusion Limon 269Cc Lata X 6', 3120.0, 'Lata', 'PT'),
  ('11173', 'Budweiser Lta 355Ccx24', 2880.0, 'Lata', 'PT'),
  ('11176', 'CORONA NR 355CC X 24', 1440.0, 'Tw', 'PT'),
  ('11177', 'Budweiser Lta 355Ccx6 Manual', 2880.0, 'Lata', 'PT'),
  ('11180', 'CORONITA NR 210CC X 24 NUEVA', 2160.0, 'Tw', 'PT'),
  ('11182', 'Aguila Fusion Limon Tw 330Cc X 6', 1560.0, 'Tw', 'PT'),
  ('11635', 'Pony Malta EXP NR 330ccX30 CHI', 1350.0, 'Tw', 'PT'),
  ('11747', 'Aguila Lta 355Cc X 6 + Camisa Colombia', 1944.0, 'Lata', 'PT'),
  ('11748', 'Pony Malta Pet200Cc X 6 +Camisa Colombia', 2520.0, 'Pet', 'PT'),
  ('11772', '6 Aguila Light + 2 Fusion Limon gratis', 3200.0, 'Lata', 'PT'),
  ('11812', 'BUSCH LIGHT NR 330CCX30', 1350.0, 'Tw', 'PT'),
  ('11961', 'Pony Vital Pet200Cc X 6', 3648.0, 'Pet', 'PT'),
  ('11962', 'Pony Vital Pet 330Cc X 6', 2304.0, 'Pet', 'PT'),
  ('11963', 'Pony Vital Pet 200 X 30', 3840.0, 'Pet', 'PT'),
  ('11964', 'Pony Vital Pet 330Cc X 24', 2304.0, 'Pet', 'PT'),
  ('11969', 'Pony Malta Pet 2.0L X6', 360.0, 'Pet', 'PT'),
  ('12012', 'BBC La Cotidiana 269CC LTA X 4', 2808.0, 'Lata', 'PT'),
  ('12013', 'BBC La Cotidiana 269CC LTA X 24', 3120.0, 'Lata', 'PT'),
  ('12026', 'Agua Zalva Sin Gas Pet 600 X 12', 1440.0, 'Pet', 'PT'),
  ('12029', 'Agua Zalva Sin Gas Pet 600Cc X 24', 1440.0, 'Pet', 'PT'),
  ('12117', 'Pony Malta Pet 2.0Lx2 + Pony Vit 200', 216.0, 'Pet', 'PT'),
  ('12118', 'Pony Malta Vital Pet 1.0L X 15', 780.0, 'Pet', 'PT'),
  ('12134', 'Ikai Lj Nr 250 Cc X24', 1920.0, 'Tw', 'PT'),
  ('12135', 'Ikai Fsl Nr 250 Cc X24', 1920.0, 'Tw', 'PT'),
  ('12136', 'Stella Artois Lata 250 X6', 3456.0, 'Lata', 'PT'),
  ('12137', 'Pony Mal Pet 200Ccx12 Cart + Cartuchera', 2688.0, 'Pet', 'PT'),
  ('12212', 'Stella Artois Lata 250 X24', 3456.0, 'Lata', 'PT'),
  ('12254', 'Club Col Okt Lta 330Ccx6 Agr', 2880.0, 'Lata', 'PT'),
  ('12257', 'CLUB COL DORADA TW 330CC X 30 ESP', 1350.0, 'Tw', 'PT'),
  ('12259', 'CLUB COL DORADA TW 330CC X 24 MANUAL ESP', 2880.0, 'Tw', 'PT'),
  ('12260', 'AGUILA LIG AZUL 175CCX38NR', 2052.0, 'Tw', 'PT'),
  ('12272', 'COSTENA BACANA BNR 320CCX24.', 1800.0, 'Tw', 'PT'),
  ('12275', 'Poker Roja R 330Ccx30', 1350.0, 'Ret', 'PT'),
  ('12279', 'Pony BIT 200ccx6.', 3648.0, 'Pet', 'PT'),
  ('12280', 'Pony PIX 200ccx6.', 3648.0, 'Pet', 'PT'),
  ('12283', 'BBC CAJICA MIEL LTA 269X4.', 3120.0, 'Lata', 'PT'),
  ('12398', 'Poker Roja Lata 355X6', 2880.0, 'Lata', 'PT'),
  ('12503', 'AGUILA LIG AZUL 330X30NR', 1350.0, 'Tw', 'PT'),
  ('12996', 'AGUILA LIG AZUL 330X6NR', 1560.0, 'Tw', 'PT'),
  ('13413', 'MICHELOB ULTRA BNR 355CC X6', 1440.0, 'Tw', 'PT'),
  ('13443', 'Malta Leona Pet 200cc x 6.', 3648.0, 'Pet', 'PT'),
  ('13451', 'COSTENA BACANA BR 320CCX30', 1350.0, 'Ret', 'PT'),
  ('13631', 'POKER LATA 269 X 6', 3600.0, 'Lata', 'PT'),
  ('13763', 'MIKES LATA HARD LEMONADE 355 X 24', 2304.0, 'Lata', 'PT'),
  ('13766', 'BAHIA LTA 330CC X 6', 2880.0, 'Lata', 'PT'),
  ('13798', 'Cola&Pola Lulo Lt 330cc X6', 2880.0, 'Lata', 'PT'),
  ('13799', 'AGUA ZALVA SIN GAS PET 1.5 L X 6', 528.0, 'Pet', 'PT'),
  ('14197', 'MIKES LTA HARD LEMON STRAWBEERY 355X24', 2304.0, 'Lata', 'PT'),
  ('14588', 'CLUB COL 330CC X 30 EXP USA', 1350.0, 'Tw', 'PT'),
  ('14589', 'Club Col Exp Tw 330ccx24 Usa', 1800.0, 'Tw', 'PT'),
  ('14603', 'AGUA ZALVA SIN GAS PET 1.5 L X 6 PCR', 600.0, 'Pet', 'PT'),
  ('14646', 'STELLA ARTOIS NR 330 X24', 1560.0, 'Tw', 'PT'),
  ('14647', 'STELLA ARTOIS NR 330 X 6', 1440.0, 'Tw', 'PT'),
  ('14703', 'AGUILA 0.0 LTA 330CCX6', 2880.0, 'Lata', 'PT'),
  ('14706', 'BECKS LTA 330CC X 6', 2880.0, 'Lata', 'PT'),
  ('14707', 'POKER ROJA LATA 330X6', 2880.0, 'Lata', 'PT'),
  ('14709', 'COSTENA BACANA LATA 330CCX6', 2880.0, 'Lata', 'PT'),
  ('14779', 'NATIVA BR 330CC X 30', 1350.0, 'Ret', 'PT'),
  ('14798', 'MIKES LATA HARD LEMONADE 355 X 4PACK', 2304.0, 'Lata', 'PT'),
  ('14833', 'BBC CAJICA MIEL NR 330CC X2', 1440.0, 'Tw', 'PT'),
  ('14968', 'POKER PURA MALTA 330 CC X 30', 1350.0, 'Ret', 'PT'),
  ('14969', 'POKER PURA MALTA 330CCX6 LTA', 2880.0, 'Lata', 'PT'),
  ('15012', 'CLUB COL DOBLE MALTA BR 330CC X 30', 1350.0, 'Ret', 'PT'),
  ('15015', 'CLUB COL DOBLE MALTA LTA 330CC X 24', 2880.0, 'Lata', 'PT'),
  ('15024', 'CLUB COL DOBLE MALTA LTA 330CC X 6', 2880.0, 'Lata', 'PT'),
  ('15070', 'BUSCH LIGHT LTA 330CCX6 LINEA', 2880.0, 'Lata', 'PT'),
  ('15366', 'STELLA ARTOIS LATA 269 x6', 3120.0, 'Lata', 'PT'),
  ('15367', 'STELLA ARTOIS LATA 269 x24', 3120.0, 'Lata', 'PT'),
  ('15545', 'BAHIA LAGER LTA 330CC X 24', 2880.0, 'Lata', 'PT'),
  ('15781', 'CLUB COL DORADA R 850CC X 13', 468.0, 'Ret', 'PT'),
  ('15854', 'CLUB COL LTA 330X6 CARTON', 2880.0, 'Lata', 'PT'),
  ('15859', 'CLUB COL RJ LTA 330X6 CARTON', 2880.0, 'Lata', 'PT'),
  ('15860', 'CLUB COL NG LTA 330CCX6 CARTON', 2880.0, 'Lata', 'PT'),
  ('16002', 'BUSCH LIGHT NRB 330CCX30', 1350.0, 'Tw', 'PT'),
  ('16017', 'CLUB COL DOBLE MALTA LTA 330CC X 6 LINEA', 2880.0, 'Lata', 'PT'),
  ('16018', 'BUSCH LIGHT NRB 330CCX24 MANUAL', 1800.0, 'Tw', 'PT'),
  ('16198', 'COLA&POLA LIMONADA COCO LT 330CC X6', 2880.0, 'Lata', 'PT'),
  ('16210', 'PONY MALTA LTA 330CCX 6 NUEVO', 2880.0, 'Lata', 'PT'),
  ('16282', 'CLUB COL BNR 330CC X 24 DOBLE MALTA', 1800.0, 'Tw', 'PT'),
  ('16396', 'MIKES LATA LEMON X2/STRAW X2 355ML', 2304.0, 'Lata', 'PT'),
  ('16398', 'MALTA LEONA CAFE LATA 269X6', 3600.0, 'Lata', 'PT'),
  ('16466', 'AUSTEN LTA 330CC X6', 2880.0, 'Lata', 'PT'),
  ('16542', 'PONY MALTA FLAVOR PET 330CC X 6', 2304.0, 'Pet', 'PT'),
  ('16736', 'PONY MALTA FRESA PET 1500CC X6', 528.0, 'Pet', 'PT'),
  ('16740', 'PONY MALTA FRESA SANDIA PET 330CC X6', 2304.0, 'Pet', 'PT'),
  ('16920', 'CLUB COL BNR 330CC X 6 DOBLE MALTA', 1440.0, 'Tw', 'PT'),
  ('16950', 'CRNATR FRA-LIM LT269X24', 3600.0, 'Lata', 'PT'),
  ('16951', 'CRNATR LIM-CAC LT269X24', 3600.0, 'Lata', 'PT'),
  ('16952', 'CRNATROP MIX LT 269X6', 3600.0, 'Lata', 'PT'),
  ('16953', 'CRNATR TOR-LIM LT269X24', 3600.0, 'Lata', 'PT'),
  ('17154', 'CORONA EXTRA 269 LTA X24 REM', 2808.0, 'Lata', 'PT'),
  ('17155', 'CORONA EXTRA 269 LTA X6 REM', 2808.0, 'Lata', 'PT'),
  ('17157', 'BECKS LATA 269CC X6 TERMO CO', 3600.0, 'Lata', 'PT'),
  ('17286', 'CORONA TROPICAL LIMA LIMON LT 355ML X24', 2160.0, 'Lata', 'PT'),
  ('17287', 'CORONA TROPICAL LIM FR ROJ LTA 355ML X24', 2160.0, 'Lata', 'PT'),
  ('17288', 'CORONA TROPICAL LIMON TORONJA LTA 355X24', 2160.0, 'Lata', 'PT'),
  ('17289', 'CORONA TROPICAL LIM FRUTO AMA LTA 355X24', 2160.0, 'Lata', 'PT'),
  ('17290', 'CORONA TROPICAL SABORES 355X4', 2304.0, 'Lata', 'PT'),
  ('17594', 'CORONA TROPICAL SABORES 355X12 REMP', 2184.0, 'Lata', 'PT'),
  ('17740', 'PONY MALTA LTA 330 X6 TERMO EXP USA', 2880.0, 'Lata', 'PT'),
  ('17824', 'PONY MALTA FRESA SANDIA PET 1000CC X15', 780.0, 'Pet', 'PT'),
  ('18039', 'STELLA ARTOIS NR 330 X6 BELG', 1560.0, 'Tw', 'PT'),
  ('18059', 'STELLA ARTOIS NR 330 X24 BELG', 1560.0, 'Tw', 'PT'),
  ('18216', 'C TROPICAL LIM FR ROJ LTA 355ML X12 REEM', 2184.0, 'Lata', 'PT'),
  ('18217', 'C TROPICAL LIM FRUTO AMA LTA 355X12 REEM', 2184.0, 'Lata', 'PT'),
  ('18218', 'C TROPICAL LIMA LIMON LT 355ML X12 REEM', 2184.0, 'Lata', 'PT'),
  ('18220', 'C TROPICAL LIMON TORONJA LTA 355ML X12 REEM', 2184.0, 'Lata', 'PT'),
  ('18224', 'MIKES HARD LEMONADE LTA 355ML X12P REEM', 2184.0, 'Lata', 'PT'),
  ('18226', 'MIKES HARD LEM STRAWBEERY LTA 355X12 REM', 2184.0, 'Lata', 'PT'),
  ('19184', 'BUDWEISER LTA 355CC 6PACK FIFA WCUP', 2880.0, 'Lata', 'PT'),
  ('19224', 'CLUB COL DRDA LTA 330X6 BAN EXP USA', 2880.0, 'Lata', 'PT'),
  ('19303', 'BAHIA LAGER LTA 330CC X6', 2880.0, 'Lata', 'PT'),
  ('19596', 'CLUB COL ETERNO LTA 330X6 REEMP', 2880.0, 'Lata', 'PT'),
  ('19898', 'MICHELOB ULTRA BNR AMBAR 355CC X6', 1440.0, 'Tw', 'PT'),
  ('19954', 'BUDWEISER RB 250CC X38', 1710.0, 'Ret', 'PT'),
  ('20012', 'CORONA TROPICAL LIMON TORONJA LTA 355X4', 2184.0, 'Lata', 'PT'),
  ('20013', 'CORONA TROPICAL LIM FR ROJ LTA 355ML X4', 2184.0, 'Lata', 'PT'),
  ('20014', 'CORONA TROPICAL LIMA LIMON LT 355ML X4', 2184.0, 'Lata', 'PT'),
  ('20016', 'MIKES HARD LEMONADE STRAWBERRY LTA 355X4', 2184.0, 'Lata', 'PT'),
  ('20050', 'CORONA NRB 330CC X6', 1560.0, 'Tw', 'PT'),
  ('20205', 'NATIVA BR 250CC X38', 1710.0, 'Ret', 'PT'),
  ('20250', 'CLUB COL OKTF FESTBIER LTA 330CC X6', 2880.0, 'Lata', 'PT'),
  ('20251', 'CLUB COL OKTF FESTBIER BR 330 X30', 1350.0, 'Ret', 'PT'),
  ('20254', 'AGUILA LTA 330CC X6 MUNDIAL FEM 2023', 2880.0, 'Lata', 'PT'),
  ('20281', 'CORONA REUSABLE 210CC X40', 1800.0, 'Ret', 'PT'),
  ('20282', 'CORONA REUSABLE 330CC X30', 1350.0, 'Ret', 'PT'),
  ('20463', 'STELLA ARTOIS NRB 300CC X6', 1440.0, 'Tw', 'PT'),
  ('20469', 'STELLA ARTOIS LATA 269 x6', 3120.0, 'Lata', 'PT'),
  ('20546', 'AGUILA ORIGINAL RB 250CC X38', 1710.0, 'Ret', 'PT'),
  ('20668', 'AGUILA LTA 330CC X6 LOOSE PACK LN9', 2880.0, 'Lata', 'PT'),
  ('20672', 'POKER LTA 330CC X6 LOOSE PACK LN9', 2880.0, 'Lata', 'PT'),
  ('20677', 'BUDWEISER LTA 269CC X6 LOOSE PACK LN9', 3600.0, 'Lata', 'PT'),
  ('20867', 'COSTEÑA RB 330CC X30', 1350.0, 'Ret', 'PT'),
  ('20877', 'COSTEÑA RB 750CC X16', 576.0, 'Ret', 'PT'),
  ('21116', 'Club Col 473 x6', 3600.0, 'Lata', 'PT'),
  ('21125', 'PONY MALTA PET 200CC X6 BACK TO SCHOOL', 3072.0, 'Pet', 'PT'),
  ('21146', 'CLUB COL LT 473CC X 6', 2016.0, 'Lata', 'PT'),
  ('21155', 'CLUB COLOMBIA TRIGO LTA 330 X6', 2880.0, 'Lata', 'PT'),
  ('21156', 'CLUB COLOMBIA TRIGO RB 330CC X30', 1350.0, 'Ret', 'PT'),
  ('21159', 'BBC ROSE LATA 269CC X4', 3120.0, 'Lata', 'PT'),
  ('21161', 'BBC ROSE NR BOT 330CC X4', 1440.0, 'Tw', 'PT'),
  ('21166', 'CLUB COLOMBIA TRIGO NRB 330CC X24 REEMP', 1440.0, 'Tw', 'PT'),
  ('21173', 'PONY MALTA LESS SUGAR PET 1000CC X15', 780.0, 'Pet', 'PT'),
  ('21177', 'Modelo Especial Tw 355cc 4PX6U', 1296.0, 'Tw', 'PT'),
  ('21182', 'Aguila Rn 330 x 30 tapa blanca', 1350.0, 'Ret', 'PT'),
  ('21184', 'AGUILA LIGHT NRB 330CC X30', 1350.0, 'Tw', 'PT'),
  ('21186', 'AGUILA LIGHT NRB 750 X16', 576.0, 'Tw', 'PT'),
  ('21187', 'AGUILA NRB 750 x16', 576.0, 'Tw', 'PT'),
  ('21189', 'MICHELOB ULTRA LT 269CC X6', 3600.0, 'Lata', 'PT'),
  ('21203', 'POKER LTA 269cc X6 LOOSEPACK', 3960.0, 'Lata', 'PT'),
  ('21204', 'KAUFMANN LATA 330CC X6', 2880.0, 'Lata', 'PT'),
  ('21255', 'CORONA CERO NRB 330CC X6', 1560.0, 'Tw', 'PT'),
  ('21447', 'PONY MALTA LESS SUGAR PET 200CC X6', 3072.0, 'Pet', 'PT'),
  ('21703', 'PONY MALTA GO LESS SUGAR PET 2000CC X6', 360.0, 'Pet', 'PT'),
  ('21730', 'REDDS ROSE LTA 269CC X6', 3600.0, 'Lata', 'PT'),
  ('21806', 'COSTENA BACANA LATA 330CC LOOSEPACK X6', 2880.0, 'Lata', 'PT'),
  ('21871', 'AGUILA IMPERIAL RB 330CC X30', 1350.0, 'Ret', 'PT'),
  ('21951', 'BUDWEISER LTA 269CC X12 LN9', 3840.0, 'Lata', 'PT'),
  ('21959', 'PONY MALTA GO LESS SUGAR PET 1.5L X6', 528.0, 'Pet', 'PT'),
  ('22001', 'BBC CHAPINERO PORTER BRR 29.7L X1', 475.2, 'Barril', 'PT'),
  ('22003', 'BBC MONSERRATE ROJA BRR 29.7L X1', 475.2, 'Barril', 'PT'),
  ('22006', 'AGUILA ORIG LTA 330CC X12 LN9', 3000.0, 'Lata', 'PT'),
  ('22039', 'MICHELOB ULTRA AMBAR NR 355CC X6 MX', 1440.0, 'Tw', 'PT'),
  ('22102', 'COSTEÑA BACANA LTA 269CC X6', 3600.0, 'Lata', 'PT'),
  ('22135', 'COLA & POLA LTA 269CC X6', 3600.0, 'Lata', 'PT'),
  ('22202', 'BBC CAJICÁ MIEL BARRIL 29.7', 475.2, 'Barril', 'PT'),
  ('22242', 'CORONA CERO 269 LTA X6 REEMP', 2808.0, 'Lata', 'PT'),
  ('22256', 'POKER LTA 330CC X12 SHRINKPACK', 3000.0, 'Lata', 'PT'),
  ('22265', 'BAHIA LAGER LATA 310CC X6', 3168.0, 'Lata', 'PT'),
  ('22269', 'AZTECA LATA 310CC X6', 3168.0, 'Lata', 'PT'),
  ('22270', 'KAUFMANN LATA 310CC X6', 3168.0, 'Lata', 'PT'),
  ('22271', 'COSTEÑA LATA 310CC X6', 3168.0, 'Lata', 'PT'),
  ('22272', 'PONY MALTA GO RB 330CC X30', 1350.0, 'Ret', 'PT'),
  ('22282', 'PONY MALTA LESS SUGAR PET 200cc 5x6', 3648.0, 'Pet', 'PT'),
  ('22284', 'BBC LAGER BR 29.7L X1', 475.2, 'Barril', 'PT'),
  ('22315', 'AGUILA LIGHT CAN 330CC X6 THERMO INK', 2880.0, 'Lata', 'PT'),
  ('22363', 'REDDS CITRUS RB 330X30', 1350.0, 'Ret', 'PT'),
  ('22398', 'MODELO NEGRA NRB 355CC X6 IMPO', 1296.0, 'Tw', 'PT'),
  ('22579', 'CORONA EXTRA CAN 473CC X6 REEMP', 1920.0, 'Lata', 'PT'),
  ('22613', 'AGUILA LIGHT RB 330CC X30 THERMO INK', 1350.0, 'Ret', 'PT'),
  ('22615', 'AGUILA LIGHT NRB TW 330CC X30 THERMO INK', 1350.0, 'Tw', 'PT'),
  ('22616', 'AGUILA LIGHT NRB TW 330CC X24 THERMO INK', 1440.0, 'Tw', 'PT'),
  ('22643', 'CLUB COL ESMERALDA NRB 330cc x30', 1350.0, 'Tw', 'PT'),
  ('22660', 'CLUB COL ESMERALDA NRB 330CC X24 REEMP', 1440.0, 'Tw', 'PT'),
  ('22753', 'PONY MALTA LATA 330CC x6 EXP ESP', 2880.0, 'Lata', 'PT'),
  ('22866', 'MICHELOB ULTRA NR 330CC X6', 1560.0, 'Tw', 'PT'),
  ('22867', 'MICHELOB ULTRA NR 330CC X24', 1560.0, 'Tw', 'PT'),
  ('23013', 'BAHIA LIGHT LATA 310ML X6', 3168.0, 'Lata', 'PT'),
  ('23047', 'AZTECA LIGHT LATA 310CC X6', 3168.0, 'Lata', 'PT'),
  ('23121', 'COLA & POLA ROJA LATA 330CC X6', 2880.0, 'Lata', 'PT'),
  ('23204', 'MICHELOB ULTRA NRB 210CC X6', 2160.0, 'Tw', 'PT'),
  ('23211', 'PONY MALTA LESS SUGAR PET 200CC X30', 3840.0, 'Pet', 'PT'),
  ('400733', 'ENVASE MARRON 330NR CERVEZAS', 1350.0, 'EER', null),
  ('412644', 'ENVASE MARRON 330NR NUEVO', 1350.0, 'EER', null),
  ('412671', 'ENVASE MARRON 330NR CLUB COLOMBIA', 1350.0, 'EER', null),
  ('412707', 'ENVASE FLINT AGUILA 330NR NUEVO', 1350.0, 'CA', null),
  ('421887', 'ENV REUSA NORTE FLINT 210 CORONITA', 1350.0, 'EER', null),
  ('3500005', 'Envase Costeñita 175R', 2052.0, 'EER', null),
  ('3500024', 'CILINDRO CO2 20 kg', 20.0, 'EER', null),
  ('3500025', 'Barril Acero INOX DIN 30 LT', 9.0, 'EER', null),
  ('3500026', 'Barril Acero INOX DIN 50 LT', 9.0, 'EER', null),
  ('3500159', 'Caja Plástica Café 330cc X 30', 45.0, 'EER', null),
  ('3500162', 'Envase Marron 330R', 1350.0, 'EER', null),
  ('3500163', 'Estiba Cerv Madera 1280X1080X120', 1.0, 'EER', null),
  ('3500207', 'BOTELLA MARRON 225R', 2052.0, 'EER', null),
  ('3500213', 'Envase Flint 330R', 1350.0, 'EER', null),
  ('3500231', 'Caja Plástica Café 225cc X 38', 54.0, 'EER', null),
  ('3500232', 'Envase Green 330R', 1350.0, 'EER', null),
  ('3500373', 'Envase Marron 750R', 576.0, 'EER', null),
  ('3500374', 'CAJA PLASTICA MARRON 750cc x 16', 36.0, 'EER', null),
  ('3500383', 'Envase Flint 750R', 576.0, 'EER', null),
  ('3500446', 'Envase Marron Club Col 330R', 1350.0, 'EER', null),
  ('3500472', 'Envase Flint 175R', 2052.0, 'EER', null),
  ('3500587', 'BBC BARRIL ACERO INOX DIN 30 LT', 16.0, 'EER', null),
  ('3500887', 'BOTELLA FLINT 1000R', 468.0, 'CA', null),
  ('3500888', 'BOTELLA MARRON 1000CC', 468.0, 'CA', null),
  ('3501211', 'CAJA PLASTICA MARRON 1000cc x13', 36.0, 'CA', null),
  ('3501224', 'CAJA PLASTICA MARRON 250cc x38', 45.0, 'EER', null),
  ('3501225', 'BOTELLA FLINT 250 CC', 1710.0, 'EER', null),
  ('3501226', 'BOTELLA MARRON 250 CC', 1710.0, 'EER', null),
  ('3501430', 'ENVASE COSTENA BACANA 320CC R', 1350.0, 'EER', null),
  ('3501539', 'BOTELLA MARRON 850 ML R', 468.0, 'EER', null),
  ('3503016', 'BOTELLA MARRON 250 BUDWEISER', 1710.0, 'EER', null),
  ('3503486', 'ENV REUSA NORTE FLINT 330 CORONITA', 1350.0, 'EER', null)
on conflict (material) do nothing;

/* LAS LISTAS DE NOVEDAD (tipo → causales), las de Cristian. El TIPO es obligatorio; la causal no: Producto,
   Pendiente ingreso SAP, En tránsito y San Andrés van sin causal. Se cambian después en «Maestro». */
insert into public.tr_tipos (nombre, orden, activo) values
  ('Transporte', 10, true), ('Producto', 20, true), ('Facturación', 30, true), ('Revisión', 40, true),
  ('Pendiente ingreso SAP', 50, true), ('En tránsito', 60, true), ('San Andrés', 70, true)
on conflict (nombre) do update set orden = excluded.orden, activo = true;
insert into public.tr_causales (tipo_id, nombre, orden, activo)
select t.id, c.nombre, c.orden, true from (values
  ('Transporte', 'Siniestro', 10), ('Transporte', 'Novedad mecánica', 20), ('Transporte', 'Sin arribar', 30),
  ('Facturación', 'Troque', 10), ('Facturación', 'Sobrante', 20), ('Facturación', 'Faltante', 30), ('Facturación', 'Duplicado', 40),
  ('Revisión', 'Archivo', 10), ('Revisión', 'Báscula', 20), ('Revisión', 'Repuestos', 30), ('Revisión', 'Maquila', 40)
) as c(tipo, nombre, orden)
join public.tr_tipos t on t.nombre = c.tipo
on conflict (tipo_id, nombre) do update set orden = excluded.orden, activo = true;

/* EL RESUMEN (el correo de «Tránsitos abiertos»): a quién se le pregunta por cada tipo de novedad y si su tabla va por
   ENTREGA (una fila por entrega: S.M., factura, placa, CD, días, observación, estado) o por ÍTEM (material,
   cantidad, pedido… como el multiempaque de Producto). Se cambian en «Maestro». */
alter table public.tr_tipos add column if not exists correos text[] not null default '{}';
alter table public.tr_tipos add column if not exists detalle text not null default 'entrega';
alter table public.tr_tipos drop constraint if exists tr_tipos_detalle_check;
alter table public.tr_tipos add constraint tr_tipos_detalle_check check (detalle in ('entrega', 'item'));
update public.tr_tipos set correos = array['Janyjav.Ochoa.O@ab-inbev.com'] where nombre = 'Transporte' and correos = '{}';
update public.tr_tipos set correos = array['jessica.prada@ab-inbev.com', 'Laura.Gonzalez.A@ab-inbev.com', 'frideth.garcia@ab-inbev.com'], detalle = 'item'
 where nombre = 'Producto' and correos = '{}';
update public.tr_tipos set correos = array['EntradaInsumos.BasculaBarranquilla@ab-inbev.com', 'cruedapr@gmodelo.com.mx', 'darwim.jose.o@gmodelo.com.mx', 'fernando.barrazac@modelo.gmodelo.com.mx']
 where nombre = 'Revisión' and correos = '{}';

/* EL CORREO DE «TRÁNSITOS ABIERTOS»: a quién va (Para y CC, los mismos de siempre), el saludo, y el texto de cada
   sección con sus @menciones. Todo se cambia en «Maestro» → Correo. Una sola fila. */
create table if not exists public.tr_correo (
  id        smallint primary key default 1 check (id = 1),
  para      text[] not null default '{}',
  cc        text[] not null default '{}',
  saludo    text not null default 'Buen día,',
  texto_pt  text not null default 'Producto en tránsito.'
);
alter table public.tr_correo enable row level security;
grant select, insert, update on public.tr_correo to authenticated;
drop policy if exists tr_correo_ver on public.tr_correo;
create policy tr_correo_ver on public.tr_correo for select to authenticated using ((select public.tr_ve()));
drop policy if exists tr_correo_editar on public.tr_correo;
create policy tr_correo_editar on public.tr_correo for all to authenticated
  using ((select public.tr_puede('/inventario/transitos/maestro'))) with check ((select public.tr_puede('/inventario/transitos/maestro')));
insert into public.tr_correo (id, para, cc) values (1,
  array['Janyjav.Ochoa.O@ab-inbev.com', 'Catalina.Guzman.A@ab-inbev.com', 'coordinadort1.baq@easysas.com.co', 'Yoder.A.Ortiz@ab-inbev.com',
        'EntradaInsumos.BasculaBarranquilla@ab-inbev.com', 'Cesar.Rueda@ab-inbev.com', 'darwim.jose.o@ab-inbev.com', 'fernando.barrazac@ab-inbev.com',
        'frideth.garcia@ab-inbev.com'],
  array['Farid.Cervantes@ab-inbev.com', 'Andres.Guerrero.R@ab-inbev.com', 'melissa.rodas@ab-inbev.com', 'Brandon.Ferrer.M@ab-inbev.com',
        'brayan.romero@ab-inbev.com', 'andres.palacio@ab-inbev.com', 'genesisvsbl@outlook.com', 'melissa.meza@ab-inbev.com', 'Rosa.Gomez@ab-inbev.com',
        'jessica.solano@ab-inbev.com', 'Jeremy.Griego@ab-inbev.com', 'jessica.prada@ab-inbev.com'])
on conflict (id) do nothing;

/* El texto que va arriba de la tabla de cada tipo en el correo (con las @menciones), y el orden del correo:
   Transporte, Facturación, Revisión, Producto… (el producto en tránsito va después de la primera). */
alter table public.tr_tipos add column if not exists texto text not null default '';
update public.tr_tipos set texto = '@Janyjav Ochoa Osorio @Yoder Arley Ortiz @Catalina Guzman Acosta Confirmar el estado de los siguientes vehículos,'
 where nombre = 'Transporte' and texto = '';
update public.tr_tipos set texto = 'Novedades de recibo pendientes por corrección de DRY,' where nombre = 'Facturación' and texto = '';
update public.tr_tipos set texto = '@Darwim Jose Ortiz Pavon @Cesar Augusto Rueda Prada @FERNANDO BARRAZA favor confirmar la llegada de los siguientes materiales.'
 where nombre = 'Revisión' and texto = '';
update public.tr_tipos set texto = '@FRIDETH GARCIA favor de confirmar el recibo de este multiempaque.' where nombre = 'Producto' and texto = '';
update public.tr_tipos t set orden = o.orden from (values ('Transporte', 10), ('Facturación', 20), ('Revisión', 30), ('Producto', 40),
  ('Pendiente ingreso SAP', 50), ('En tránsito', 60), ('San Andrés', 70)) as o(nombre, orden)
 where t.nombre = o.nombre;

/* LO QUE YA SE HUBIERA PUESTO CON LA LISTA DE ARRANQUE pasa a la lista nueva, y la vieja se borra. */
do $$
declare r record; v_vt uuid; v_vc uuid; v_nt uuid; v_nc uuid;
begin
  for r in select * from (values
      ('Transporte', 'Sin vehículo asignado', 'Transporte', null),
      ('Troque', null, 'Facturación', 'Troque'),
      ('SAP / documentos', 'Revisar con archivo', 'Revisión', 'Archivo'),
      ('SAP / documentos', null, 'Pendiente ingreso SAP', null),
      ('Siniestro', null, 'Transporte', 'Siniestro'),
      ('Destino lejano', null, 'San Andrés', null)
    ) as m(vt, vc, nt, nc) loop
    select id into v_vt from public.tr_tipos where nombre = r.vt;
    if v_vt is null then continue; end if;
    v_vc := (select id from public.tr_causales where tipo_id = v_vt and nombre = r.vc);
    if r.vc is not null and v_vc is null then continue; end if;
    v_nt := (select id from public.tr_tipos where nombre = r.nt);
    v_nc := (select c.id from public.tr_causales c where c.tipo_id = v_nt and c.nombre = r.nc);
    update public.tr_novedades set tipo_id = v_nt, causal_id = v_nc
     where tipo_id = v_vt and (r.vc is null or causal_id = v_vc);
  end loop;
  delete from public.tr_causales c using public.tr_tipos t
   where t.id = c.tipo_id and t.nombre = 'Transporte' and c.nombre = 'Sin vehículo asignado'
     and not exists (select 1 from public.tr_novedades n where n.causal_id = c.id);
  delete from public.tr_tipos t
   where t.nombre in ('Troque', 'SAP / documentos', 'Siniestro', 'Destino lejano')
     and not exists (select 1 from public.tr_novedades n where n.tipo_id = t.id);
end $$;

notify pgrst, 'reload schema';
commit;

do $$
begin
  raise notice '----------------------------------------------------------';
  raise notice 'Inventario · Tránsitos ............ ok';
  raise notice 'centros ...... %', (select count(*) from public.tr_centros);
  raise notice 'materiales ... %', (select count(*) from public.tr_materiales);
  raise notice 'tipos ........ %', (select count(*) from public.tr_tipos);
  raise notice '----------------------------------------------------------';
end $$;

-- ---------------------------------------------------------------------
-- 9. LA TABLA COMO EXCEL (también en 2026-12-transitos-excel.sql)
-- ---------------------------------------------------------------------
create or replace function public.tr_guardar(p_cambios jsonb) returns integer
language plpgsql security definer set search_path = public
as $$
declare v_quien text; v_n integer := 0; v_m integer; x jsonb; v_t uuid; v_c uuid; v_e text; v_p text;
begin
  if not public.tr_puede('/inventario/transitos') then raise exception 'Tu rol no puede poner novedades de tránsito.'; end if;
  if jsonb_typeof(p_cambios) <> 'array' then raise exception 'Los cambios llegaron mal. Recarga la página.'; end if;
  select coalesce(nullif(btrim(nombre), ''), usuario) into v_quien from public.perfiles where id = auth.uid();
  for x in select value from jsonb_array_elements(p_cambios) loop
    v_e := btrim(coalesce(x->>'entrega', '')); v_p := btrim(coalesce(x->>'pos', ''));
    if v_e = '' then continue; end if;
    v_t := nullif(x->>'tipo_id', '')::uuid; v_c := nullif(x->>'causal_id', '')::uuid;
    if v_t is null then
      delete from public.tr_novedades where entrega = v_e and pos = v_p;
    else
      if not exists (select 1 from public.tr_tipos where id = v_t) then raise exception 'Un tipo de novedad ya no existe. Recarga la página.'; end if;
      if v_c is not null and not exists (select 1 from public.tr_causales where id = v_c and tipo_id = v_t) then raise exception 'Una causal no es de su tipo de novedad.'; end if;
      insert into public.tr_novedades (entrega, pos, tipo_id, causal_id, observacion, factura, material, descripcion, actualizado_por, actualizado_por_nombre, actualizado_en)
      select v_e, v_p, v_t, v_c, nullif(btrim(coalesce(x->>'observacion', '')), ''), z.factura, z.material, z.descripcion, auth.uid(), v_quien, now()
        from (select 1) uno
        left join lateral (select factura, material, descripcion from public.tr_zltic where entrega = v_e and pos = v_p limit 1) z on true
      on conflict (entrega, pos) do update
        set tipo_id = excluded.tipo_id, causal_id = excluded.causal_id, observacion = excluded.observacion,
            factura = coalesce(excluded.factura, tr_novedades.factura), material = coalesce(excluded.material, tr_novedades.material),
            descripcion = coalesce(excluded.descripcion, tr_novedades.descripcion),
            actualizado_por = excluded.actualizado_por, actualizado_por_nombre = excluded.actualizado_por_nombre, actualizado_en = now();
    end if;
    get diagnostics v_m = row_count;
    v_n := v_n + v_m;
  end loop;
  return v_n;
end $$;
revoke all on function public.tr_guardar(jsonb) from public, anon;
grant execute on function public.tr_guardar(jsonb) to authenticated;
alter table public.tr_correo add column if not exists correos_pt text[] not null default '{}';
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- DATOS: corregir a mano lo cargado (ver 2026-12-transitos-datos.sql)
-- ---------------------------------------------------------------------
-- Quién ve Tránsitos: se suma la pantalla Datos.
create or replace function public.tr_ve() returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce(public.manda(), false)
         or coalesce(public.mi_nivel_pantalla('/inventario/transitos'), 'ninguno') <> 'ninguno'
         or coalesce(public.mi_nivel_pantalla('/inventario/transitos/cargar'), 'ninguno') <> 'ninguno'
         or coalesce(public.mi_nivel_pantalla('/inventario/transitos/datos'), 'ninguno') <> 'ninguno'
         or coalesce(public.mi_nivel_pantalla('/inventario/transitos/maestro'), 'ninguno') <> 'ninguno' $$;
grant execute on function public.tr_ve() to authenticated;

create or replace function public.tr_puede_datos() returns boolean
language sql stable security definer set search_path = public
as $$ select public.tr_puede('/inventario/transitos/datos') or public.tr_puede('/inventario/transitos/cargar') $$;
grant execute on function public.tr_puede_datos() to authenticated;

-- La bitácora: cada celda corregida, con lo que decía antes.
create table if not exists public.tr_datos_correcciones (
  id        bigserial primary key,
  tabla     text not null,
  fila_id   bigint not null,
  columna   text not null,
  antes     text,
  despues   text,
  quien     uuid default auth.uid(),
  cuando    timestamptz not null default now()
);
create index if not exists tr_datos_correcciones_fila on public.tr_datos_correcciones (tabla, fila_id);
alter table public.tr_datos_correcciones enable row level security;
grant select on public.tr_datos_correcciones to authenticated;
drop policy if exists tr_datos_correcciones_ver on public.tr_datos_correcciones;
create policy tr_datos_correcciones_ver on public.tr_datos_correcciones for select to authenticated using ((select public.tr_ve()));

-- Editar celdas: p_cambios = [{ "id": 123, "col": "cantidad", "valor": "48" }, …]. Cada cambio va aparte:
-- si uno falla (una fecha mal escrita, una llave repetida en la ZCR1), los demás se guardan y el que falló se devuelve.
create or replace function public.tr_editar_datos(p_tabla text, p_cambios jsonb) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  c jsonb; v_col text; v_tipo text; v_antes text; v_n int := 0; v_err jsonb := '[]'::jsonb;
begin
  if not public.tr_puede_datos() then raise exception 'No tienes permiso para corregir los datos de tránsitos'; end if;
  if p_tabla not in ('tr_zltic', 'tr_zcr1', 'tr_zexi') then raise exception 'Tabla no válida: %', p_tabla; end if;
  for c in select * from jsonb_array_elements(coalesce(p_cambios, '[]'::jsonb)) loop
    v_col := c->>'col';
    v_tipo := null;
    if v_col not in ('id', 'llave', 'carga_id') then
      select format_type(a.atttypid, a.atttypmod) into v_tipo
        from pg_attribute a
       where a.attrelid = ('public.' || p_tabla)::regclass and a.attname = v_col
         and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
    end if;
    if v_tipo is null then
      v_err := v_err || jsonb_build_object('id', c->'id', 'col', v_col, 'error', 'Esa columna no se puede editar');
      continue;
    end if;
    begin
      execute format('select %I::text from public.%I where id = $1', v_col, p_tabla) into v_antes using (c->>'id')::bigint;
      execute format('update public.%I set %I = $1::%s where id = $2', p_tabla, v_col, v_tipo)
        using c->>'valor', (c->>'id')::bigint;
      insert into public.tr_datos_correcciones (tabla, fila_id, columna, antes, despues)
        values (p_tabla, (c->>'id')::bigint, v_col, v_antes, c->>'valor');
      v_n := v_n + 1;
    exception when others then
      v_err := v_err || jsonb_build_object('id', c->'id', 'col', v_col, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('hechos', v_n, 'errores', v_err);
end $$;
grant execute on function public.tr_editar_datos(text, jsonb) to authenticated;

-- Borrar filas (las escogidas en la hoja). Devuelve cuántas se borraron.
create or replace function public.tr_borrar_datos(p_tabla text, p_ids bigint[]) returns integer
language plpgsql security definer set search_path = public
as $$
declare v_n int;
begin
  if not public.tr_puede_datos() then raise exception 'No tienes permiso para corregir los datos de tránsitos'; end if;
  if p_tabla not in ('tr_zltic', 'tr_zcr1', 'tr_zexi') then raise exception 'Tabla no válida: %', p_tabla; end if;
  execute format('with b as (delete from public.%I where id = any($1) returning id)
                  insert into public.tr_datos_correcciones (tabla, fila_id, columna, antes, despues)
                  select $2, id, ''(fila)'', ''borrada'', null from b', p_tabla) using p_ids, p_tabla;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
grant execute on function public.tr_borrar_datos(text, bigint[]) to authenticated;

notify pgrst, 'reload schema';

-- AGREGAR FILAS A LA ZLTIC (ver 2026-12-transitos-agregar.sql)
create or replace function public.tr_agregar_zltic(p_filas jsonb) returns integer
language plpgsql security definer set search_path = public
as $$
declare f jsonb; v_pos int; v_id bigint; v_n int := 0;
begin
  if not public.tr_puede_datos() then raise exception 'No tienes permiso para corregir los datos de tránsitos'; end if;
  select coalesce(max(nullif(regexp_replace(pos, '\D', '', 'g'), '')::int), 0) into v_pos
    from public.tr_zltic where entrega = 'MANUAL';
  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) loop
    if coalesce(trim(f->>'material'), '') = '' then raise exception 'Hay una fila sin material'; end if;
    v_pos := v_pos + 10;
    insert into public.tr_zltic (material, descripcion, entrega, pos, cantidad, destino)
    values (trim(f->>'material'), nullif(trim(f->>'descripcion'), ''), 'MANUAL', lpad(v_pos::text, 4, '0'),
            coalesce((f->>'cantidad')::numeric, 0), nullif(trim(f->>'destino'), ''))
    returning id into v_id;
    insert into public.tr_datos_correcciones (tabla, fila_id, columna, antes, despues)
    values ('tr_zltic', v_id, '(fila)', null, 'agregada');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
grant execute on function public.tr_agregar_zltic(jsonb) to authenticated;
notify pgrst, 'reload schema';
alter table public.tr_causales add column if not exists correos text[] not null default '{}';
alter table public.tr_causales add column if not exists texto text;
alter table public.tr_tipos add column if not exists en_correo boolean not null default true;
update public.tr_tipos set en_correo = false
 where lower(translate(nombre, 'áéíóúÁÉÍÓÚ', 'aeiouAEIOU')) in ('pendiente ingreso sap', 'san andres', 'cerrado');

alter table public.tr_correo add column if not exists para_zexi text[] not null default '{}';
alter table public.tr_correo add column if not exists cc_zexi text[] not null default '{}';
alter table public.tr_correo add column if not exists texto_zexi text not null
  default 'Resultado de relación de materiales en tránsito contra ZEXI AG40 del día de hoy';
update public.tr_correo
   set para_zexi = array['Farid.Cervantes@ab-inbev.com', 'andres.palacio@ab-inbev.com', 'Jeremy.Griego@ab-inbev.com'],
       cc_zexi   = array['Xiomara.Lasso@ab-inbev.com']
 where id = 1 and cardinality(para_zexi) = 0;

notify pgrst, 'reload schema';
