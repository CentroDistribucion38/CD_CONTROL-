-- =====================================================================
-- TRÁNSITOS · RESUMEN: correos de cada tipo de novedad y tabla por entrega o por ítem. Se puede correr varias veces.
-- =====================================================================
/* EL RESUMEN (el correo de «Tránsitos abiertos»): a quién se le pregunta por cada tipo de novedad y si su tabla va por
   ENTREGA (una fila por entrega: S.M., factura, placa, CD, días, observación, estado) o por ÍTEM (material,
   cantidad, pedido… como el multiempaque de Producto). Se cambian en «Maestro». */
alter table public.tr_tipos add column if not exists correos text[] not null default '{}';
alter table public.tr_tipos add column if not exists detalle text not null default 'entrega';
alter table public.tr_tipos drop constraint if exists tr_tipos_detalle_check;
alter table public.tr_tipos add constraint tr_tipos_detalle_check check (detalle in ('entrega', 'item'));
update public.tr_tipos set correos = array['Janyjav.Ochoa.O@ab-inbev.com'] where nombre = 'Transporte' and correos = '{}';
update public.tr_tipos set correos = array['jessica.prada@ab-inbev.com', 'Laura.Gonzalez.A@ab-inbev.com', 'frideth.garcia@ab-inbev.com'], detalle = 'item'
 where nombre = 'Producto' and correos = '{}';
update public.tr_tipos set correos = array['EntradaInsumos.BasculaBarranquilla@ab-inbev.com', 'cruedapr@gmodelo.com.mx', 'darwim.jose.o@gmodelo.com.mx', 'fernando.barrazac@modelo.gmodelo.com.mx']
 where nombre = 'Revisión' and correos = '{}';

notify pgrst, 'reload schema';
