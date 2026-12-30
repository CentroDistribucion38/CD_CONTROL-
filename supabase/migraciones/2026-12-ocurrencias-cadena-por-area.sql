-- =====================================================================
-- OCURRENCIAS · CADENA DE RELEVOS DEL 5W POR ÁREA (30 dic 2026)
--
-- Cada área de Gestión (T1, Líneas, Traspaso, Maquila, Sorting…) tiene su
-- cadena: Líder OL → Coordinador OL → Interventor ABI → Líder OL (cierra y
-- califica). El 5W de una ocurrencia pasa solo por las personas de la cadena
-- de su área. Se llena en Ocurrencias › Fallas conocidas › Personas.
--
-- Un puesto vacío en la cadena sigue como hoy: lo puede mover cualquiera
-- con ese rol (y el interventor asignado al KPI, si lo hay).
--
-- Solo crea una tabla nueva. No borra ni cambia nada de lo que ya existe;
-- se puede correr más de una vez.
-- =====================================================================
begin;

create table if not exists public.oc_cadena_area (
  area            text primary key,
  lider_id        uuid references public.perfiles(id) on delete set null,
  coordinador_id  uuid references public.perfiles(id) on delete set null,
  interventor_id  uuid references public.perfiles(id) on delete set null,
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id) on delete set null
);

alter table public.oc_cadena_area enable row level security;
drop policy if exists oc_cadena_area_ver on public.oc_cadena_area;
create policy oc_cadena_area_ver on public.oc_cadena_area
  for select to authenticated using (public.oc_ve());
drop policy if exists oc_cadena_area_esc on public.oc_cadena_area;
create policy oc_cadena_area_esc on public.oc_cadena_area for all to authenticated
  using (public.oc_edita('/ocurrencias/planes')) with check (public.oc_edita('/ocurrencias/planes'));
grant select, insert, update, delete on public.oc_cadena_area to authenticated;

commit;

-- Verificación: las áreas de Gestión y su cadena (vacía al principio).
select p.nombre as area, c.lider_id, c.coordinador_id, c.interventor_id
  from public.gestion_procesos p
  left join public.oc_cadena_area c on c.area = p.nombre
 order by p.orden;
