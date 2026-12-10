-- =====================================================================
-- Roturas · la reportada por OPM ahora EXIGE el PIN (ya está en main la pantalla que lo pide).
-- Solo sirven los 11 PIN de coordinadores y supervisores (ver 2026-12-roturas-pin-supervisores.sql).
-- Se puede correr varias veces.
-- =====================================================================
create or replace function public.rotura_marcar_origen(p_id uuid, p_origen text, p_pin text default null)
returns table(opm text)
language plpgsql security definer set search_path to 'public' as $function$
declare
  v public.roturas%rowtype;
  v_id uuid; v_nombre text;
begin
  if p_origen not in ('opm', 'encontrada') then
    raise exception 'El origen es «opm» o «encontrada»';
  end if;

  select * into v from public.roturas r where r.id = p_id for update;
  if not found then raise exception 'Esa rotura no existe'; end if;

  if p_origen = 'opm' then
    if nullif(btrim(coalesce(p_pin, '')), '') is null then
      raise exception 'La rotura reportada lleva el PIN de un coordinador o supervisor';
    end if;
    select o.id, o.nombre into v_id, v_nombre from public.rotura_reporta_por_pin(p_pin) o;
    if v_id is null then
      raise exception 'Ese PIN no está autorizado para reportar: solo coordinadores y supervisores';
    end if;
    if v.origen = 'encontrada' and v.estado = 'cuenta' and v.ol_respuesta is null then
      raise exception
        'Esa rotura ya pasó a cobro como «encontrada», sin visto bueno. Si estaba mal marcada, anúlala y regístrala de nuevo';
    end if;
  end if;

  update public.roturas
     set origen = p_origen::rotura_origen, opm_id = v_id
   where id = p_id;

  if p_origen = 'encontrada' and v.estado = 'esperando' and v.ol_respuesta is null then
    update public.roturas
       set estado = 'cuenta',
           decidida_por = auth.uid(), decidida_en = now(),
           nota_decision = 'Encontrada: pasa directo a cobro, sin visto bueno'
     where id = p_id;
  end if;

  return query select v_nombre;
end $function$;


notify pgrst, 'reload schema';
