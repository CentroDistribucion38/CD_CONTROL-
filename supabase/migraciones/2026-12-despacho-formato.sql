-- =====================================================================
-- 0173 · DESPACHO COMO EL FORMATO DE PAPEL: el verificador escribe la placa y llena SKU, estibas, factor,
-- cajas cubicadas y FV (sin dibujo del camión). Se puede correr varias veces.
-- =====================================================================
begin;

-- Las líneas del formato, en el mismo camión: [{sku, descripcion, estibas, factor, cajas, vence}].
alter table public.recibo_viajes add column if not exists lineas jsonb;

-- En despacho el camión lo abre el mismo verificador (ya no hace falta la torre de control).
drop policy if exists recibo_viajes_ins on public.recibo_viajes;
create policy recibo_viajes_ins on public.recibo_viajes for insert
  with check (public.verif_nivel(tipo, 'torre') = 'editar'
           or (tipo = 'despacho' and public.verif_nivel('despacho', 'verificar') = 'editar'));

commit;
notify pgrst, 'reload schema';
