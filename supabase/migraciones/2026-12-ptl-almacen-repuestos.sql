-- =====================================================================
-- PTL · ALMACÉN DE REPUESTOS con sus propias preguntas.
-- Las 21 preguntas generales del PTL son de producción (embalaje, paletizado, plástico, tarima): no aplican a un
-- almacén de repuestos. Desde ahora (cinco-s.ts · checklistDe) un área que tiene preguntas propias en un formato
-- responde SOLO las suyas; las que no tienen, siguen con las generales (BODEGA 38 queda igual).
-- Mismo estilo de la PTL: frases cortas que se marcan Cumple / No cumple / N/A, agrupadas por sección.
--   REC Recepción · UBI Almacenamiento y ubicación · IDE Identificación y registro ·
--   CON Conservación · SEG Seguridad · 5S
-- Se puede correr varias veces (no duplica secciones ni preguntas).
-- =====================================================================
begin;

insert into public.s5_secciones (formato_id, clave, nombre, corto, que, orden, activa)
select f.id, x.clave, x.nombre, x.corto, x.que, x.orden, true
  from public.s5_formatos f
  cross join (values
    ('rep_recepcion',   'Recepción de repuestos',       'REC', 'Verificado contra el documento, ingresado al sistema y lo no conforme en cuarentena', 6),
    ('rep_ubicacion',   'Almacenamiento y ubicación',   'UBI', 'Cada código en su ubicación, sin mezcla, sin piso y sin sobrecarga', 7),
    ('rep_identif',     'Identificación y registro',    'IDE', 'Ubicaciones y repuestos rotulados; físico igual al sistema', 8),
    ('rep_conserva',    'Conservación de repuestos',    'CON', 'Sin óxido ni golpes, protegidos y dentro de su vida útil', 9),
    ('rep_seguridad',   'Seguridad del almacén',        'SEG', 'Estanterías sanas, químicos controlados y emergencias despejadas', 10),
    ('rep_5s',          '5S',                           '5S',  'Pasillos libres, sin innecesarios y limpio', 11)
  ) as x(clave, nombre, corto, que, orden)
 where f.clave = 'ptl'
on conflict (clave) do update set nombre = excluded.nombre, corto = excluded.corto, que = excluded.que, orden = excluded.orden, activa = true;

create temp table rep_ptl (s text, pregunta text, orden int) on commit drop;
insert into rep_ptl (s, pregunta, orden) values
  ('rep_recepcion', 'Repuestos recibidos verificados contra la orden de compra o documento de entrada (código, cantidad y estado)', 1),
  ('rep_recepcion', 'Ausencia de repuestos recibidos sin ingreso en el sistema (SAP)', 2),
  ('rep_recepcion', 'Ausencia de repuestos dañados o no conformes sin identificar ni separar en cuarentena', 3),
  ('rep_recepcion', 'Zona de recibo despejada, sin repuestos pendientes por ubicar al cierre del turno', 4),
  ('rep_ubicacion', 'Cada repuesto está en la ubicación que indica el sistema', 5),
  ('rep_ubicacion', 'Ausencia de repuestos en el piso, en pasillos o fuera de estantería', 6),
  ('rep_ubicacion', 'Ausencia de mezcla de códigos en una misma ubicación', 7),
  ('rep_ubicacion', 'Estanterías sin sobrecarga, con la carga máxima visible y respetada', 8),
  ('rep_ubicacion', 'Repuestos pesados o voluminosos ubicados en los niveles bajos', 9),
  ('rep_identif',   'Ubicaciones (estantería, nivel y posición) rotuladas y legibles', 10),
  ('rep_identif',   'Repuestos identificados con código SAP y descripción legible', 11),
  ('rep_identif',   'Ausencia de diferencias entre el físico y el sistema en los códigos revisados (muestreo de 3 códigos)', 12),
  ('rep_identif',   'Repuestos críticos identificados y con existencia dentro de su mínimo y máximo', 13),
  ('rep_conserva',  'Ausencia de repuestos con óxido, golpes o empaque original dañado', 14),
  ('rep_conserva',  'Rodamientos, sellos y componentes electrónicos en su empaque original, protegidos de polvo y humedad', 15),
  ('rep_conserva',  'Repuestos con vida útil (sellos, empaques, lubricantes, químicos) vigentes y despachados por FEFO', 16),
  ('rep_conserva',  'Repuestos usados, reparados o para garantía separados e identificados de los nuevos', 17),
  ('rep_seguridad', 'Estanterías ancladas y sin daños estructurales (parales o vigas golpeadas)', 18),
  ('rep_seguridad', 'Químicos y lubricantes con hoja de seguridad disponible y en contención antiderrame', 19),
  ('rep_seguridad', 'Extintores, salidas de emergencia y tableros eléctricos libres de obstáculos', 20),
  ('rep_seguridad', 'Escaleras y equipos para alcanzar niveles altos disponibles y en buen estado', 21),
  ('rep_5s',        'Pasillos demarcados y libres de objetos', 22),
  ('rep_5s',        'Área libre de material innecesario u obsoleto sin disposición', 23),
  ('rep_5s',        'Pisos, estanterías y mesas de trabajo limpios', 24);

insert into public.s5_puntos (formato_id, area_id, s, pregunta, peso, exige_foto, orden, activo)
select f.id, a.id, r.s, r.pregunta, 1, false, r.orden, true
  from rep_ptl r
  cross join public.s5_formatos f
  cross join public.s5_areas a
 where f.clave = 'ptl' and upper(btrim(a.nombre)) = 'ALMACEN DE REPUESTOS'
   and not exists (select 1 from public.s5_puntos p
                    where p.formato_id = f.id and p.area_id = a.id and p.s = r.s and p.pregunta = r.pregunta);

update public.s5_puntos p set activo = true, orden = r.orden
  from rep_ptl r, public.s5_areas a
 where p.formato_id = (select id from public.s5_formatos where clave = 'ptl')
   and p.area_id = a.id and upper(btrim(a.nombre)) = 'ALMACEN DE REPUESTOS'
   and p.s = r.s and p.pregunta = r.pregunta;

-- Al guardar, el servidor exige el mismo checklist que ve la pantalla: si el área tiene preguntas propias en el
-- formato, solo esas; si no, las generales. (Se reescribe s5_guardar cambiando únicamente esa condición.)
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.s5_guardar(jsonb)'::regprocedure);
  if position('x.area_id = v_area.id' in d) = 0 then
    d := replace(d, '(area_id is null or area_id = v_area.id)',
      '(area_id = v_area.id or (area_id is null and not exists (select 1 from public.s5_puntos x where x.activo and x.formato_id = v_fmt.id and x.area_id = v_area.id)))');
    execute d;
  end if;
end $do$;

commit;
notify pgrst, 'reload schema';
