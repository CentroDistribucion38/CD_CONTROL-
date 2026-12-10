-- =====================================================================
-- BODEGA 3D · LA FOTO DE LA BODEGA: lo último contado en cada ubicación.
--
-- De cada ubicación valen los renglones del ÚLTIMO recorrido enviado que la
-- contó (si ese recorrido la contó en varios renglones, se suman); los de antes ya no describen lo
-- que hay. Lo retirado después del conteo (conteo_retirados) no cuenta.
-- Solo recorridos cerrados de los últimos 120 días.
--
-- estibas_eq: estibas + (cajas + saldo) / factor de estibado — lo que ocupa
-- en el piso, comparable con la capacidad del maestro (en estibas).
-- =====================================================================
create or replace view public.v_bodega3d_foto as
with l as (
  select v.*, coalesce(c.enviado_en, c.cerrado_en, c.iniciado_en, c.creado_en) as t_recorrido
  from public.v_conteo_fefo v
  join public.conteos c on c.id = v.conteo_id
  where v.estado = 'cerrado' and v.ubicacion_id is not null
    and coalesce(c.enviado_en, c.cerrado_en, c.creado_en) > now() - interval '120 days'
), r as (
  select l.*, dense_rank() over (partition by l.ubicacion_id
                                  order by l.t_recorrido desc, l.conteo_id desc) as orden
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
      and x.retirado_en > coalesce(r.contado_en, r.t_recorrido));

grant select on public.v_bodega3d_foto to authenticated;
