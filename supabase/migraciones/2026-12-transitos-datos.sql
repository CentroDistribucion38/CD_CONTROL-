-- =====================================================================
-- TRÁNSITOS · DATOS — corregir a mano lo que se cargó de SAP (ZLTIC, ZCR1 y ZEXI)
--
-- «En la ZLTIC a veces hay cantidades que dan 0 y son error de SAP: yo valido y la debo poder modificar.»
-- Pantalla Inventario › Tránsitos › Datos: cada transacción como hoja de Excel (filtrar, ordenar, editar, borrar).
--
-- · Las tablas siguen cerradas para escribir directo: se cambian SOLO por estas dos funciones, que revisan el
--   permiso (Datos o Cargar en «editar»), la tabla y la columna, y guardan quién cambió qué (tr_datos_correcciones).
-- · Ojo: la ZLTIC se REEMPLAZA en cada carga; lo corregido vale hasta que se vuelva a subir.
-- Incluye también la columna correos_pt del correo. Se puede correr varias veces.
-- =====================================================================

alter table public.tr_correo add column if not exists correos_pt text[] not null default '{}';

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
