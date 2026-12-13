-- PRODUCTO · ANÁLISIS DE DIFERENCIA: también el inventario FISCAL
-- «Ayúdame a que se vea el del fiscal también.» Lo contado del fiscal se lee igual que el del cíclico
-- (Bavaria suma, el operador es para comparar). Solo cambia la revisión del tipo. Se puede correr dos veces.
create or replace function public.inv_ciclico_conteo(p_fiscal uuid)
 returns table(equipo text, hoja integer, ubicacion text, sku text, material text, familia text, unidades bigint, unidades_por_caja integer)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if not public.inv_ciclico_ve() then
    raise exception 'Ver lo contado del cíclico requiere el permiso «Análisis de diferencia» o «Cíclico» de Producto (Roles)';
  end if;
  if not exists (select 1 from public.inv_fiscales where id = p_fiscal and tipo in ('CICLICO', 'FISCAL')) then
    raise exception 'Ese inventario no existe.';
  end if;
  return query
  select m.equipo, h.numero, u.clave, p.sku, p.nombre, p.familia,
         sum(public.inv_fiscal_tu(c.estibas, c.saldo, c.cajas, c.unidades, p.cajas_por_estiba, p.unidades_por_caja))::bigint,
         max(public.inv_fiscal_upc(p.unidades_por_caja))
    from public.inv_fiscal_conteos c
    join public.inv_fiscal_hojas h on h.id = c.hoja_id
    join public.inv_fiscal_miembros m on m.hoja_id = c.hoja_id and m.user_id = c.contado_por
    join public.productos p on p.id = c.producto_id
    join public.ubicaciones u on u.id = c.ubicacion_id
   where h.fiscal_id = p_fiscal
   group by m.equipo, h.numero, u.clave, p.sku, p.nombre, p.familia
   order by p.sku, u.clave;
end $function$;
