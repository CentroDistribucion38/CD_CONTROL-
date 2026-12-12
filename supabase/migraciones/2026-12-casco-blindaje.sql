-- =====================================================================
-- CASCO DE VIDRIO · BLINDAJE DE CONTROL (12 dic 2026)
-- ---------------------------------------------------------------------
-- «¿Cómo hago para que me blinde eso y no pase?»
--
-- LO QUE PASÓ: un borrador de Control de antes de un movimiento borrado y
-- de tres movimientos nuevos se guardó encima de la tabla de Fábrica y
-- borró esos cambios (Flint 250, Marrón 250, Costeña Bacana 320).
--
-- LO QUE HACE ESTE SQL (la base es la que manda, no la pantalla):
--   1. BITÁCORA: cada cambio de un saldo de casco queda anotado (antes →
--      después, quién, cuándo y por dónde: Control o movimiento/baja/
--      traspaso). Si algo se pisa, se ve y se puede devolver.
--   2. RENGLÓN POR RENGLÓN: Control manda, de cada material, lo que la base
--      tenía cuando se trajo la tabla. Si la base ya tiene otra cosa (entró
--      un movimiento, una baja, un traspaso u otro guardado), NO se guarda
--      nada y dice qué material cambió.
--   3. PANTALLAS VIEJAS FUERA: una pantalla que no manda esa información
--      (una pestaña abierta desde antes, una versión en caché) no puede
--      guardar: pide recargar la página.
--
-- ORDEN: primero publicar la pantalla nueva de Casco (la que manda «antes»)
-- y DESPUÉS correr esto; si se corre antes, Control pide recargar hasta que
-- la pantalla nueva esté publicada. Se puede correr varias veces.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. BITÁCORA DE SALDOS
-- ---------------------------------------------------------------------
create table if not exists public.casco_registros_bitacora (
  id           bigint generated always as identity primary key,
  cuando       timestamptz not null default now(),
  quien        uuid,
  accion       text not null,              -- alta, cambio, borrado
  via          text not null,              -- Control (guardar) / movimiento, baja o traspaso
  fecha        date not null,
  ubicacion    text not null,
  sku          text not null,
  inv_antes    numeric, inv_despues  numeric,
  baja_antes   numeric, baja_despues numeric,
  expr_antes   text,    expr_despues text
);
create index if not exists casco_registros_bitacora_idx on public.casco_registros_bitacora (fecha, ubicacion, sku, cuando desc);

alter table public.casco_registros_bitacora enable row level security;
drop policy if exists casco_registros_bitacora_ver on public.casco_registros_bitacora;
create policy casco_registros_bitacora_ver on public.casco_registros_bitacora
  for select to authenticated using ((select public.puede_ver('/inventario/casco')));
revoke insert, update, delete on public.casco_registros_bitacora from authenticated, anon;
grant select on public.casco_registros_bitacora to authenticated;

create or replace function public.casco_registros_anotar()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_via text := coalesce(nullif(current_setting('casco.via', true), ''), 'movimiento, baja o traspaso');
begin
  if tg_op = 'INSERT' then
    insert into public.casco_registros_bitacora (quien, accion, via, fecha, ubicacion, sku, inv_despues, baja_despues, expr_despues)
    values (auth.uid(), 'alta', v_via, new.fecha, new.ubicacion, new.sku, new.inventario, new.baja, new.inv_expr);
    return new;
  elsif tg_op = 'UPDATE' then
    if old.inventario is distinct from new.inventario or old.baja is distinct from new.baja then
      insert into public.casco_registros_bitacora (quien, accion, via, fecha, ubicacion, sku, inv_antes, inv_despues, baja_antes, baja_despues, expr_antes, expr_despues)
      values (auth.uid(), 'cambio', v_via, new.fecha, new.ubicacion, new.sku, old.inventario, new.inventario, old.baja, new.baja, old.inv_expr, new.inv_expr);
    end if;
    return new;
  else
    insert into public.casco_registros_bitacora (quien, accion, via, fecha, ubicacion, sku, inv_antes, baja_antes, expr_antes)
    values (auth.uid(), 'borrado', v_via, old.fecha, old.ubicacion, old.sku, old.inventario, old.baja, old.inv_expr);
    return old;
  end if;
