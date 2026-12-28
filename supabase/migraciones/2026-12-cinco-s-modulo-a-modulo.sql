-- =====================================================================
-- 5S · INSPECCIÓN MÓDULO POR MÓDULO
-- Cada módulo de la calle se evalúa con el checklist (arranca todo en Cumple) y el % de la inspección es el PROMEDIO
-- del % de los módulos evaluados: sube o baja con cada módulo, no se queda pegado. Cada módulo guarda su %.
-- Un «No cumple» ya no exige escribir qué se encontró: si no hay nota, queda la pregunta.
-- Las inspecciones sin módulos (áreas sin calles) se calculan como siempre. Se puede correr más de una vez.
-- =====================================================================
begin;

alter table public.s5_modulos_evaluados add column if not exists cumplimiento numeric;

create or replace function public.s5_guardar(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id      uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid());
  v_fecha   date := (p->>'fecha')::date;
  v_hoy     date := (now() at time zone 'America/Bogota')::date;
  v_area    public.s5_areas%rowtype;
  v_fmt     public.s5_formatos%rowtype;
  v_meta    numeric;
  v_resp    text;
  v_aud     text;
  v_rs5     uuid;
  v_rper    uuid;
  v_as5     uuid;
  v_aper    uuid;
  v_rcargo  text;
  v_acargo  text;
  r         jsonb;
  f         jsonb;
  v_pt      public.s5_puntos%rowtype;
  v_item    uuid;
  v_res     text;
  v_sev     text;
  v_obs     text;
  v_zid     uuid;
  v_znom    text;
  v_nfotos  integer;
  v_eval    numeric := 0;
  v_ok      numeric := 0;
  v_n       integer := 0;
  v_nc      integer := 0;
  v_vistos  uuid[] := '{}';
  v_falta   integer;
  m         jsonb;
  v_me      numeric;
  v_mo      numeric;
  v_msum    numeric := 0;
  v_mcnt    integer := 0;
