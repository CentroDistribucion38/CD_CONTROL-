-- =====================================================================
-- LA BASE · EL SUPER ADMINISTRADOR EDITA TODO UN RENGLÓN
--
-- «Al seleccionar el renglón se abre un toolbox con toda la información que tiene, para editarla como
--  uno quiera: reasignar el SKU, cambiar la cantidad, el estado, si es estiba o caja… absolutamente todo.»
--
-- conteo_fefo_linea_leer(p_linea)          → jsonb con todo lo del renglón (y su historial de correcciones).
-- conteo_fefo_linea_admin(p_linea, p_d)    → aplica lo que venga en p_d (jsonb) y deja constancia.
--   Llaves de p_d (todas opcionales; la que no viene no se toca):
--     sku, ubicacion (clave), estibas, saldo, cajas, unidades,
--     venc_dia, venc_mes, venc_anio, fab_dia, fab_mes, fab_anio,
--     rotacion, averia, pnc, pnc_rotulo, pnc_bloqueo, estado_envase, nota, pasado
--   · Solo quien administra la plataforma (public.manda()).
--   · Solo renglones de un FEFO.
--   · Las reglas de la tabla siguen: o cajas a secas, o estibas + saldo; fechas que existan; nada negativo.
--   · Si se pone la fabricación y se deja el vencimiento vacío, el vencimiento se calcula con la vida útil.
--   · Cambiar el código no se deja si el renglón tiene cajas reasignadas en el Balance (se perderían).
--   · Cada guardada queda en conteo_lineas_correcciones (quién, qué había, qué quedó).
--
-- Reemplaza en pantalla a «Corregir cantidad» y «Cambiar código» (esas funciones se quedan, no estorban).
-- Se puede correr varias veces.
-- =====================================================================
begin;

alter table public.conteo_lineas add column if not exists unidades integer;
alter table public.conteo_lineas add column if not exists pnc_rotulo boolean;
alter table public.conteo_lineas add column if not exists pnc_bloqueo_mecanico boolean;

create table if not exists public.conteo_lineas_correcciones (
  id          bigserial primary key,
  linea_id    uuid not null,
  conteo_id   uuid,
  codigo      text,
  antes       jsonb not null,
  despues     jsonb not null,
  quien       uuid default auth.uid(),
  en          timestamptz not null default now()
);
alter table public.conteo_lineas_correcciones enable row level security;
drop policy if exists corr_ver on public.conteo_lineas_correcciones;
create policy corr_ver on public.conteo_lineas_correcciones
  for select to authenticated using (public.manda());

create table if not exists public.conteo_lineas_pasadas (
  linea_id  uuid primary key references public.conteo_lineas(id) on delete cascade,
  pasado_por uuid references public.perfiles(id) on delete set null,
  pasado_en timestamptz not null default now()
);

