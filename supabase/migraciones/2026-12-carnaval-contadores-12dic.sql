-- =====================================================================
-- CARNAVAL · CONTADORES DEL INVENTARIO FÍSICO DEL SÁBADO 12/12/2026
-- La planilla de conteo del fiscal de diciembre trae la hoja «CARNAVAL»
-- armada con el balance AG07 de ese día. Esto le pone los contadores:
-- operador logístico FP y Bavaria SANTIAGO. Solo agrega ese dato al cierre
-- del balance; no cambia cantidades. Se puede correr más de una vez.
-- =====================================================================
update public.cuadre_sap
   set cierre = cierre || '{"contadores": {"ol": "FP", "bav": "SANTIAGO"}}'::jsonb
 where almacen = 'AG07' and fecha = '2026-12-12' and cierre is not null;

-- Verificación: debe salir 1 renglón con FP y SANTIAGO
select fecha, cierre->'contadores' as contadores from public.cuadre_sap where almacen = 'AG07' and fecha = '2026-12-12';
