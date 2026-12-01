-- =====================================================================
-- TRÁNSITOS · A QUIÉN SE LE ASIGNA EL PRODUCTO EN TRÁNSITO
-- La tabla de producto en tránsito del correo no es un tipo de novedad, así que su «Avisar a» vive en tr_correo:
-- esas personas salen con su @ antes del texto (como en cada novedad) y se suman al Para.
-- Se puede correr varias veces.
-- =====================================================================
alter table public.tr_correo add column if not exists correos_pt text[] not null default '{}';
notify pgrst, 'reload schema';
