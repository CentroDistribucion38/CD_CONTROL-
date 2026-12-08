-- =====================================================================
-- Roturas · «reportada por OPM» SIN PIN.
-- El montacarguista queda identificado por el número de la máquina (obligatorio al registrar), así que
-- rotura_marcar_origen ya no exige PIN: si llega vacío, la rotura queda como «opm» sin operario (opm_id null).
-- Si algún día llega un PIN válido, se sigue guardando el operario como antes.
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
    if nullif(btrim(coalesce(p_pin, '')), '') is not null then
      select o.id, o.nombre into v_id, v_nombre from public.operario_por_pin(p_pin) o;
      if v_id is null then
        raise exception 'Ese PIN no es de ningún operario activo';
      end if;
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
