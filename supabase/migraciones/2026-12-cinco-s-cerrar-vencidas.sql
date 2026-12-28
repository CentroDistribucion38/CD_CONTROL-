-- =====================================================================
-- 5S · CRONOGRAMA · CERRAR LAS VENCIDAS («NO SE HIZO»)
-- Una auditoría vencida se puede CERRAR: queda «No se hizo», sale de lo pendiente (ya no se ofrece para
-- inspeccionar) y cuenta en contra en el cumplimiento del plan y en el de la persona que la tenía.
-- «Reabrir» la deja vencida otra vez. Si la inspección se hizo, sigue saliendo «Hecha». Se puede correr más de una vez.
-- =====================================================================
begin;

alter table public.s5_cronograma add column if not exists cerrada_el timestamptz;

create or replace view public.v_s5_cronograma with (security_invoker = true) as
SELECT c.id,
    c.area_id,
    c.auditor_id,
    c.actividad,
    c.desde,
    c.hasta,
    c.prioridad,
    c.nota,
    c.cancelada,
    c.creado,
    c.creado_por,
    a.nombre AS area,
    r.nombre AS auditor,
    h.id AS inspeccion_id,
    h.fecha AS hecha_el,
    h.cumplimiento,
    h.meta,
        CASE
            WHEN c.cancelada THEN 'cancelada'::text
            WHEN h.id IS NOT NULL THEN 'hecha'::text
            WHEN c.cerrada_el IS NOT NULL THEN 'no_hecha'::text
            WHEN c.hasta < (now() AT TIME ZONE 'America/Bogota'::text)::date THEN 'vencida'::text
            WHEN c.desde <= (now() AT TIME ZONE 'America/Bogota'::text)::date THEN 'en_curso'::text
            ELSE 'programada'::text
        END AS estado,
    c.formato_id,
    f.nombre AS formato,
    f.clave AS formato_clave,
    c.cerrada_el
   FROM s5_cronograma c
     JOIN s5_areas a ON a.id = c.area_id
     LEFT JOIN s5_responsables r ON r.id = c.auditor_id
     LEFT JOIN s5_formatos f ON f.id = c.formato_id
     LEFT JOIN LATERAL ( SELECT i.id,
            i.fecha,
            i.cumplimiento,
            i.meta
           FROM s5_inspecciones i
          WHERE i.cronograma_id = c.id OR i.cronograma_id IS NULL AND i.area_id = c.area_id AND i.fecha >= c.desde AND i.fecha <= c.hasta AND (c.formato_id IS NULL OR i.formato_id = c.formato_id)
          ORDER BY (i.cronograma_id = c.id) DESC NULLS LAST, i.fecha, i.creado
         LIMIT 1) h ON true;
grant select on public.v_s5_cronograma to authenticated;

commit;

-- Verificación: estados del cronograma (una vencida que se cierre pasa a no_hecha)
select estado, count(*) from public.v_s5_cronograma group by estado order by estado;
