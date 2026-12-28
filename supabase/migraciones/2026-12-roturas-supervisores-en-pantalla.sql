-- =====================================================================
-- ROTURAS · QUIÉN CONFIRMA ROTURAS «REPORTADAS POR OPM», DESDE LA PANTALLA OPERARIOS
-- Antes la marca de coordinador/supervisor («reporta») solo se ponía por SQL: por eso un supervisor agregado en
-- Operarios salía «no autorizado». Ahora en Operarios cada uno tiene «Hacer supervisor» / «Quitar supervisor».
-- Solo el administrador (el mismo de los PIN). Incluye a LUIS JIMENEZ (6212). Se puede correr más de una vez.
-- =====================================================================
begin;

/* Quiénes confirman roturas: solo se le contesta al administrador. */
create or replace function public.operarios_reportan()
returns setof uuid
language sql stable security definer set search_path to 'public' as $$
  select o.id from public.roturas_operarios o where public.manda() and o.reporta
$$;
grant execute on function public.operarios_reportan() to authenticated;

/* Marcar o quitar a un coordinador/supervisor. */
create or replace function public.operario_reporta(p_id uuid, p_reporta boolean)
returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.manda() then
    raise exception 'El maestro de operarios es del administrador';
  end if;
  update public.roturas_operarios set reporta = coalesce(p_reporta, false) where id = p_id;
  if not found then raise exception 'Ese operario no existe'; end if;
end $$;
grant execute on function public.operario_reporta(uuid, boolean) to authenticated;

update public.roturas_operarios
   set reporta = true, activo = true, nota = coalesce(nullif(btrim(nota), ''), 'SUPERVISOR')
 where pin = '6212';

commit;

-- Verificación: quiénes confirman roturas (los 11 de antes + LUIS JIMENEZ)
select pin, nombre, nota from public.roturas_operarios where reporta order by nombre;
