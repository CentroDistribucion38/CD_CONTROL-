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

-- ---------------------------------------------------------------------
-- UNIR REPETIDOS: el mismo PI creado dos veces (PI-001 en Reparación de estibas y PI-016 en T1) queda como UNO.
-- Los resultados y disparadores del repetido pasan al que queda, marcados con su área (lo de cada área sigue
-- siendo de esa área); su área entra a «procesos»; el repetido se borra. En un KPI, sus PI pasan al que queda.
-- Si las dos tenían dato del mismo día/turno/área, se conserva el del que queda.
-- ---------------------------------------------------------------------
create or replace function public.gestion_unir_indicadores(p_queda uuid, p_salen uuid[])
returns jsonb language plpgsql security definer set search_path = public as $f$
declare
  q public.gestion_indicadores;
  s public.gestion_indicadores;
  n_unidos int := 0; n_res int := 0; n_pis int := 0; k int;
begin
  if coalesce(public.mi_nivel_pantalla('/gestion/maestro'), 'ninguno') <> 'editar' then
    raise exception 'No tienes permiso para unir indicadores (Maestro de Gestión en editar).';
  end if;
  select * into q from public.gestion_indicadores where id = p_queda for update;
  if not found then raise exception 'El indicador que queda ya no existe.'; end if;

  for s in select * from public.gestion_indicadores where id = any (p_salen) and id <> p_queda order by codigo for update loop
    if s.tipo <> q.tipo then raise exception '% es % y % es %: solo se unen del mismo tipo.', s.codigo, upper(s.tipo), q.codigo, upper(q.tipo); end if;

    if q.tipo = 'kpi' then
      update public.gestion_indicadores set padre_id = q.id where padre_id = s.id;
      get diagnostics k = row_count; n_pis := n_pis + k;
    else
      -- Lo que choca (mismo día, turno y área que ya tiene el que queda) se queda con el dato del que queda.
      delete from public.gestion_resultados r
       where r.indicador_id = s.id
         and exists (select 1 from public.gestion_resultados x
                      where x.indicador_id = q.id and x.fecha = r.fecha
                        and x.turno_id is not distinct from r.turno_id
                        and x.proceso_id is not distinct from nullif(coalesce(r.proceso_id, s.proceso_id), q.proceso_id));
      update public.gestion_resultados r
         set indicador_id = q.id, proceso_id = nullif(coalesce(r.proceso_id, s.proceso_id), q.proceso_id)
       where r.indicador_id = s.id;
      get diagnostics k = row_count; n_res := n_res + k;

      update public.gestion_disparadores d
         set estado = 'descartado', cerrado_en = now(), nota = concat_ws(' · ', d.nota, 'Unido a ' || q.codigo)
       where d.indicador_id = s.id and d.estado = 'activo'
         and exists (select 1 from public.gestion_disparadores x
                     where x.indicador_id = q.id and x.estado = 'activo'
                       and x.proceso_id is not distinct from nullif(coalesce(d.proceso_id, s.proceso_id), q.proceso_id));
      update public.gestion_disparadores d
         set indicador_id = q.id, proceso_id = nullif(coalesce(d.proceso_id, s.proceso_id), q.proceso_id)
       where d.indicador_id = s.id;

      q.procesos := coalesce((select array_agg(distinct a) from unnest(q.procesos || s.procesos || array[s.proceso_id]) a
                              where a is not null and a is distinct from q.proceso_id), '{}');
      update public.gestion_indicadores set procesos = q.procesos where id = q.id;
    end if;

    if s.activo and not q.activo then
      update public.gestion_indicadores set activo = true where id = q.id;
      q.activo := true;
    end if;
    delete from public.gestion_indicadores where id = s.id;
    n_unidos := n_unidos + 1;
  end loop;

  return jsonb_build_object('unidos', n_unidos, 'resultados', n_res, 'pis', n_pis);
end $f$;
revoke all on function public.gestion_unir_indicadores(uuid, uuid[]) from public, anon;
grant execute on function public.gestion_unir_indicadores(uuid, uuid[]) to authenticated;

commit;
notify pgrst, 'reload schema';
