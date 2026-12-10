-- =====================================================================
-- Roturas · «reportada por OPM» VUELVE A PEDIR PIN, como estaba antes,
-- pero SOLO SE ACEPTAN 11 PIN: coordinadores y supervisores.
--
-- El PIN es el de siempre: los ÚLTIMOS 4 DÍGITOS DE LA CÉDULA (la cédula no se guarda).
-- Quedan en el maestro de operarios (empresa «Bavaria», el cargo en la nota) con la marca
-- `reporta`; los PIN de los OPM siguen en el maestro, pero ya NO sirven para reportar.
-- La persona del PIN queda en la rotura como antes (opm_id).
--
-- Mientras main no tenga la pantalla nueva, la base sigue dejando pasar una reportada SIN PIN
-- (main todavía la manda así); lo que ya no deja es un PIN que no sea de estos 11.
-- Se puede correr varias veces.
-- =====================================================================
begin;

alter table public.roturas_operarios
  add column if not exists reporta boolean not null default false;

insert into public.roturas_operarios (pin, nombre, empresa, turno, activo, nota, reporta) values
  ('2900', 'JEYSON ALBERTO MALDONADO BORJA',        'Bavaria', null, true, 'COORDINADOR',            true),
  ('6007', 'JOAN SEBASTIAN ALFARO QUINTERO',        'Bavaria', null, true, 'COORDINADOR ALMACEN',    true),
  ('2014', 'JUAN DAVID MERCHAN NIETO',              'Bavaria', null, true, 'COORDINADOR WH',         true),
  ('0790', 'BRIAN ANDRES TEJADA DE LOS REYES',      'Bavaria', null, true, 'SUPERVISOR TIEMPOS',     true),
  ('2288', 'EDGAR BUELVAS CASTELLAR',               'Bavaria', null, true, 'SUPERVISOR',             true),
  ('9803', 'EDILSON BENITEZ RODRIGUEZ',             'Bavaria', null, true, 'SUPERVISOR OPERACIONES', true),
  ('4896', 'JOSE MIGUEL FRANCO TOLEDO',             'Bavaria', null, true, 'SUPERVISOR OPERACIONES', true),
  ('4919', 'LUIS ALBERTO GUTIÉRREZ PRENS',          'Bavaria', null, true, 'SUPERVISOR',             true),
  ('6107', 'NELSON MANUEL MEZA MENDOZA',            'Bavaria', null, true, 'SUPERVISOR',             true),
  ('8271', 'RONILL DE JESUS MONTERO CASIMIRO',      'Bavaria', null, true, 'SUPERVISOR OPERACIONES', true),
  ('9469', 'ELIZABETH JANINE TORRECILLA VILLARREAL','Bavaria', null, true, 'SUPERVISOR',             true)
on conflict (pin) do update
  set nombre = excluded.nombre, empresa = excluded.empresa, nota = excluded.nota,
      activo = true, reporta = true;

-- Quién es ese PIN, SOLO si es de los que pueden reportar. Devuelve el cargo para enseñarlo.
create or replace function public.rotura_reporta_por_pin(p_pin text)
returns table(id uuid, nombre text, cargo text)
language sql stable security definer set search_path to 'public' as $function$
  select o.id, o.nombre, o.nota
    from public.roturas_operarios o
   where o.activo and o.reporta and o.pin = btrim(coalesce(p_pin, ''))
$function$;

grant execute on function public.rotura_reporta_por_pin(text) to authenticated;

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
      select o.id, o.nombre into v_id, v_nombre from public.rotura_reporta_por_pin(p_pin) o;
      if v_id is null then
        raise exception 'Ese PIN no está autorizado para reportar: solo coordinadores y supervisores';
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

commit;

notify pgrst, 'reload schema';
