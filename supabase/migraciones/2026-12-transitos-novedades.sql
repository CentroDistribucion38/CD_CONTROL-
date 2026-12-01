-- =====================================================================
-- TRÁNSITOS · LAS NOVEDADES DE VERDAD
-- Transporte (Siniestro · Novedad mecánica · Sin arribar) · Producto · Facturación (Troque · Sobrante · Faltante ·
-- Duplicado) · Revisión (Archivo · Báscula · Repuestos · Maquila) · Pendiente ingreso SAP · En tránsito · San Andrés.
-- Lo que ya se hubiera puesto con la lista de arranque se pasa a esta. Se puede correr varias veces.
-- =====================================================================
/* LAS LISTAS DE NOVEDAD (tipo → causales), las de Cristian. El TIPO es obligatorio; la causal no: Producto,
   Pendiente ingreso SAP, En tránsito y San Andrés van sin causal. Se cambian después en «Maestro». */
insert into public.tr_tipos (nombre, orden, activo) values
  ('Transporte', 10, true), ('Producto', 20, true), ('Facturación', 30, true), ('Revisión', 40, true),
  ('Pendiente ingreso SAP', 50, true), ('En tránsito', 60, true), ('San Andrés', 70, true)
on conflict (nombre) do update set orden = excluded.orden, activo = true;
insert into public.tr_causales (tipo_id, nombre, orden, activo)
select t.id, c.nombre, c.orden, true from (values
  ('Transporte', 'Siniestro', 10), ('Transporte', 'Novedad mecánica', 20), ('Transporte', 'Sin arribar', 30),
  ('Facturación', 'Troque', 10), ('Facturación', 'Sobrante', 20), ('Facturación', 'Faltante', 30), ('Facturación', 'Duplicado', 40),
  ('Revisión', 'Archivo', 10), ('Revisión', 'Báscula', 20), ('Revisión', 'Repuestos', 30), ('Revisión', 'Maquila', 40)
) as c(tipo, nombre, orden)
join public.tr_tipos t on t.nombre = c.tipo
on conflict (tipo_id, nombre) do update set orden = excluded.orden, activo = true;

/* LO QUE YA SE HUBIERA PUESTO CON LA LISTA DE ARRANQUE pasa a la lista nueva, y la vieja se borra. */
do $$
declare r record; v_vt uuid; v_vc uuid; v_nt uuid; v_nc uuid;
begin
  for r in select * from (values
      ('Transporte', 'Sin vehículo asignado', 'Transporte', null),
      ('Troque', null, 'Facturación', 'Troque'),
      ('SAP / documentos', 'Revisar con archivo', 'Revisión', 'Archivo'),
      ('SAP / documentos', null, 'Pendiente ingreso SAP', null),
      ('Siniestro', null, 'Transporte', 'Siniestro'),
      ('Destino lejano', null, 'San Andrés', null)
    ) as m(vt, vc, nt, nc) loop
    select id into v_vt from public.tr_tipos where nombre = r.vt;
    if v_vt is null then continue; end if;
    v_vc := (select id from public.tr_causales where tipo_id = v_vt and nombre = r.vc);
    if r.vc is not null and v_vc is null then continue; end if;
    v_nt := (select id from public.tr_tipos where nombre = r.nt);
    v_nc := (select c.id from public.tr_causales c where c.tipo_id = v_nt and c.nombre = r.nc);
    update public.tr_novedades set tipo_id = v_nt, causal_id = v_nc
     where tipo_id = v_vt and (r.vc is null or causal_id = v_vc);
  end loop;
  delete from public.tr_causales c using public.tr_tipos t
   where t.id = c.tipo_id and t.nombre = 'Transporte' and c.nombre = 'Sin vehículo asignado'
     and not exists (select 1 from public.tr_novedades n where n.causal_id = c.id);
  delete from public.tr_tipos t
   where t.nombre in ('Troque', 'SAP / documentos', 'Siniestro', 'Destino lejano')
     and not exists (select 1 from public.tr_novedades n where n.tipo_id = t.id);
end $$;

notify pgrst, 'reload schema';
