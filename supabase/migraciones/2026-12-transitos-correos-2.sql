-- =====================================================================
-- TRÁNSITOS · CORREOS (todo en uno, se puede correr varias veces)
--   1. «Avisar a» propio de una causal (Revisión › Maquila → Frideth): tabla aparte en el correo.
--   2. «Sale en el correo» por tipo: Pendiente ingreso SAP, San Andrés y Cerrado NO salen en el correo.
--   3. El 2.º correo: «Relación de inventario ZLTIC contra AG40» — Para, CC y texto.
-- =====================================================================
alter table public.tr_causales add column if not exists correos text[] not null default '{}';
alter table public.tr_causales add column if not exists texto text;

alter table public.tr_tipos add column if not exists en_correo boolean not null default true;
update public.tr_tipos set en_correo = false
 where lower(translate(nombre, 'áéíóúÁÉÍÓÚ', 'aeiouAEIOU')) in ('pendiente ingreso sap', 'san andres', 'cerrado');

alter table public.tr_correo add column if not exists para_zexi text[] not null default '{}';
alter table public.tr_correo add column if not exists cc_zexi text[] not null default '{}';
alter table public.tr_correo add column if not exists texto_zexi text not null
  default 'Resultado de relación de materiales en tránsito contra ZEXI AG40 del día de hoy';
update public.tr_correo
   set para_zexi = array['Farid.Cervantes@ab-inbev.com', 'andres.palacio@ab-inbev.com', 'Jeremy.Griego@ab-inbev.com'],
       cc_zexi   = array['Xiomara.Lasso@ab-inbev.com']
 where id = 1 and cardinality(para_zexi) = 0;

notify pgrst, 'reload schema';
