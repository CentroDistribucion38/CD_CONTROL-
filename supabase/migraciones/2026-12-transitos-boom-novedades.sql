-- =====================================================================
-- TRÁNSITOS · NOVEDADES · EL BOOM SE LEE DESDE TRÁNSITOS
-- En «Llegó otro material» se puede poner un boom (p. ej. 550283 · 1.080 cajas) y se desarma solo en caja, envase y
-- estibas con el maestro de Verificación (recibo_materiales). Quien ve Tránsitos necesita LEER ese maestro (solo leer:
-- se sigue editando en Verificación › Maestro). Se puede correr varias veces.
-- =====================================================================
drop policy if exists recibo_materiales_ver_tr on public.recibo_materiales;
create policy recibo_materiales_ver_tr on public.recibo_materiales for select to authenticated using ((select public.tr_ve()));

-- Comprobación: los booms que se pueden desarmar (deben salir 17 o más).
select count(*) as booms_con_caja from public.recibo_materiales where boom is not null and boom_caja is not null and boom_unidades is not null;
