-- =====================================================================
-- TRÁNSITOS · EL CORREO: Para y CC, saludo y el texto de cada sección (con @menciones). Se puede correr varias veces.
-- =====================================================================
/* EL CORREO DE «TRÁNSITOS ABIERTOS»: a quién va (Para y CC, los mismos de siempre), el saludo, y el texto de cada
   sección con sus @menciones. Todo se cambia en «Maestro» → Correo. Una sola fila. */
create table if not exists public.tr_correo (
  id        smallint primary key default 1 check (id = 1),
  para      text[] not null default '{}',
  cc        text[] not null default '{}',
  saludo    text not null default 'Buen día,',
  texto_pt  text not null default 'Producto en tránsito.'
);
alter table public.tr_correo enable row level security;
grant select, insert, update on public.tr_correo to authenticated;
drop policy if exists tr_correo_ver on public.tr_correo;
create policy tr_correo_ver on public.tr_correo for select to authenticated using ((select public.tr_ve()));
drop policy if exists tr_correo_editar on public.tr_correo;
create policy tr_correo_editar on public.tr_correo for all to authenticated
  using ((select public.tr_puede('/inventario/transitos/maestro'))) with check ((select public.tr_puede('/inventario/transitos/maestro')));
insert into public.tr_correo (id, para, cc) values (1,
  array['Janyjav.Ochoa.O@ab-inbev.com', 'Catalina.Guzman.A@ab-inbev.com', 'coordinadort1.baq@easysas.com.co', 'Yoder.A.Ortiz@ab-inbev.com',
        'EntradaInsumos.BasculaBarranquilla@ab-inbev.com', 'Cesar.Rueda@ab-inbev.com', 'darwim.jose.o@ab-inbev.com', 'fernando.barrazac@ab-inbev.com',
        'frideth.garcia@ab-inbev.com'],
  array['Farid.Cervantes@ab-inbev.com', 'Andres.Guerrero.R@ab-inbev.com', 'melissa.rodas@ab-inbev.com', 'Brandon.Ferrer.M@ab-inbev.com',
        'brayan.romero@ab-inbev.com', 'andres.palacio@ab-inbev.com', 'genesisvsbl@outlook.com', 'melissa.meza@ab-inbev.com', 'Rosa.Gomez@ab-inbev.com',
        'jessica.solano@ab-inbev.com', 'Jeremy.Griego@ab-inbev.com', 'jessica.prada@ab-inbev.com'])
on conflict (id) do nothing;

/* El texto que va arriba de la tabla de cada tipo en el correo (con las @menciones), y el orden del correo:
   Transporte, Facturación, Revisión, Producto… (el producto en tránsito va después de la primera). */
alter table public.tr_tipos add column if not exists texto text not null default '';
update public.tr_tipos set texto = '@Janyjav Ochoa Osorio @Yoder Arley Ortiz @Catalina Guzman Acosta Confirmar el estado de los siguientes vehículos,'
 where nombre = 'Transporte' and texto = '';
update public.tr_tipos set texto = 'Novedades de recibo pendientes por corrección de DRY,' where nombre = 'Facturación' and texto = '';
update public.tr_tipos set texto = '@Darwim Jose Ortiz Pavon @Cesar Augusto Rueda Prada @FERNANDO BARRAZA favor confirmar la llegada de los siguientes materiales.'
 where nombre = 'Revisión' and texto = '';
update public.tr_tipos set texto = '@FRIDETH GARCIA favor de confirmar el recibo de este multiempaque.' where nombre = 'Producto' and texto = '';
update public.tr_tipos t set orden = o.orden from (values ('Transporte', 10), ('Facturación', 20), ('Revisión', 30), ('Producto', 40),
  ('Pendiente ingreso SAP', 50), ('En tránsito', 60), ('San Andrés', 70)) as o(nombre, orden)
 where t.nombre = o.nombre;

notify pgrst, 'reload schema';
