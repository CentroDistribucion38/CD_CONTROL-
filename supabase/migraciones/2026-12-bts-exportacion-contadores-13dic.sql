-- =====================================================================
-- BTS (AG16) y EXPORTACIÓN (AG17) · CONTADORES DEL FISCAL DE DICIEMBRE 2026
-- En las planillas del fiscal del 13/12, las hojas «BTS · AG16» y
-- «EXPORTACIÓN · AG17» salen de la ZEXI guardada en el Cuadre SAP. Esto les
-- pone los contadores: operador logístico ARRIETA y Bavaria MELISA.
-- Solo agrega ese dato al cierre del balance; no cambia cantidades.
-- Se puede correr más de una vez.
-- =====================================================================
update public.cuadre_sap
   set cierre = cierre || '{"contadores": {"ol": "ARRIETA", "bav": "MELISA"}}'::jsonb
 where cierre is not null
   and ((almacen = 'AG16' and fecha = '2026-12-12') or (almacen = 'AG17' and fecha = '2026-12-13'));

-- Verificación: 2 renglones con ARRIETA y MELISA
select almacen, fecha, cierre->'contadores' as contadores from public.cuadre_sap
 where (almacen = 'AG16' and fecha = '2026-12-12') or (almacen = 'AG17' and fecha = '2026-12-13');
