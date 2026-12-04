-- =====================================================================
-- 5S y PTL · el formato 5S queda con los 28 ítems del formulario MAZ_5S (rutina «Realizar auditoría 5S del
-- territorio seleccionado»), cada uno Sí / No, repartidos en las cinco S en el orden del formulario:
--   1S Clasificar 1–6 · 2S Ordenar 7–13 · 3S Limpiar 14–18 · 4S Estandarizar 19–22 · 5S Disciplina 23–28.
-- Meta 80 % (la misma que pide el formulario para el promedio de las últimas 3 auditorías).
-- Los puntos anteriores del 5S se desactivan, no se borran: las inspecciones viejas se siguen viendo igual.
-- Se puede correr varias veces.
-- =====================================================================
begin;

update public.s5_formatos
   set nombre = '5S · Auditoría del territorio (MAZ)',
       descripcion = 'Auditoría 5S del territorio seleccionado, formulario MAZ_5S: 28 preguntas Sí / No. Las desviaciones menores se corrigen de inmediato y las mayores se gestionan.',
       meta = 80
 where clave = '5s';

update public.s5_secciones set nombre = 'Clasificar',   corto = '1S', orden = 1, activa = true where clave = 'clasificar'   and formato_id = (select id from public.s5_formatos where clave = '5s');
update public.s5_secciones set nombre = 'Ordenar',      corto = '2S', orden = 2, activa = true where clave = 'ordenar'      and formato_id = (select id from public.s5_formatos where clave = '5s');
update public.s5_secciones set nombre = 'Limpiar',      corto = '3S', orden = 3, activa = true where clave = 'limpiar'      and formato_id = (select id from public.s5_formatos where clave = '5s');
update public.s5_secciones set nombre = 'Estandarizar', corto = '4S', orden = 4, activa = true where clave = 'estandarizar' and formato_id = (select id from public.s5_formatos where clave = '5s');
update public.s5_secciones set nombre = 'Disciplina',   corto = '5S', orden = 5, activa = true where clave = 'disciplina'   and formato_id = (select id from public.s5_formatos where clave = '5s');

-- Solo valen los 28 del MAZ: todo lo demás del 5S se apaga (también los puntos propios de un área).
update public.s5_puntos set activo = false
 where formato_id = (select id from public.s5_formatos where clave = '5s');

create temp table maz_5s (s text, pregunta text, orden int) on commit drop;
insert into maz_5s (s, pregunta, orden) values
    ('clasificar',   '¿El área está libre de exceso de pertenencias personales (mochilas, etc.) y de exceso de EPP?', 1),
    ('clasificar',   '¿Se cuenta con layout del área?', 2),
    ('clasificar',   '¿Se cuenta con una RACI de actividades?', 3),
    ('clasificar',   '¿Se cuenta con una lista de verificación de actividades?', 4),
    ('clasificar',   '¿Las herramientas de limpieza necesarias están disponibles y son suficientes? Deben cumplir el estándar de Seguridad Alimentaria de Calidad.', 5),
    ('clasificar',   '¿El área está libre de materiales, repuestos o documentos innecesarios? Si no, corregir de inmediato.', 6),
    ('ordenar',      '¿Hay una forma sistemática / estandarizada de control de las herramientas que usa el personal?', 7),
    ('ordenar',      '¿Las herramientas de trabajo necesarias están disponibles y son suficientes? Las de Mantenimiento Autónomo siempre disponibles y completas.', 8),
    ('ordenar',      '¿Los lugares de almacenamiento están claramente marcados para indicar la ubicación de los artículos? (No pared, ventanas, piso, máquina.)', 9),
    ('ordenar',      '¿Los elementos se almacenan de una manera que hace que el área sea segura?', 10),
    ('ordenar',      '¿Los elementos están segregados / clasificados y almacenados en contenedores o cajones según corresponda?', 11),
    ('ordenar',      '¿Las herramientas de trabajo están en el lugar adecuado, son de fácil acceso y todos las conocen?', 12),
    ('ordenar',      '¿Los archivos, carpetas, cajas y armarios están identificados y etiquetados, y coincide con el contenido?', 13),
    ('limpiar',      '¿Los suministros de limpieza se guardan en un lugar accesible solo para quienes los usan? (Verificar candado y que se cuente con la llave.)', 14),
    ('limpiar',      '¿Están limpios los interiores de gabinetes y cajones, mostradores, escritorios y equipos? Si no, corregir de inmediato.', 15),
    ('limpiar',      '¿Hay suficientes recipientes con tapa para residuos, identificados y en lugares adecuados?', 16),
    ('limpiar',      '¿Pisos limpios, sin daños, secos y sin riesgo de tropiezos o resbalones? ¿Paredes, techos y lámparas limpios?', 17),
    ('limpiar',      '¿El área está libre de deficiencias de mantenimiento por tratar (fugas, óxido, pintura, etc.)?', 18),
    ('estandarizar', '¿Hay un mapa de 5S / territorio del área con dueño asignado, actualizado y que corresponde a la realidad?', 19),
    ('estandarizar', '¿Se ha desarrollado, comunicado y publicado una RACI para 5S?', 20),
    ('estandarizar', '¿Los equipos, herramientas, documentos, muebles y mesas están en buen estado de conservación?', 21),
    ('estandarizar', '¿Existe un programa de limpieza y estándares de 5S en el área?', 22),
    ('disciplina',   '¿Las 5S se tratan en las reuniones de cambio de turno o departamentales?', 23),
    ('disciplina',   '¿Hay un programa de auditoría y se cumple? ¿Se conoce el estatus de cumplimiento y la calificación obtenida?', 24),
    ('disciplina',   '¿Se corrigieron los hallazgos de la última auditoría? ¿Se conoce el Plan de Acción de 5S?', 25),
    ('disciplina',   '¿Se cumplen los programas de limpieza y los checklist para mantener las 5S en el área?', 26),
    ('disciplina',   '¿Se han compartido las auditorías pasadas con los operadores del área? (Preguntar al operador del territorio por el estatus de 5S.)', 27),
    ('disciplina',   '¿El promedio de las últimas 3 auditorías es igual o superior a 80 %? Si no se conoce, es No.', 28)
;

-- Los 28 del MAZ: se crean si faltan y quedan activos con su orden (sin repetirse si se corre otra vez).
insert into public.s5_puntos (formato_id, area_id, s, pregunta, peso, exige_foto, orden, activo)
select f.id, null, m.s, m.pregunta, 1, false, m.orden, true
  from maz_5s m cross join public.s5_formatos f
 where f.clave = '5s'
   and not exists (select 1 from public.s5_puntos p
                    where p.formato_id = f.id and p.area_id is null and p.s = m.s and p.pregunta = m.pregunta);

update public.s5_puntos p set activo = true, orden = m.orden
  from maz_5s m
 where p.formato_id = (select id from public.s5_formatos where clave = '5s')
   and p.area_id is null and p.s = m.s and p.pregunta = m.pregunta;

commit;
notify pgrst, 'reload schema';
