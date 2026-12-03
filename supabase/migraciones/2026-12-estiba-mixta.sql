-- =====================================================================
-- VERIFICACIÓN · ESTIBA MIXTA: en una misma posición del camión pueden venir varios SKU.
-- Cada SKU de la posición es una «parte» (1, 2, 3…). La parte 1 es la estiba en sí: con ella se cuentan las
-- posiciones llenas; las demás son los otros SKU que vienen en esa misma estiba. Se puede correr varias veces.
-- =====================================================================
alter table public.recibo_estibas add column if not exists parte smallint not null default 1;
alter table public.recibo_estibas drop constraint if exists recibo_estibas_parte_check;
alter table public.recibo_estibas add constraint recibo_estibas_parte_check check (parte between 1 and 9);

alter table public.recibo_estibas drop constraint if exists recibo_estibas_viaje_id_lado_nivel_columna_key;
alter table public.recibo_estibas drop constraint if exists recibo_estibas_lugar_parte_key;
alter table public.recibo_estibas add constraint recibo_estibas_lugar_parte_key unique (viaje_id, lado, nivel, columna, parte);
notify pgrst, 'reload schema';
