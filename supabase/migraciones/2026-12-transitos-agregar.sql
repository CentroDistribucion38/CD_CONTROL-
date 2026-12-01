-- =====================================================================
-- TRÁNSITOS · DATOS — AGREGAR FILAS A LA ZLTIC PEGANDO DE EXCEL
-- Toolbox de la hoja ZLTIC: material, descripción, cantidad y destino. Entran con entrega «MANUAL» y posición
-- consecutiva (0010, 0020…), y quedan en la bitácora como agregadas. Requiere 2026-12-transitos-datos.sql.
-- Se puede correr varias veces.
-- =====================================================================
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
