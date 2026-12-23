-- =====================================================================
-- CARNAVAL · AG71 · CONTADORES DEL FISCAL DE DICIEMBRE 2026
-- La planilla «CARNAVAL · AG71» (los pallets de AG71) la contaron los mismos
-- de BTS y Exportación: operador logístico CRISTIAN ARRIETA y Bavaria
-- MELISA RODAS. Se guarda en el cierre del balance de Carnaval (AG07) del
-- 12/12 como «contadores_ag71»; la hoja CARNAVAL sigue con FP y SANTIAGO.
-- No cambia cantidades. Se puede correr más de una vez.
-- =====================================================================
update public.cuadre_sap
   set cierre = cierre || '{"contadores_ag71": {"ol": "CRISTIAN ARRIETA", "bav": "MELISA RODAS"}}'::jsonb
 where almacen = 'AG07' and fecha = '2026-12-12' and cierre is not null;

-- Verificación: 1 renglón; contadores = FP / SANTIAGO y contadores_ag71 = CRISTIAN ARRIETA / MELISA RODAS
select fecha, cierre->'contadores' as carnaval, cierre->'contadores_ag71' as ag71
  from public.cuadre_sap where almacen = 'AG07' and fecha = '2026-12-12';
