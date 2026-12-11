-- =====================================================================
-- BODEGA 3D · EL CONTEO DE UN DÍA.
--
-- «Debe mostrar siempre el del día; si quiero ver otro, selecciono la fecha.»
-- La Bodega 3D ya no mezcla fechas: muestra lo contado ESE día (hora de
-- Colombia). De cada ubicación vale el último recorrido cerrado de ese día que
-- la contó; lo que no se contó ese día queda sin conteo. Lo retirado después
-- del conteo y antes de terminar ese día no cuenta.
--
-- bodega3d_dias: los días con conteos cerrados de la bodega (últimos 120), para
-- la lista de fechas.
-- =====================================================================
create or replace function public.bodega3d_foto_dia(p_dia date, p_bodega uuid default null)
returns setof public.v_bodega3d_foto
language sql stable security invoker set search_path = public as $$
with l as (
  select v.*, coalesce(c.enviado_en, c.cerrado_en, c.iniciado_en, c.creado_en) as t_recorrido
  from public.v_conteo_fefo v
  join public.conteos c on c.id = v.conteo_id
  where v.estado = 'cerrado' and v.ubicacion_id is not null
    and (p_bodega is null or c.bodega_id = p_bodega)
    and (coalesce(c.enviado_en, c.cerrado_en, c.iniciado_en, c.creado_en) at time zone 'America/Bogota')::date = p_dia
), r as (
  select l.*, dense_rank() over (partition by l.ubicacion_id order by l.t_recorrido desc, l.conteo_id desc) as orden
  from l
)
select r.id, r.conteo_id, r.conteo, r.t_recorrido, r.ubicacion_id, r.ubicacion, r.calle, r.modulo, r.lado, r.capacidad,
       r.producto_id, r.codigo, r.material, r.tipo_material, r.familia, r.estado_envase,
       r.estibas, r.cajas, r.saldo, r.total_cajas,
       (coalesce(r.estibas, 0) + case when coalesce(r.factor_estibado, 0) > 0
          then (coalesce(r.cajas, 0) + coalesce(r.saldo, 0))::numeric / r.factor_estibado else 0 end)::numeric(12, 2) as estibas_eq,
       r.vencimiento, r.dias_para_vencer, r.dias_para_salir, r.averia, r.pnc, r.conto, r.contado_en
from r
where r.orden = 1
  and not exists (
    select 1 from public.conteo_retirados x
    where x.ubicacion_id = r.ubicacion_id and x.producto_id = r.producto_id
      and x.venc_dia is not distinct from r.venc_dia and x.venc_mes is not distinct from r.venc_mes
      and x.venc_anio is not distinct from r.venc_anio
      and coalesce(x.estado_envase, '') = coalesce(r.estado_envase, '')
      and x.averia = r.averia and x.pnc = r.pnc
      and x.retirado_en > coalesce(r.contado_en, r.t_recorrido)
      and x.retirado_en < ((p_dia + 1)::timestamp at time zone 'America/Bogota'))
/* El orden va aquí y no en la llamada: PostgREST no deja ordenar por una columna del resultado de una función que
   devuelve las filas de una vista («column v_bodega3d_foto.id does not exist»), y sin orden las páginas no son estables. */
order by r.id
$$;

create or replace function public.bodega3d_dias(p_bodega uuid default null)
returns table (dia date, recorridos int, ubicaciones int)
language sql stable security invoker set search_path = public as $$
  select (coalesce(c.enviado_en, c.cerrado_en, c.iniciado_en, c.creado_en) at time zone 'America/Bogota')::date as dia,
         count(distinct v.conteo_id)::int, count(distinct v.ubicacion_id)::int
  from public.v_conteo_fefo v
  join public.conteos c on c.id = v.conteo_id
  where v.estado = 'cerrado' and v.ubicacion_id is not null
    and (p_bodega is null or c.bodega_id = p_bodega)
    and coalesce(c.enviado_en, c.cerrado_en, c.creado_en) > now() - interval '120 days'
  group by 1
  order by 1 desc
$$;

grant execute on function public.bodega3d_foto_dia(date, uuid) to authenticated;
grant execute on function public.bodega3d_dias(uuid) to authenticated;