end $$;

drop trigger if exists casco_registros_anotar on public.casco_registros;
create trigger casco_registros_anotar after insert or update or delete on public.casco_registros
  for each row execute function public.casco_registros_anotar();

-- ---------------------------------------------------------------------
-- 2 y 3. GUARDAR DE CONTROL: renglón por renglón y sin pantallas viejas
-- ---------------------------------------------------------------------
create or replace function public.casco_guardar(p_fecha date, p_ubicacion text, p_filas jsonb, p_marca text default 'sin-marca')
returns integer language plpgsql security definer set search_path = public as $$
declare
  f jsonb; v_sku text; v_inv numeric; v_baja numeric; v_fac numeric;
  v_n integer := 0; v_skus text[] := '{}'; v_hoy date;
  v_tiene_baja boolean; v_puesto text; v_calidad text; v_ult timestamptz;
  r public.casco_registros%rowtype; v_choques text[] := '{}';
  v_ai numeric; v_ab numeric;
begin
  if not public.casco_puede_editar() then
    raise exception 'No tienes permiso para registrar casco de vidrio';
  end if;
  v_hoy := (now() at time zone 'America/Bogota')::date;
  if p_fecha is null or p_fecha > v_hoy then
    raise exception 'Esa fecha todavía no ha llegado';
  end if;
  select (baja_rotulo is not null) into v_tiene_baja
    from public.casco_ubicaciones where clave = p_ubicacion and activo;
  if v_tiene_baja is null then
    raise exception 'Esa ubicación no existe o está apagada';
  end if;
  if jsonb_typeof(coalesce(p_filas, '[]'::jsonb)) <> 'array' then
    raise exception 'Las filas tienen que venir como lista';
  end if;

  /* PANTALLA VIEJA: no manda la marca o no manda, de cada renglón, lo que había en la base. No guarda. */
  if p_marca is not distinct from 'sin-marca'
     or exists (select 1 from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) e where not (e ? 'antes')) then
    raise exception 'CHOQUE: esta pantalla de Control quedó vieja. Recarga la página (Ctrl + F5) y vuelve a teclear lo tuyo. No se guardó nada.';
  end if;

  /* NO PISAR LO QUE CAMBIÓ MIENTRAS LA TABLA ESTABA ABIERTA (toda la tabla). */
  select max(actualizado_en) into v_ult from public.casco_registros where fecha = p_fecha and ubicacion = p_ubicacion;
  if v_ult is not null and (p_marca is null or v_ult > p_marca::timestamptz) then
    raise exception 'CHOQUE: mientras tenías esta tabla abierta entraron bajas, movimientos, un traspaso o alguien la guardó. No se guardó para no borrarlo: toca «Descartar cambios» para traer lo actual y vuelve a teclear lo tuyo.';
  end if;

  /* RENGLÓN POR RENGLÓN: lo que la pantalla dice que había contra lo que hay. Si cambió y lo tuyo es distinto, no se guarda. */
  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) loop
    v_sku := btrim(coalesce(f->>'sku', ''));
    select * into r from public.casco_registros where fecha = p_fecha and ubicacion = p_ubicacion and sku = v_sku;
    if not found then continue; end if;
    v_inv  := coalesce(nullif(f->>'inventario', '')::numeric, 0);
    v_baja := case when v_tiene_baja then coalesce(nullif(f->>'baja', '')::numeric, 0) else 0 end;
    if jsonb_typeof(f->'antes') = 'object' then
      v_ai := coalesce(nullif(f->'antes'->>'inv', '')::numeric, 0);
      v_ab := coalesce(nullif(f->'antes'->>'baja', '')::numeric, 0);
    else
      v_ai := null; v_ab := null;   -- la pantalla no tenía este material ese día y la base sí
    end if;
    if (v_ai is null or round(v_ai, 2) <> round(coalesce(r.inventario, 0), 2)
        or (v_tiene_baja and round(v_ab, 2) <> round(coalesce(r.baja, 0), 2)))
       and (round(v_inv, 2) <> round(coalesce(r.inventario, 0), 2)
        or (v_tiene_baja and round(v_baja, 2) <> round(coalesce(r.baja, 0), 2))) then
      v_choques := v_choques || format('%s (tenías %s, en la base hay %s)', v_sku,
        coalesce(replace(trim(trailing '.' from to_char(v_ai, 'FM999999990.99')), '.', ','), 'nada'),
        replace(trim(trailing '.' from to_char(coalesce(r.inventario, 0), 'FM999999990.99')), '.', ','));
    end if;
  end loop;
  if array_length(v_choques, 1) > 0 then
    raise exception 'CHOQUE: estos materiales cambiaron en la base mientras tenías la tabla abierta: %. No se guardó nada: toca «Descartar cambios» y vuelve a teclear lo tuyo.', array_to_string(v_choques, '; ');
  end if;

  perform set_config('casco.via', 'Control (guardar)', true);
  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) loop
    v_sku  := btrim(coalesce(f->>'sku', ''));
    v_inv  := coalesce(nullif(f->>'inventario', '')::numeric, 0);
    v_baja := case when v_tiene_baja then coalesce(nullif(f->>'baja', '')::numeric, 0) else 0 end;
    v_puesto  := nullif(left(btrim(coalesce(f->>'puesto', '')), 120), '');
    v_calidad := nullif(left(btrim(coalesce(f->>'calidad', '')), 240), '');

    if v_sku = '' then raise exception 'Hay un renglón sin material'; end if;
    if v_sku = any(v_skus) then raise exception 'El material % está dos veces en la lista', v_sku; end if;
    -- NEGATIVOS PERMITIDOS: si ayer salieron 80 y había 26, queda -54. La pantalla lo pinta en rojo.

    v_fac := public.casco_hl_estiba(v_sku);
    if v_fac is null then
      raise exception 'El material % no tiene botellas por estiba o HL en el maestro: complétalo en Inventario → Maestro', v_sku;
    end if;

    insert into public.casco_registros as x
      (fecha, ubicacion, sku, inventario, inv_expr, baja, baja_expr, hl, hl_estiba, origen, puesto, calidad, creado_por, actualizado_por)
    values
      (p_fecha, p_ubicacion, v_sku, v_inv, nullif(btrim(coalesce(f->>'inv_expr', '')), ''),
       case when v_tiene_baja then v_baja end,
       case when v_tiene_baja then nullif(btrim(coalesce(f->>'baja_expr', '')), '') end,
       round((v_inv + v_baja) * v_fac, 4), v_fac, 'registro', v_puesto, v_calidad, auth.uid(), auth.uid())
    on conflict (fecha, ubicacion, sku) do update set
      inventario = excluded.inventario, inv_expr = excluded.inv_expr,
      baja = excluded.baja, baja_expr = excluded.baja_expr,
      hl = excluded.hl, hl_estiba = excluded.hl_estiba,
      puesto = excluded.puesto, calidad = excluded.calidad,
      origen = 'registro', actualizado_en = now(), actualizado_por = auth.uid();

    v_skus := v_skus || v_sku;
    v_n := v_n + 1;
  end loop;

  delete from public.casco_registros
   where fecha = p_fecha and ubicacion = p_ubicacion and not (sku = any(v_skus));
  perform set_config('casco.via', '', true);

  return v_n;
end $$;

notify pgrst, 'reload schema';
commit;
