-- =====================================================================
-- VERIFICACIÓN · los tipos de vehículo reales y sus posiciones (estibas = columnas a lo largo × 4).
--   36 posiciones (9 a lo largo): S3, S5, S6, S7, S8
--   40 posiciones (10 a lo largo): S10, SP, SE, SPLT
--   Socio: hay de 36 y de 40
-- El «Sider · 36» genérico se apaga (no se borra: los camiones viejos lo siguen mostrando). Se puede correr varias veces.
-- =====================================================================
insert into public.recibo_tipos_vh (clave, nombre, columnas, activo, orden) values
  ('s3',   'S3',   9,  true, 1),
  ('s5',   'S5',   9,  true, 2),
  ('s6',   'S6',   9,  true, 3),
  ('s7',   'S7',   9,  true, 4),
  ('s8',   'S8',   9,  true, 5),
  ('s10',  'S10',  10, true, 6),
  ('sp',   'SP',   10, true, 7),
  ('se',   'SE',   10, true, 8),
  ('splt', 'SPLT', 10, true, 9),
  ('socio36', 'Socio', 9,  true, 10),
  ('socio40', 'Socio', 10, true, 11)
on conflict (clave) do update set nombre = excluded.nombre, columnas = excluded.columnas, activo = true, orden = excluded.orden;

update public.recibo_tipos_vh set activo = false, orden = 99 where clave = 'sider';
notify pgrst, 'reload schema';
