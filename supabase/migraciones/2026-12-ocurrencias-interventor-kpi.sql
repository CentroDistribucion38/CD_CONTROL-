-- =====================================================================
-- OCURRENCIAS · INTERVENTOR ABI POR KPI (22 dic 2026)
--
-- 1. oc_kpi_interventor: a cada KPI de Gestión se le asigna SU Interventor ABI.
--    Cuando una ocurrencia llega a la estación del Interventor, solo le aparece
--    y solo la puede mover el interventor de su KPI (o quien manda). Un KPI sin
--    interventor asignado queda para cualquiera con el rol de Interventor.
-- 2. oc_ocurrencias.kpi_id: el KPI de la ocurrencia. Sale solo del disparador
--    (el PI → su KPI padre) o se escoge al abrirla.
-- 3. Las que ya existen y vienen de un disparador quedan con su KPI.
--
-- No borra ni cambia datos existentes; se puede correr más de una vez.
-- =====================================================================
begin;

create table if not exists public.oc_kpi_interventor (
  kpi_id          uuid primary key references public.gestion_indicadores(id) on delete cascade,
  interventor_id  uuid not null references public.perfiles(id) on delete cascade,
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id) on delete set null
);

alter table public.oc_kpi_interventor enable row level security;
drop policy if exists oc_kpi_interventor_ver on public.oc_kpi_interventor;
create policy oc_kpi_interventor_ver on public.oc_kpi_interventor
  for select to authenticated using (public.oc_ve());
drop policy if exists oc_kpi_interventor_esc on public.oc_kpi_interventor;
create policy oc_kpi_interventor_esc on public.oc_kpi_interventor for all to authenticated
  using (public.oc_edita('/ocurrencias/planes')) with check (public.oc_edita('/ocurrencias/planes'));
grant select, insert, update, delete on public.oc_kpi_interventor to authenticated;

alter table public.oc_ocurrencias
  add column if not exists kpi_id uuid references public.gestion_indicadores(id) on delete set null;
create index if not exists oc_ocurrencias_kpi on public.oc_ocurrencias (kpi_id);

-- Las que vienen de un disparador: el KPI es el indicador si ya es KPI, o su padre si es un PI.
update public.oc_ocurrencias o
   set kpi_id = case when lower(i.tipo) = 'kpi' then i.id else i.padre_id end
  from public.gestion_disparadores d
  join public.gestion_indicadores i on i.id = d.indicador_id
 where o.disparador_id = d.id and o.kpi_id is null;

commit;

-- Verificación (debe salir la tabla nueva y la columna):
select (select count(*) from public.oc_kpi_interventor) as kpis_con_interventor,
       (select count(*) from public.oc_ocurrencias where kpi_id is not null) as ocurrencias_con_kpi;
