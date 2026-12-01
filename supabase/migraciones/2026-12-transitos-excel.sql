-- =====================================================================
-- TRÁNSITOS · LA TABLA COMO EXCEL
-- Guardar celda por celda: cada renglón con SU tipo, causal y observación (lo que se escribe, pega o rellena).
-- tipo_id vacío = el renglón queda sin novedad. Se puede correr varias veces.
-- =====================================================================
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