/* ---------------------------------------------------------------- leer */
drop function if exists public.conteo_fefo_linea_leer(uuid);
create function public.conteo_fefo_linea_leer(p_linea uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare r jsonb; v_div numeric := 0;
begin
  if not coalesce(public.manda(), false) then
    raise exception 'Solo quien administra la plataforma puede abrir el editor del renglón.';
  end if;
  if to_regclass('public.balance_divisiones') is not null then
    execute 'select coalesce(sum(cajas), 0) from public.balance_divisiones where conteo_envase_id = $1' into v_div using p_linea;
  end if;
  select jsonb_build_object(
      'id', cl.id, 'conteo_id', cl.conteo_id, 'recorrido', c.codigo, 'recorrido_estado', c.estado::text,
      'fecha', coalesce((c.enviado_en at time zone 'America/Bogota')::date, (c.creado_en at time zone 'America/Bogota')::date), 'bodega_id', c.bodega_id,
      'sku', p.sku, 'material', p.nombre, 'tipo_material', p.tipo_material,
      'cajas_por_estiba', p.cajas_por_estiba, 'unidades_por_caja', p.unidades_por_caja, 'vida_util', p.vida_util,
      'ubicacion', u.clave,
      'estibas', cl.estibas, 'saldo', cl.saldo, 'cajas', cl.cajas, 'unidades', cl.unidades,
      'venc_dia', cl.venc_dia, 'venc_mes', cl.venc_mes, 'venc_anio', cl.venc_anio,
      'fab_dia', cl.fab_dia, 'fab_mes', cl.fab_mes, 'fab_anio', cl.fab_anio,
      'rotacion', cl.rotacion, 'averia', cl.averia, 'pnc', cl.pnc,
      'pnc_rotulo', cl.pnc_rotulo, 'pnc_bloqueo', cl.pnc_bloqueo_mecanico,
      'estado_envase', cl.estado_envase, 'nota', cl.nota,
      'conto', coalesce(nullif(pf.nombre, ''), pf.usuario), 'contado_en', cl.contado_en,
      'pasado', pa.linea_id is not null, 'pasado_en', pa.pasado_en,
      'pasado_por', (select coalesce(nullif(x.nombre, ''), x.usuario) from public.perfiles x where x.id = pa.pasado_por),
      'divisiones', v_div,
      'historial', coalesce((
        select jsonb_agg(jsonb_build_object('en', h.en, 'quien', coalesce(nullif(q.nombre, ''), q.usuario, '—'), 'antes', h.antes, 'despues', h.despues) order by h.en desc)
          from (select * from public.conteo_lineas_correcciones where linea_id = cl.id order by en desc limit 20) h
          left join public.perfiles q on q.id = h.quien), '[]'::jsonb))
    into r
    from public.conteo_lineas cl
    join public.conteos c on c.id = cl.conteo_id
    join public.productos p on p.id = cl.producto_id
    left join public.ubicaciones u on u.id = cl.ubicacion_id
    left join public.perfiles pf on pf.id = cl.contado_por
    left join public.conteo_lineas_pasadas pa on pa.linea_id = cl.id
   where cl.id = p_linea and c.tipo = 'fefo';
  if r is null then raise exception 'Ese renglón ya no existe o no es de un FEFO.'; end if;
  return r;
end $$;
revoke all on function public.conteo_fefo_linea_leer(uuid) from public, anon;
grant execute on function public.conteo_fefo_linea_leer(uuid) to authenticated;

/* ---------------------------------------------------------------- guardar */
drop function if exists public.conteo_fefo_linea_admin(uuid, jsonb);
create function public.conteo_fefo_linea_admin(p_linea uuid, p_d jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  l record; pa record; pn record;
  v_ubi uuid; v_div bigint := 0;
  e int; s int; cj int; un int;
  vd smallint; vm smallint; va smallint; fd smallint; fm smallint; fa smallint;
  v_rot boolean; v_ave boolean; v_pnc boolean; v_rotulo boolean; v_bloq boolean; v_est text; v_nota text;
  v_fab date;
  v_antes jsonb; v_despues jsonb; v_pas_antes boolean; v_pas boolean;
  d jsonb := coalesce(p_d, '{}'::jsonb);
begin
  if not coalesce(public.manda(), false) then
    raise exception 'Solo quien administra la plataforma puede editar un renglón de La base.';
  end if;

  select cl.*, c.tipo as c_tipo, c.codigo as c_codigo, c.bodega_id as c_bodega into l
    from public.conteo_lineas cl join public.conteos c on c.id = cl.conteo_id
   where cl.id = p_linea for update of cl;
  if not found or l.c_tipo <> 'fefo' then
    raise exception 'Ese renglón ya no existe o no es de un FEFO.';
  end if;
  select * into pa from public.productos where id = l.producto_id;
  pn := pa;

  /* ---- código (SKU) ---- */
  if d ? 'sku' and upper(btrim(coalesce(d->>'sku', ''))) <> upper(btrim(pa.sku)) then
    if btrim(coalesce(d->>'sku', '')) = '' then raise exception 'El código no puede quedar vacío.'; end if;
    select * into pn from public.productos where upper(btrim(sku)) = upper(btrim(d->>'sku'));
    if pn.id is null then raise exception 'El código % no existe en el maestro de materiales.', d->>'sku'; end if;
    if to_regclass('public.balance_divisiones') is not null then
      execute 'select count(*) from public.balance_divisiones where conteo_envase_id = $1' into v_div using p_linea;
    end if;
    if v_div = 0 and to_regclass('public.balance_reclasificaciones') is not null then
      execute 'select count(*) from public.balance_reclasificaciones where conteo_envase_id = $1' into v_div using p_linea;
    end if;
    if v_div > 0 then
      raise exception 'Este renglón tiene cajas reasignadas en el Balance: quita esa reasignación primero y vuelve a cambiar el código.';
    end if;
  end if;

  /* ---- ubicación ---- */
  v_ubi := l.ubicacion_id;
  if d ? 'ubicacion' then
    if btrim(coalesce(d->>'ubicacion', '')) = '' then raise exception 'La ubicación no puede quedar vacía.'; end if;
    select id into v_ubi from public.ubicaciones where bodega_id = l.c_bodega and upper(clave) = upper(btrim(d->>'ubicacion'));
    if v_ubi is null then raise exception 'La ubicación % no existe en esta bodega.', d->>'ubicacion'; end if;
  end if;

  /* ---- cantidades ---- */
  e := l.estibas; s := l.saldo; cj := l.cajas; un := l.unidades;
  begin
    if d ? 'estibas'  then e  := nullif(btrim(coalesce(d->>'estibas', '')), '')::int; end if;
    if d ? 'saldo'    then s  := nullif(btrim(coalesce(d->>'saldo', '')), '')::int; end if;
    if d ? 'cajas'    then cj := nullif(btrim(coalesce(d->>'cajas', '')), '')::int; end if;
    if d ? 'unidades' then un := nullif(btrim(coalesce(d->>'unidades', '')), '')::int; end if;
  exception when others then
    raise exception 'Las cantidades van en números enteros.';
  end;
  if coalesce(e, 0) < 0 or coalesce(s, 0) < 0 or coalesce(cj, 0) < 0 or coalesce(un, 0) < 0 then
    raise exception 'Las cantidades no pueden ser negativas.';
  end if;
  if cj is not null and (e is not null or s is not null) then
    raise exception 'O cajas a secas, o estibas con saldo: no las dos formas juntas.';
  end if;
  if coalesce(e, 0) + coalesce(s, 0) + coalesce(cj, 0) + coalesce(un, 0) <= 0 then
    raise exception 'El renglón tiene que quedar con alguna cantidad. Para quitarlo, usa «Eliminar renglón».';
  end if;

  /* ---- fechas ---- */
  vd := l.venc_dia; vm := l.venc_mes; va := l.venc_anio; fd := l.fab_dia; fm := l.fab_mes; fa := l.fab_anio;
  begin
    if d ? 'venc_dia'  then vd := nullif(btrim(coalesce(d->>'venc_dia', '')), '')::smallint; end if;
    if d ? 'venc_mes'  then vm := nullif(btrim(coalesce(d->>'venc_mes', '')), '')::smallint; end if;
    if d ? 'venc_anio' then va := nullif(btrim(coalesce(d->>'venc_anio', '')), '')::smallint; end if;
    if d ? 'fab_dia'   then fd := nullif(btrim(coalesce(d->>'fab_dia', '')), '')::smallint; end if;
    if d ? 'fab_mes'   then fm := nullif(btrim(coalesce(d->>'fab_mes', '')), '')::smallint; end if;
    if d ? 'fab_anio'  then fa := nullif(btrim(coalesce(d->>'fab_anio', '')), '')::smallint; end if;
  exception when others then
    raise exception 'Las fechas van en números: día, mes y año (dos cifras).';
  end;
  if num_nonnulls(fd, fm, fa) not in (0, 3) then raise exception 'La fecha de fabricación va completa: día, mes y año.'; end if;
  if fa is not null then
    begin v_fab := make_date(2000 + fa, fm::int, fd::int);
    exception when others then raise exception 'El %/%/% no existe como fecha de fabricación.', fd, fm, fa; end;
  end if;
  if num_nonnulls(vd, vm, va) not in (0, 3) then raise exception 'La fecha de vencimiento va completa: día, mes y año.'; end if;
  if va is null and v_fab is not null then
    if coalesce(pn.vida_util, 0) <= 0 then
      raise exception 'El material % no tiene vida útil en el maestro: escribe el vencimiento.', pn.sku;
    end if;
    vd := extract(day from v_fab + pn.vida_util)::smallint;
    vm := extract(month from v_fab + pn.vida_util)::smallint;
    va := (extract(year from v_fab + pn.vida_util)::int - 2000)::smallint;
  end if;
  if va is not null then
    begin perform make_date(2000 + va, vm::int, vd::int);
    exception when others then raise exception 'El %/%/% no existe. Revisa el día del vencimiento.', vd, vm, va; end;
  end if;

  /* ---- marcas y estado ---- */
  v_rot := l.rotacion; v_ave := l.averia; v_pnc := l.pnc; v_rotulo := l.pnc_rotulo; v_bloq := l.pnc_bloqueo_mecanico;
  v_est := l.estado_envase; v_nota := l.nota;
  if d ? 'rotacion'    then v_rot := (d->>'rotacion')::boolean; end if;
  if d ? 'averia'      then v_ave := coalesce((d->>'averia')::boolean, false); end if;
  if d ? 'pnc'         then v_pnc := coalesce((d->>'pnc')::boolean, false); end if;
  if d ? 'pnc_rotulo'  then v_rotulo := (d->>'pnc_rotulo')::boolean; end if;
  if d ? 'pnc_bloqueo' then v_bloq := (d->>'pnc_bloqueo')::boolean; end if;
  if not v_pnc then v_rotulo := null; v_bloq := null; end if;
  if d ? 'estado_envase' then v_est := nullif(upper(btrim(coalesce(d->>'estado_envase', ''))), ''); end if;
  if v_est is not null and not exists (select 1 from public.envase_estados where clave = v_est) then
    raise exception 'El estado % no está en la lista de estados de envase.', v_est;
  end if;
  if d ? 'nota' then v_nota := nullif(btrim(coalesce(d->>'nota', '')), ''); end if;

  v_pas_antes := exists (select 1 from public.conteo_lineas_pasadas where linea_id = p_linea);
  v_pas := case when d ? 'pasado' then coalesce((d->>'pasado')::boolean, false) else v_pas_antes end;

  v_antes := jsonb_build_object(
    'sku', pa.sku, 'material', pa.nombre, 'ubicacion', (select clave from public.ubicaciones where id = l.ubicacion_id),
    'estibas', l.estibas, 'saldo', l.saldo, 'cajas', l.cajas, 'unidades', l.unidades,
    'vencimiento', case when l.venc_anio is null then null else lpad(l.venc_dia::text, 2, '0') || '/' || lpad(l.venc_mes::text, 2, '0') || '/' || lpad(l.venc_anio::text, 2, '0') end,
    'fabricacion', case when l.fab_anio is null then null else lpad(l.fab_dia::text, 2, '0') || '/' || lpad(l.fab_mes::text, 2, '0') || '/' || lpad(l.fab_anio::text, 2, '0') end,
    'rotacion', l.rotacion, 'averia', l.averia, 'pnc', l.pnc, 'pnc_rotulo', l.pnc_rotulo, 'pnc_bloqueo', l.pnc_bloqueo_mecanico,
    'estado_envase', l.estado_envase, 'nota', l.nota, 'pasado', v_pas_antes);
  v_despues := jsonb_build_object(
    'sku', pn.sku, 'material', pn.nombre, 'ubicacion', (select clave from public.ubicaciones where id = v_ubi),
    'estibas', e, 'saldo', s, 'cajas', cj, 'unidades', un,
    'vencimiento', case when va is null then null else lpad(vd::text, 2, '0') || '/' || lpad(vm::text, 2, '0') || '/' || lpad(va::text, 2, '0') end,
    'fabricacion', case when fa is null then null else lpad(fd::text, 2, '0') || '/' || lpad(fm::text, 2, '0') || '/' || lpad(fa::text, 2, '0') end,
    'rotacion', v_rot, 'averia', v_ave, 'pnc', v_pnc, 'pnc_rotulo', v_rotulo, 'pnc_bloqueo', v_bloq,
    'estado_envase', v_est, 'nota', v_nota, 'pasado', v_pas);
  if v_antes = v_despues then
    return jsonb_build_object('recorrido', l.c_codigo, 'cambios', 0);
  end if;

  begin
    update public.conteo_lineas set
      producto_id = pn.id, ubicacion_id = v_ubi,
      estibas = e, saldo = s, cajas = cj, unidades = un,
      venc_dia = vd, venc_mes = vm, venc_anio = va, fab_dia = fd, fab_mes = fm, fab_anio = fa,
      rotacion = v_rot, averia = v_ave, pnc = v_pnc, pnc_rotulo = v_rotulo, pnc_bloqueo_mecanico = v_bloq,
      estado_envase = v_est, nota = v_nota,
      cantidad_contada = coalesce(pn.cajas_por_estiba, 0) * coalesce(e, 0) + coalesce(cj, 0) + coalesce(s, 0)
    where id = p_linea;
  exception when unique_violation then
    raise exception 'Ya hay otro renglón en este recorrido con el mismo código, ubicación, vencimiento y marcas (avería/PNC): corrige o elimina uno de los dos en vez de juntarlos.';
  end;

  if v_pas and not v_pas_antes then
    insert into public.conteo_lineas_pasadas (linea_id, pasado_por) values (p_linea, auth.uid()) on conflict (linea_id) do nothing;
  elsif not v_pas and v_pas_antes then
    delete from public.conteo_lineas_pasadas where linea_id = p_linea;
  end if;

  insert into public.conteo_lineas_correcciones (linea_id, conteo_id, codigo, antes, despues)
  select p_linea, l.conteo_id, l.c_codigo,
         (select coalesce(jsonb_object_agg(k, v_antes->k), '{}'::jsonb) from jsonb_object_keys(v_antes) k where v_antes->k is distinct from v_despues->k),
         (select coalesce(jsonb_object_agg(k, v_despues->k), '{}'::jsonb) from jsonb_object_keys(v_despues) k where v_antes->k is distinct from v_despues->k);

  return jsonb_build_object('recorrido', l.c_codigo,
    'cambios', (select count(*) from jsonb_object_keys(v_despues) k where v_antes->k is distinct from v_despues->k));
end $$;
revoke all on function public.conteo_fefo_linea_admin(uuid, jsonb) from public, anon;
grant execute on function public.conteo_fefo_linea_admin(uuid, jsonb) to authenticated;

do $$
begin
  if to_regprocedure('public.conteo_fefo_linea_admin(uuid,jsonb)') is null or to_regprocedure('public.conteo_fefo_linea_leer(uuid)') is null then
    raise exception 'No quedaron las funciones del editor del renglón.';
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
select 'OK · el super administrador ya puede editar todo un renglón de La base' as resultado;
