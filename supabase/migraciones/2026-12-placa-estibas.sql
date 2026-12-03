-- =====================================================================
-- VERIFICACIÓN · la placa recuerda cuántas estibas le caben (columnas a lo largo × 4).
-- El tipo de vehículo pone el número por defecto (sider = 36); si ese camión es distinto, se cambia al cargarlo
-- y la próxima vez que llegue la misma placa ya trae su número. Se puede correr varias veces.
-- =====================================================================
alter table public.recibo_placas add column if not exists columnas smallint;
alter table public.recibo_placas drop constraint if exists recibo_placas_columnas_check;
alter table public.recibo_placas add constraint recibo_placas_columnas_check check (columnas is null or columnas between 1 and 30);
notify pgrst, 'reload schema';
