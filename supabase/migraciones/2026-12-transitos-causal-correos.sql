-- =====================================================================
-- TRÁNSITOS · «AVISAR A» PROPIO DE UNA CAUSAL
-- «Maquila es con Frideth»: si una causal tiene sus propios correos, sus renglones salen en el correo en su PROPIA
-- tabla («REVISIÓN · MAQUILA») dirigida a esas personas. texto: opcional (si no, el del tipo sin sus @menciones).
-- Se puede correr varias veces.
-- =====================================================================
alter table public.tr_causales add column if not exists correos text[] not null default '{}';
alter table public.tr_causales add column if not exists texto text;
notify pgrst, 'reload schema';
