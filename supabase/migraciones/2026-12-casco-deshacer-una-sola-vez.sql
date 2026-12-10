-- =====================================================================
-- CASCO · DESHACER RESTA UNA SOLA VEZ
--
-- «Subí el archivo de bajas dos veces, lo deshice y Control quedó en 0.»
--
-- Había DOS cosas devolviendo la misma baja:
--   1. casco_quitar_baja devuelve la celda (inventario o baja) y borra la baja.
--   2. El disparador casco_bajas_revertir (BEFORE DELETE en casco_bajas) la
--      devuelve OTRA VEZ al borrarla.
-- Resultado: cada deshacer restaba el doble (y con 3 subidas/deshacer, el triple).
--
-- Ahora:
--   · casco_quitar_baja avisa al disparador (casco.sin_revertir = '1') justo
--     antes de borrar, porque ya devolvió la celda; el disparador sigue
--     sirviendo para quien borre una baja a mano.
--   · La baja se toma con FOR UPDATE: si alguien toca «Deshacer» dos veces
--     seguidas, la segunda espera a la primera, ya no encuentra la baja y no
--     resta nada.
-- Se puede correr varias veces.
-- =====================================================================
begin;

create or replace function public.casco_quitar_baja(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.casco_bajas%rowtype; v_reg public.casco_registros%rowtype;
  v_inv numeric; v_baja numeric; v_hl numeric; v_nuevo numeric; v_prev date;
begin
  if not public.casco_registrar_puede_editar() then
    raise exception 'No tienes permiso para quitar bajas de casco de vidrio';
  end if;
  -- FOR UPDATE: dos «deshacer» a la vez no pueden devolver la misma baja dos veces.
  select * into b from public.casco_bajas where id = p_id for update;
  if not found then return; end if;   -- ya la quitó otro (o el mismo clic repetido): no hay nada que devolver

  if b.destino = 'registro' then
    perform set_config('casco.sin_revertir', '1', true);
    delete from public.casco_bajas where id = p_id;
    perform set_config('casco.sin_revertir', '', true);
    return;
  end if;

  select * into v_reg from public.casco_registros
   where fecha = b.fecha and ubicacion = b.ubicacion and sku = b.sku
   for update;
  if found then
    v_inv := coalesce(v_reg.inventario, 0); v_baja := coalesce(v_reg.baja, 0);
    v_hl := coalesce(v_reg.hl_estiba, public.casco_hl_estiba(b.sku));
    if b.destino = 'inventario' then
      v_nuevo := v_inv - b.estibas;
      update public.casco_registros set
        inventario = v_nuevo, inv_expr = public.casco_quitar_termino(v_reg.inv_expr, b.estibas),
        hl = round((v_nuevo + v_baja) * coalesce(v_hl, 0), 4), actualizado_en = now()
       where id = v_reg.id
       returning * into v_reg;
    else
      v_nuevo := v_baja - b.signo * b.estibas;
      update public.casco_registros set
        baja = v_nuevo, baja_expr = public.casco_quitar_termino(v_reg.baja_expr, b.signo * b.estibas),
        hl = round((v_inv + v_nuevo) * coalesce(v_hl, 0), 4), actualizado_en = now()
       where id = v_reg.id
       returning * into v_reg;
    end if;

    -- SIN RESTOS: si la baja había creado la celda y ya quedó vacía, se va.
    if coalesce(v_reg.inventario, 0) = 0 and coalesce(v_reg.baja, 0) = 0
       and coalesce(btrim(v_reg.inv_expr), '') = '' and coalesce(btrim(v_reg.baja_expr), '') = '' then
      select max(fecha) into v_prev from public.casco_registros
       where ubicacion = b.ubicacion and fecha < b.fecha;
      if not exists (select 1 from public.casco_registros
                      where ubicacion = b.ubicacion and sku = b.sku and fecha = v_prev)
         and not exists (select 1 from public.casco_movimientos m
                          where m.fecha = b.fecha and m.sku = b.sku
                            and (m.ubic_origen = b.ubicacion or m.ubic_destino = b.ubicacion)) then
        delete from public.casco_registros where id = v_reg.id;
      end if;
    end if;
  end if;

  -- La celda YA se devolvió arriba: el disparador de borrado no la vuelve a devolver.
  perform set_config('casco.sin_revertir', '1', true);
  delete from public.casco_bajas where id = p_id;
  perform set_config('casco.sin_revertir', '', true);
end $$;
grant execute on function public.casco_quitar_baja(uuid) to authenticated;

commit;
