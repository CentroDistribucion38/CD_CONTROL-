-- =====================================================================
-- CONTROL · GESTIÓN — UN PI EN VARIAS ÁREAS (sin duplicarlo)
--
-- «Que de los que ya tengo pueda usarlo para otros procesos»: el PI sigue siendo UNO (su código, su meta, su
-- unidad, su KPI). En gestion_indicadores.procesos van las OTRAS áreas que también lo usan; cada una lo ve en su
-- tablero y captura SU propio dato. El resultado y el disparador de esas áreas llevan proceso_id; los del área
-- dueña del PI siguen con proceso_id vacío, como siempre (nada de lo capturado cambia).
--
-- No borra nada. Se puede correr varias veces.
-- =====================================================================
begin;

alter table public.gestion_indicadores add column if not exists procesos uuid[] not null default '{}';

alter table public.gestion_resultados   add column if not exists proceso_id uuid references public.gestion_procesos (id) on delete cascade;
alter table public.gestion_disparadores add column if not exists proceso_id uuid references public.gestion_procesos (id) on delete cascade;

-- Un resultado por indicador + día + turno + ÁREA (vacía = el área dueña del PI).
drop index if exists public.gestion_resultados_unico;
create unique index if not exists gestion_resultados_unico
  on public.gestion_resultados (indicador_id, fecha,
     coalesce(turno_id,   '00000000-0000-0000-0000-000000000000'::uuid),
     coalesce(proceso_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Un disparador ACTIVO por indicador y por área.
drop index if exists public.gestion_disparadores_activo;
create unique index if not exists gestion_disparadores_activo
  on public.gestion_disparadores (indicador_id, coalesce(proceso_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where estado = 'activo';

create index if not exists gestion_resultados_proceso on public.gestion_resultados (proceso_id) where proceso_id is not null;

commit;
notify pgrst, 'reload schema';
