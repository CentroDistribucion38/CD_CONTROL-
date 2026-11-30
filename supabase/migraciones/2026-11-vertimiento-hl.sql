-- =====================================================================
-- INVENTARIO · VERTIMIENTO — EL HL CUANDO EL MAESTRO NO LO SABE
--
-- El HL por caja sale del maestro (unidades por caja × HL o contenido). Si al maestro le falta ese dato para un SKU,
-- se usa el HL que trae el propio Excel del inventario (columna «HL» de BASE TD), guardado al cargarlo. Así el pendiente,
-- el tablero y lo vertido no quedan en cero HL por un dato que falta en el maestro.
-- Correr después de 2026-11-vertimiento-traslado.sql. Se puede correr varias veces.
-- =====================================================================
begin;

create or replace function public.vert_hl_caja(p_sku text)
returns numeric language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select coalesce(nullif(p.unidades_por_caja, 0) * nullif(p.hl, 0),
                     nullif(p.unidades_por_caja, 0) * nullif(p.contenido, 0) / 100000.0,
                     nullif(p.unidades_por_caja, 0)::numeric / nullif(p.unidades_x_hl, 0))
       from public.productos p where p.sku = p_sku limit 1),
    (select max(e.hl_caja) from public.vert_entradas e where e.sku = p_sku and e.hl_caja > 0))
$$;
grant execute on function public.vert_hl_caja(text) to authenticated;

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
    v_hl := coalesce(public.vert_hl_caja(btrim(f->>'sku')), nullif((f->>'hl_caja')::numeric, 0));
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

/* Lo ya cargado sin HL toma el del maestro si ahora lo tiene. */
update public.vert_entradas e set hl_caja = public.vert_hl_caja(e.sku), hl = round(e.cajas * public.vert_hl_caja(e.sku), 4)
 where (e.hl_caja is null or e.hl_caja = 0) and public.vert_hl_caja(e.sku) is not null;

notify pgrst, 'reload schema';
commit;
select 'OK · HL con respaldo del archivo' as resultado;
