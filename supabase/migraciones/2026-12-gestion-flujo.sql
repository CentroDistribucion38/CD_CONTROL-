-- =====================================================================
-- 0176 · GESTIÓN · EL FLUJO DEL TABLERO: indicador → disparador → plan de reacción → causa (común por tendencia
-- o nueva con 5 porqués validados y calificados) → plan de acción con inicio y cierre. Se puede correr varias veces.
-- =====================================================================
begin;

-- El disparador guarda qué planes de reacción se escogieron y la causa a la que se llegó.
alter table public.gestion_disparadores add column if not exists reaccion jsonb;          -- [{area, fallo, causa}]
alter table public.gestion_disparadores add column if not exists causa text;              -- la causa (común o nueva)
alter table public.gestion_disparadores add column if not exists causa_nueva boolean not null default false;

-- El 5 porqués se valida y se califica (1 a 5), o se reversa con la nota de qué está mal.
alter table public.gestion_analisis add column if not exists calificacion smallint;
alter table public.gestion_analisis drop constraint if exists gestion_analisis_calificacion_check;
alter table public.gestion_analisis add constraint gestion_analisis_calificacion_check check (calificacion is null or calificacion between 1 and 5);
alter table public.gestion_analisis add column if not exists validado_por uuid;
alter table public.gestion_analisis add column if not exists validado_nombre text;
alter table public.gestion_analisis add column if not exists validado_en timestamptz;
alter table public.gestion_analisis add column if not exists revision text;               -- por qué se reversó
alter table public.gestion_analisis add column if not exists reversado_en timestamptz;

-- La acción tiene fecha de inicio (la de cierre es fecha_limite; la real, hecha_en).
alter table public.gestion_acciones add column if not exists fecha_inicio date;
update public.gestion_acciones set fecha_inicio = least((creado_en at time zone 'America/Bogota')::date, fecha_limite) where fecha_inicio is null;
alter table public.gestion_acciones alter column fecha_inicio set default ((now() at time zone 'America/Bogota')::date);

commit;
notify pgrst, 'reload schema';
