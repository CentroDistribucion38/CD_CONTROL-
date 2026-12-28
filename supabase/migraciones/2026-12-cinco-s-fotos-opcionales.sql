-- =====================================================================
-- 5S · LAS FOTOS YA NO SON OBLIGATORIAS
-- Los 7 puntos que exigían foto (3 de «5S · Auditoría del territorio (MAZ)» y 4 de «PTL · Patrón Técnico Logístico»)
-- dejan de exigirla: la foto se puede tomar igual, pero la inspección se guarda sin ella.
-- Si algún punto la debe volver a exigir, se marca otra vez en el Maestro de 5S. Se puede correr más de una vez.
-- =====================================================================
update public.s5_puntos set exige_foto = false where exige_foto;

-- Verificación: debe salir un solo renglón, exige_foto = false
select exige_foto, count(*) as puntos from public.s5_puntos group by exige_foto;