begin
  if not public.s5_edita('/5s') then
    raise exception 'No tienes permiso para registrar inspecciones.';
  end if;
  if v_fecha is null then raise exception 'Falta la fecha de la inspección.'; end if;
  if v_fecha > v_hoy then raise exception 'La fecha no puede ser de un día que no ha llegado.'; end if;

  select * into v_area from public.s5_areas where id = (p->>'area_id')::uuid;
  if not found or not v_area.activa then raise exception 'Escoge un área activa.'; end if;
  if nullif(p->>'formato_id', '') is null then
    select * into v_fmt from public.s5_formatos where clave = '5s';
  else
    select * into v_fmt from public.s5_formatos where id = (p->>'formato_id')::uuid;
  end if;
  if not found or not v_fmt.activo then raise exception 'Escoge un formato activo.'; end if;
  if exists (select 1 from public.s5_inspecciones where id = v_id) then
    raise exception 'Esta inspección ya quedó guardada.';
  end if;

  /* La meta: la del área, si no la del formato, si no la general. */
  select coalesce(v_area.meta, v_fmt.meta, (select meta from public.s5_reglas where id = 1), 90) into v_meta;
  /* EL RESPONSABLE: el que se escogió en la inspección (un usuario de CONTROL o un responsable de 5S);
     si no se escogió, el del área. Con su cargo: el que se recuerda de esa persona. */
  if nullif(p->>'responsable_usuario', '') is not null then
    v_rper := (p->>'responsable_usuario')::uuid;
    select coalesce(nullif(trim(nombre), ''), usuario) into v_resp from public.perfiles where id = v_rper and activo;
    if v_resp is null then raise exception 'El responsable escogido ya no está activo. Vuelve a escogerlo.'; end if;
    select cargo into v_rcargo from public.s5_cargos_usuario where perfil_id = v_rper;
  else
    v_rs5 := coalesce(nullif(p->>'responsable_id', '')::uuid, v_area.responsable_id);
    select nombre, cargo into v_resp, v_rcargo from public.s5_responsables where id = v_rs5;
  end if;
  /* EL AUDITOR: el que se escogió; si no se escogió, quien entró a la app. */
  if nullif(p->>'auditor_usuario', '') is not null then
    v_aper := (p->>'auditor_usuario')::uuid;
    select coalesce(nullif(trim(nombre), ''), usuario) into v_aud from public.perfiles where id = v_aper and activo;
    if v_aud is null then raise exception 'El auditor escogido ya no está activo. Vuelve a escogerlo.'; end if;
  elsif nullif(p->>'auditor_id', '') is not null then
    v_as5 := (p->>'auditor_id')::uuid;
    select nombre into v_aud from public.s5_responsables where id = v_as5;
    if v_aud is null then raise exception 'El auditor escogido ya no está en la lista. Vuelve a escogerlo.'; end if;
  else
    v_aper := auth.uid();
    select nullif(trim(nombre), '') into v_aud from public.perfiles where id = v_aper;
  end if;
  if v_as5 is not null then select cargo into v_acargo from public.s5_responsables where id = v_as5;
  else select cargo into v_acargo from public.s5_cargos_usuario where perfil_id = v_aper; end if;

  /* EL CARGO ESCRITO EN LA INSPECCIÓN manda, y se recuerda para esa persona (vacío = se borra). */
  if p ? 'responsable_cargo' then
    v_rcargo := nullif(trim(p->>'responsable_cargo'), '');
    perform public.s5_recordar_cargo(v_rs5, v_rper, v_rcargo);
  end if;
  if p ? 'auditor_cargo' then
    v_acargo := nullif(trim(p->>'auditor_cargo'), '');
    perform public.s5_recordar_cargo(v_as5, v_aper, v_acargo);
  end if;

  insert into public.s5_inspecciones (id, fecha, area_id, area, responsable, auditor, auditor_nombre, cumplimiento, meta, nota, formato_id, formato, responsable_cargo, auditor_cargo)
  values (v_id, v_fecha, v_area.id, v_area.nombre, v_resp, auth.uid(), v_aud, 0, v_meta, nullif(trim(p->>'nota'), ''), v_fmt.id, v_fmt.nombre, v_rcargo, v_acargo);

  for r in select * from jsonb_array_elements(coalesce(p->'puntos', '[]'::jsonb)) loop
    select * into v_pt from public.s5_puntos
     where id = (r->>'punto_id')::uuid and activo and formato_id = v_fmt.id and (area_id = v_area.id or (area_id is null and not exists (select 1 from public.s5_puntos x where x.activo and x.formato_id = v_fmt.id and x.area_id = v_area.id)));
    if not found then raise exception 'Uno de los puntos ya no está en el checklist de %. Vuelve a abrir la inspección.', v_area.nombre; end if;
    if v_pt.id = any(v_vistos) then raise exception 'Un punto vino dos veces.'; end if;
    v_vistos := v_vistos || v_pt.id;

    v_res := r->>'resultado';
    if v_res is null or v_res not in ('cumple', 'no_cumple', 'na') then
      raise exception 'Falta responder: «%».', v_pt.pregunta;
    end if;
    v_obs := nullif(trim(r->>'observacion'), '');
    v_sev := case when v_res = 'no_cumple' then coalesce(nullif(r->>'severidad', ''), 'media') end;
    if v_sev is not null and v_sev not in ('baja', 'media', 'alta') then raise exception 'Severidad no válida.'; end if;
    /* Un «No cumple» sin nota lleva la pregunta como lo encontrado (la nota es opcional). */
    if v_res = 'no_cumple' and v_obs is null then v_obs := v_pt.pregunta; end if;
    /* La foto ya no se exige por punto: va al final, por módulo (fotos_modulos), y es opcional. */

    v_zid := null; v_znom := null;
    if nullif(r->>'zona_id', '') is not null and v_res <> 'na' then
      select id, nombre into v_zid, v_znom from public.s5_zonas where id = (r->>'zona_id')::uuid and area_id = v_area.id;
      if v_zid is null then raise exception 'La zona de «%» no es de %.', v_pt.pregunta, v_area.nombre; end if;
    end if;

    insert into public.s5_inspeccion_puntos (inspeccion_id, punto_id, orden, s, pregunta, peso, resultado, severidad, observacion, zona_id, zona)
    values (v_id, v_pt.id, v_pt.orden, v_pt.s, v_pt.pregunta, v_pt.peso, v_res, v_sev, v_obs, v_zid, v_znom)
    returning id into v_item;

    for f in select * from jsonb_array_elements(coalesce(r->'fotos', '[]'::jsonb)) loop
      if coalesce(f->>'ruta', '') not like v_id::text || '/%' then raise exception 'Ruta de foto no válida.'; end if;
      insert into public.s5_fotos (inspeccion_id, item_id, ruta, bytes)
      values (v_id, v_item, f->>'ruta', nullif(f->>'bytes', '')::integer);
    end loop;

    if v_res <> 'na' then
      v_eval := v_eval + v_pt.peso; v_n := v_n + 1;
      if v_res = 'cumple' then v_ok := v_ok + v_pt.peso; else v_nc := v_nc + 1; end if;
    end if;
  end loop;

  /* LAS FOTOS DEL FINAL: por módulo (o del recorrido, sin módulo), sin punto. */
  for f in select * from jsonb_array_elements(coalesce(p->'fotos_modulos', '[]'::jsonb)) loop
    if coalesce(f->>'ruta', '') not like v_id::text || '/%' then raise exception 'Ruta de foto no válida.'; end if;
    insert into public.s5_fotos (inspeccion_id, item_id, ruta, bytes, modulo)
    values (v_id, null, f->>'ruta', nullif(f->>'bytes', '')::integer, nullif(trim(f->>'modulo'), ''));
  end loop;

  select count(*) into v_falta from public.s5_puntos
   where activo and formato_id = v_fmt.id and (area_id = v_area.id or (area_id is null and not exists (select 1 from public.s5_puntos x where x.activo and x.formato_id = v_fmt.id and x.area_id = v_area.id))) and not (id = any(v_vistos));
  if v_falta > 0 then
    raise exception '%', case when v_falta = 1 then 'Falta 1 punto del checklist por responder.'
                              else 'Faltan ' || v_falta || ' puntos del checklist por responder.' end;
  end if;
  if v_eval = 0 then raise exception 'Todo quedó en N/A: no hay nada que calificar.'; end if;

  /* MÓDULO POR MÓDULO: el % es el promedio del % de cada módulo (cada uno con los pesos de sus puntos). */
  for m in select * from jsonb_array_elements(coalesce(p->'modulos', '[]'::jsonb)) loop
    select sum(pt.peso) filter (where x.value <> 'na'), sum(pt.peso) filter (where x.value = 'cumple')
      into v_me, v_mo
      from jsonb_each_text(coalesce(m->'resultados', '{}'::jsonb)) x
      join public.s5_puntos pt on pt.id = x.key::uuid and pt.formato_id = v_fmt.id;
    if coalesce(v_me, 0) > 0 then v_msum := v_msum + 100 * coalesce(v_mo, 0) / v_me; v_mcnt := v_mcnt + 1; end if;
  end loop;

  update public.s5_inspecciones
     set cumplimiento = case when v_mcnt > 0 then round(v_msum / v_mcnt, 2) else round(100 * v_ok / v_eval, 2) end,
         evaluados = v_n, no_cumple = v_nc
   where id = v_id;
  return v_id;
end $function$
;
commit;

-- Verificación: la columna del % por módulo existe (1)
select count(*) as columna_cumplimiento from information_schema.columns
 where table_name = 's5_modulos_evaluados' and column_name = 'cumplimiento';
