-- =====================================================================
-- CASCO DE VIDRIO · UN MOVIMIENTO DE UN DÍA PASADO LLEGA HASTA HOY (12 dic 2026)
-- ---------------------------------------------------------------------
-- «Eliminé un movimiento de Fábrica y no lo sumó a Fábrica ni lo descontó
--  de Carnaval.»
--
-- POR QUÉ: cada día de casco es el saldo del día anterior más lo de ese
-- día. Al borrar (o registrar) un movimiento, una baja o un traspaso de un
-- día que ya pasó, solo se cambiaba ESE día; los días siguientes, que ya
-- existían (hoy), se quedaban con el saldo viejo. Así pasó con el TR-1919
-- (Costeñita 175R, 36 estibas del 11 dic): volvió al 11, no a hoy.
--
-- QUÉ HACE:
--   1. casco_llevar_adelante(): lleva el mismo cambio a cada día siguiente
--      que ya exista en esa tabla de casco.
--   2. casco_aplicar_delta() y casco_aplicar_delta_col() (las que usan
--      movimientos, traspasos, bajas y deshacer) la llaman siempre.
--   3. Corrige hoy el TR-1919: Fábrica +36 y Carnaval −36 en 3500005
--      (solo si todavía están en el saldo malo: 16 y 162; correrlo dos
--      veces no hace nada).
-- Se puede correr varias veces.
-- =====================================================================
begin;

create or replace function public.casco_llevar_adelante(p_fecha date, p_ubic text, p_sku text, p_delta numeric, p_columna text default 'inventario')
returns void language plpgsql security definer set search_path = public as $$
declare d date; v_hl numeric; v_rotulo text; v_reg public.casco_registros%rowtype;
begin
  if coalesce(p_delta, 0) = 0 then return; end if;
  v_hl := public.casco_hl_estiba(p_sku);
  select baja_rotulo into v_rotulo from public.casco_ubicaciones where clave = p_ubic;
  for d in select distinct fecha from public.casco_registros where ubicacion = p_ubic and fecha > p_fecha order by fecha loop
    select * into v_reg from public.casco_registros where fecha = d and ubicacion = p_ubic and sku = p_sku;
    if not found then
      insert into public.casco_registros (fecha, ubicacion, sku, inventario, inv_expr, baja, baja_expr, hl, hl_estiba, origen, creado_por)
      values (d, p_ubic, p_sku,
              case when p_columna = 'baja' then 0 else p_delta end,
              case when p_columna = 'baja' then null else public.casco_agregar_termino(null, 0, p_delta) end,
              case when p_columna = 'baja' then p_delta when v_rotulo is not null then 0 end,
              case when p_columna = 'baja' then public.casco_agregar_termino(null, 0, p_delta) end,
              round(p_delta * v_hl, 4), v_hl, 'registro', auth.uid());
    elsif p_columna = 'baja' then
      update public.casco_registros set
        baja = coalesce(v_reg.baja, 0) + p_delta,
        baja_expr = public.casco_agregar_termino(v_reg.baja_expr, coalesce(v_reg.baja, 0), p_delta),
        hl = round((coalesce(v_reg.inventario, 0) + coalesce(v_reg.baja, 0) + p_delta) * v_hl, 4), hl_estiba = v_hl,
        origen = 'registro', actualizado_en = now()
       where id = v_reg.id;
    else
      update public.casco_registros set
        inventario = coalesce(v_reg.inventario, 0) + p_delta,
        inv_expr = public.casco_agregar_termino(v_reg.inv_expr, coalesce(v_reg.inventario, 0), p_delta),
        hl = round((coalesce(v_reg.inventario, 0) + p_delta + coalesce(v_reg.baja, 0)) * v_hl, 4), hl_estiba = v_hl,
        origen = 'registro', actualizado_en = now()
       where id = v_reg.id;
    end if;
  end loop;
end $$;

create or replace function public.casco_aplicar_delta(p_fecha date, p_ubic text, p_sku text, p_delta numeric)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_hl numeric; v_reg public.casco_registros%rowtype; v_inv numeric; v_nuevo numeric;
  v_nombre text; v_rotulo text;
