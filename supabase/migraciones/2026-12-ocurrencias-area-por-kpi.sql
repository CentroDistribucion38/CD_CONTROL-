-- =====================================================================
-- OCURRENCIAS · ÁREA DEL PLAN DE REACCIÓN POR KPI (22 dic 2026)
--
-- Para que «Dónde y qué pasó» se llene SOLO cuando la ocurrencia viene de un
-- disparador: cada KPI queda con su área del plan de reacción (se cambia en
-- Fallas conocidas › Personas y roles › «KPI: área e interventor»).
--
-- 1. oc_kpi_interventor.area_id: el área del plan de cada KPI.
-- 2. interventor_id deja de ser obligatorio (un KPI puede tener área y aún
--    no tener interventor).
-- 3. Áreas de arranque (se pueden cambiar en la app):
--    0 LESIONES → Cero Exposición (sus fallas: comportamientos precursores,
--    regla de oro, condiciones inseguras) · DCBL → DCBL · PASIVOS → Pasivos ·
--    WQI → WQI · FTCT → FTCT · IRA → IRA · ATCT → DCBL (la que se usó en
--    OC-00001, la única ocurrencia de ATCT hasta hoy).
--    Solo llena los KPI que no tengan área; no toca interventores.
--
-- No borra datos; se puede correr más de una vez.
-- =====================================================================
alter table public.oc_kpi_interventor
  add column if not exists area_id text references public.oc_areas(id) on delete set null;

alter table public.oc_kpi_interventor alter column interventor_id drop not null;

insert into public.oc_kpi_interventor (kpi_id, area_id)
select i.id, m.area_id
  from (values ('KPI-001','cero-exposicion'), ('KPI-002','dcbl'), ('KPI-003','pasivos'), ('KPI-004','wqi'),
               ('KPI-005','dcbl'), ('KPI-006','ftct'), ('KPI-007','ira')) as m(codigo, area_id)
  join public.gestion_indicadores i on i.codigo = m.codigo and lower(i.tipo) = 'kpi'
  join public.oc_areas a on a.id = m.area_id
on conflict (kpi_id) do update set area_id = excluded.area_id
 where public.oc_kpi_interventor.area_id is null;

-- Verificación
select i.codigo, i.nombre, k.area_id, a.nombre as area, k.interventor_id
  from public.gestion_indicadores i
  left join public.oc_kpi_interventor k on k.kpi_id = i.id
  left join public.oc_areas a on a.id = k.area_id
 where lower(i.tipo) = 'kpi'
 order by i.codigo;
