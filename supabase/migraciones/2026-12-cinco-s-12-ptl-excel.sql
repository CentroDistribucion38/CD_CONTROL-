-- =====================================================================
-- 5S Y PTL · PASO 12 — EL PTL CON LOS PUNTOS DEL EXCEL «PTL CENTRO DE DISTRIBUCIÓN»
-- (Patrón Técnico Logístico · salida líneas de producción): 21 ítems de control en 5 secciones y meta 85 %
-- (el % AON del Excel). Lo anterior del PTL no se borra: se desactiva, así las inspecciones viejas quedan igual.
-- Se puede correr varias veces.
-- =====================================================================
begin;

update public.s5_formatos
   set nombre = 'PTL · Patrón Técnico Logístico',
       descripcion = 'Verificación por turno de la salida de líneas de producción: embalaje, paletizado, plástico envolvente, estiba y 5S.',
       meta = 85
 where clave = 'ptl';

/* Las secciones del Excel. Las viejas (Ubicación, FEFO, Estibas, Producto, Pasillos, Identificación) se apagan. */
update public.s5_secciones set activa = false
 where formato_id = (select id from public.s5_formatos where clave = 'ptl')
   and clave not in ('ptl_embalaje', 'ptl_paletizado', 'ptl_plastico', 'ptl_tarima', 'ptl_5s');

insert into public.s5_secciones (formato_id, clave, nombre, corto, que, orden, activa)
select f.id, x.clave, x.nombre, x.corto, x.que, x.orden, true
  from public.s5_formatos f
  cross join (values
    ('ptl_embalaje',   'Calidad de embalaje',             'EMB', 'Esquinas, abrasión, rasgaduras, litografía, humedad y encintado', 1),
    ('ptl_paletizado', 'Calidad del paletizado',          'PAL', 'Embalaje saliente, alineación, inclinación, fugas y faltantes',    2),
    ('ptl_plastico',   'Calidad del plástico envolvente', 'PLA', 'Película íntegra y a todo lo alto y ancho del pallet',            3),
    ('ptl_tarima',     'Calidad de la estiba',            'EST', 'Tarima sana y la correcta según ficha técnica',                   4),
    ('ptl_5s',         '5S',                              '5S',  'Sin mixeo, producto marbeteado y área libre de objetos',          5)
  ) as x(clave, nombre, corto, que, orden)
 where f.clave = 'ptl'
on conflict (clave) do update set nombre = excluded.nombre, corto = excluded.corto, que = excluded.que, orden = excluded.orden, activa = true;

/* Los 21 ítems de control. Los puntos viejos del PTL se apagan (no se borran). */
update public.s5_puntos set activo = false
 where formato_id = (select id from public.s5_formatos where clave = 'ptl')
   and s not in ('ptl_embalaje', 'ptl_paletizado', 'ptl_plastico', 'ptl_tarima', 'ptl_5s');

insert into public.s5_puntos (formato_id, area_id, s, pregunta, peso, exige_foto, orden)
select f.id, null, x.s, x.pregunta, 1, false, x.orden
  from public.s5_formatos f
  cross join (values
    ('ptl_embalaje',   'Ausencia de bordes o esquinas dañadas en pallet formado',          1),
    ('ptl_embalaje',   'Ausencia de empaque con signos de abrasión',                        2),
    ('ptl_embalaje',   'Ausencia de empaque con rasgaduras',                                3),
    ('ptl_embalaje',   'Ausencia de empaque con litografía dañada',                         4),
    ('ptl_embalaje',   'Ausencia de empaque con pintura, manchas, rallado o sucio',         5),
    ('ptl_embalaje',   'Ausencia de empaque húmedo',                                        6),
    ('ptl_embalaje',   'Ausencia de empaque con alas abiertas o defecto en el encintado',   7),
    ('ptl_embalaje',   'Ausencia de empaque mojado por rotura de producto al interior',     8),
    ('ptl_paletizado', 'Ausencia de pallets con embalaje saliente',                         9),
    ('ptl_paletizado', 'Ausencia de pallets con problema de alineamiento',                  10),
    ('ptl_paletizado', 'Ausencia de pallets inclinados',                                    11),
    ('ptl_paletizado', 'Ausencia de pallets con fuga de PT',                                12),
    ('ptl_paletizado', 'Ausencia de pallets con charola o caja faltante',                   13),
    ('ptl_paletizado', 'Ausencia de abrasión o daño visible en bote',                       14),
    ('ptl_plastico',   'Película íntegra, sin signos de daño',                              15),
    ('ptl_plastico',   'Película colocada a lo largo de todo el pallet',                    16),
    ('ptl_tarima',     'Ausencia de tarima dañada',                                         17),
    ('ptl_tarima',     'Tarima correcta según la ficha técnica del PT',                     18),
    ('ptl_5s',         'Los carriles están libres de revoltura (mixeo)',                    19),
    ('ptl_5s',         'Los productos están debidamente identificados o marbeteados',       20),
    ('ptl_5s',         'El área está libre de objetos (plástico, vidrio, madera, etc.)',    21)
  ) as x(s, pregunta, orden)
 where f.clave = 'ptl'
   and not exists (select 1 from public.s5_puntos p where p.formato_id = f.id and p.s = x.s and p.pregunta = x.pregunta);

commit;
notify pgrst, 'reload schema';

-- Para comprobar: deben salir 5 secciones y 21 puntos activos.
select s.orden, s.corto, s.nombre, count(p.id) as puntos
  from public.s5_secciones s
  join public.s5_formatos f on f.id = s.formato_id and f.clave = 'ptl'
  left join public.s5_puntos p on p.s = s.clave and p.activo
 where s.activa
 group by s.orden, s.corto, s.nombre order by s.orden;