begin
  select nombre, baja_rotulo into v_nombre, v_rotulo from public.casco_ubicaciones where clave = p_ubic;
  v_hl := public.casco_hl_estiba(p_sku);
  if v_hl is null then
    raise exception 'El material % no tiene botellas por estiba o HL en el maestro: complétalo en Inventario → Maestro', p_sku;
  end if;

  perform public.casco_asegurar_dia(p_fecha, p_ubic);
  select * into v_reg from public.casco_registros where fecha = p_fecha and ubicacion = p_ubic and sku = p_sku;

  if not found then
    insert into public.casco_registros
      (fecha, ubicacion, sku, inventario, inv_expr, baja, baja_expr, hl, hl_estiba, origen, creado_por)
    values
      (p_fecha, p_ubic, p_sku, p_delta, public.casco_agregar_termino(null, 0, p_delta),
       case when v_rotulo is not null then 0 end, null,
       round(p_delta * v_hl, 4), v_hl, 'registro', auth.uid());
  else
    v_inv := coalesce(v_reg.inventario, 0);
    v_nuevo := v_inv + p_delta;
    update public.casco_registros set
      inventario = v_nuevo,
      inv_expr = public.casco_agregar_termino(v_reg.inv_expr, v_inv, p_delta),
      hl = round((v_nuevo + coalesce(v_reg.baja, 0)) * v_hl, 4), hl_estiba = v_hl,
      origen = 'registro', actualizado_en = now()
     where id = v_reg.id;
  end if;
  /* Y A LOS DÍAS SIGUIENTES QUE YA EXISTEN (hoy, si el movimiento es de un día pasado). */
  perform public.casco_llevar_adelante(p_fecha, p_ubic, p_sku, p_delta, 'inventario');
end $$;

create or replace function public.casco_aplicar_delta_col(p_fecha date, p_ubic text, p_sku text, p_delta numeric, p_columna text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_hl numeric; v_reg public.casco_registros%rowtype; v_baja numeric; v_nuevo numeric;
  v_nombre text; v_rotulo text;
begin
  if coalesce(p_columna, 'inventario') = 'inventario' then
    perform public.casco_aplicar_delta(p_fecha, p_ubic, p_sku, p_delta);   -- ya lleva el cambio adelante
    return;
  end if;
  if p_columna <> 'baja' then raise exception 'Columna desconocida: %', p_columna; end if;

  select nombre, baja_rotulo into v_nombre, v_rotulo from public.casco_ubicaciones where clave = p_ubic;
  if v_rotulo is null then
    raise exception '% no lleva columna «con baja»: el ajuste va al Inventario casco de vidrio', coalesce(v_nombre, p_ubic);
  end if;
  v_hl := public.casco_hl_estiba(p_sku);
  if v_hl is null then
    raise exception 'El material % no tiene botellas por estiba o HL en el maestro: complétalo en Inventario → Maestro', p_sku;
  end if;

  perform public.casco_asegurar_dia(p_fecha, p_ubic);
  select * into v_reg from public.casco_registros where fecha = p_fecha and ubicacion = p_ubic and sku = p_sku;

  if not found then
    insert into public.casco_registros
      (fecha, ubicacion, sku, inventario, inv_expr, baja, baja_expr, hl, hl_estiba, origen, creado_por)
    values
      (p_fecha, p_ubic, p_sku, 0, null, p_delta, public.casco_agregar_termino(null, 0, p_delta),
       round(p_delta * v_hl, 4), v_hl, 'registro', auth.uid());
  else
    v_baja := coalesce(v_reg.baja, 0);
    v_nuevo := v_baja + p_delta;
    update public.casco_registros set
      baja = v_nuevo,
      baja_expr = public.casco_agregar_termino(v_reg.baja_expr, v_baja, p_delta),
      hl = round((coalesce(v_reg.inventario, 0) + v_nuevo) * v_hl, 4), hl_estiba = v_hl,
      origen = 'registro', actualizado_en = now()
     where id = v_reg.id;
  end if;
  perform public.casco_llevar_adelante(p_fecha, p_ubic, p_sku, p_delta, 'baja');
end $$;

/* EL TR-1919 DE HOY (se borró su movimiento del 11 dic y no llegó a hoy). */
do $$
begin
  if (select inventario from public.casco_registros where fecha = '2026-12-12' and ubicacion = 'FABRICA' and sku = '3500005') = 16 then
    perform public.casco_aplicar_delta('2026-12-12', 'FABRICA', '3500005', 36);
  end if;
  if (select inventario from public.casco_registros where fecha = '2026-12-12' and ubicacion = 'CARNAVAL' and sku = '3500005') = 162 then
    perform public.casco_aplicar_delta('2026-12-12', 'CARNAVAL', '3500005', -36);
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
