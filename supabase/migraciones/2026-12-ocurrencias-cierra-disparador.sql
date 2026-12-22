-- =====================================================================
-- OCURRENCIAS ↔ DISPARADORES (22 dic 2026)
--
-- El problema: el disparador de Tiempos Bahía 1 (PI-021, 9 dic) seguía «activo» en Gestión aunque su ocurrencia
-- OC-00001 ya estaba cerrada. Como solo puede haber UN disparador activo por indicador, los 4 resultados seguidos
-- que no cumplen (20 dic A-B-C y 21 dic A) no pudieron abrir uno nuevo, y por eso no salía la ocurrencia.
--
-- 1. Desde ahora: cuando una ocurrencia que viene de un disparador se CIERRA, su disparador se cierra solo.
-- 2. Se cierran los disparadores cuya ocurrencia ya está cerrada (hoy: el del 9 dic de PI-021).
-- 3. Se abre el disparador nuevo de PI-021 con su último resultado (21 dic · Turno A · 56 minutos),
--    para que salga «Por resolver» en Ocurrencias y en el tablero.
-- Se puede correr más de una vez.
-- =====================================================================

create or replace function public.oc_cierra_disparador()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.disparador_id is not null and new.etapa = 'cerrada'
     and (tg_op = 'INSERT' or old.etapa is distinct from 'cerrada') then
    update public.gestion_disparadores
       set estado = 'cerrado', cerrado_en = now(), cerrado_por = coalesce(new.cerrado_por, auth.uid()),
           nota = coalesce(nota, 'Cerrado en Ocurrencias · ' || new.codigo)
     where id = new.disparador_id and estado = 'activo';
  end if;
  return new;
end $$;

drop trigger if exists oc_cierra_disparador on public.oc_ocurrencias;
create trigger oc_cierra_disparador after insert or update of etapa on public.oc_ocurrencias
  for each row execute function public.oc_cierra_disparador();

-- 2. Se cierran los disparadores cuya ocurrencia ya está cerrada.
update public.gestion_disparadores d
   set estado = 'cerrado', cerrado_en = now(), nota = coalesce(d.nota, 'Cerrado en Ocurrencias · ' || o.codigo)
  from public.oc_ocurrencias o
 where o.disparador_id = d.id and o.etapa = 'cerrada' and d.estado = 'activo';

-- 3. El disparador nuevo de PI-021 con su último resultado (solo si no tiene uno activo).
insert into public.gestion_disparadores (indicador_id, resultado_id, fecha, turno_id, valor, meta, regla)
select r.indicador_id, r.id, r.fecha, r.turno_id, r.valor, '≤ 55 minutos', 'no cumple la meta 3 resultados seguidos'
  from public.gestion_resultados r
 where r.id = '5e471f51-0bf8-43e1-a81e-cd2fb82c37bb'             -- PI-021 · 21 dic · Turno A · 56 minutos
   and not exists (select 1 from public.gestion_disparadores x
                    where x.indicador_id = r.indicador_id and x.estado = 'activo' and x.proceso_id is null);

-- Verificación: el del 9 dic queda «cerrado» y el del 21 dic «activo».
select d.fecha, d.valor, d.estado, d.nota from public.gestion_disparadores d
 where d.indicador_id = '20c18ce3-76d2-4b4f-b46d-3b9359b69c3a' order by d.creado_en;
