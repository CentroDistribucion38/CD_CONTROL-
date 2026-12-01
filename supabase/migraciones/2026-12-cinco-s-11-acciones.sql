-- =====================================================================
-- 5S Y PTL · PASO 11 — EL INFORME SE ENVÍA Y DE ÉL NACEN ACCIONES
--
-- «Una vez haga la evaluación a una calle aleatoria … de acuerdo a ese informe se lo envío, se lo asigno a un
--  usuario. En esa vista al usuario le debe aparecer el informe actual que se le envió, y allí ella abre
--  acciones, se las asigna a otro usuario (del OL o el que ella quiera), coloca fecha de cierre, que sea
--  completamente editable, eliminar … y cómo fue la calificación de ese cierre de acción.»
--
--   s5_envios     a quién se le mandó cada informe (una fila por persona), con nota y si ya lo vio.
--   s5_acciones   las acciones de un informe: tipo, qué, responsable (usuario de CONTROL), apertura, fecha de
--                 cierre comprometida, el cierre real (qué se hizo + fotos) y la CALIFICACIÓN del cierre (1 a 5).
--   v_s5_acciones cada acción con su estado (abierta, vencida, por calificar, calificada), los días que tomó y
--                 si se cerró a tiempo.
--
-- QUIÉN VE QUÉ. 5S sigue siendo del super administrador. Lo nuevo: quien RECIBE un informe y quien tiene una
-- acción asignada ven ESE informe (con sus puntos y fotos) y sus acciones; nada más del módulo. Al enviar o
-- asignar, a la persona se le abre sola la pantalla «5S y PTL › Acciones» (perfiles.permisos_extra).
--
-- QUIÉN HACE QUÉ.
--   enviar / quitar un envío ........ quien manda (super administrador)
--   crear, editar, borrar acciones .. quien manda y quien recibió ese informe (y quien creó la acción)
--   cerrar ........................... el responsable de la acción, o quien la gestiona
--   calificar / reabrir .............. quien la gestiona (no el responsable, salvo que sea la misma persona)
--
-- Va después de 2026-11-cinco-s-10-cargos.sql. Se puede correr varias veces.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. LAS TABLAS
-- ---------------------------------------------------------------------
create table if not exists public.s5_envios (
  id             uuid primary key default gen_random_uuid(),
  inspeccion_id  uuid not null references public.s5_inspecciones(id) on delete cascade,
  para           uuid not null references public.perfiles(id) on delete cascade,
  para_nombre    text,
  de             uuid default auth.uid() references public.perfiles(id) on delete set null,
  de_nombre      text,
  nota           text,
  enviado_en     timestamptz not null default now(),
  visto_en       timestamptz,
  unique (inspeccion_id, para)
);
create index if not exists s5_envios_para on public.s5_envios (para, enviado_en desc);

create table if not exists public.s5_acciones (
  id                     uuid primary key default gen_random_uuid(),
  inspeccion_id          uuid not null references public.s5_inspecciones(id) on delete cascade,
  item_id                uuid references public.s5_inspeccion_puntos(id) on delete set null,
  numero                 integer not null,
  tipo                   text not null default 'correctiva',
  que                    text not null,
  responsable            uuid references public.perfiles(id) on delete set null,
  responsable_nombre     text,
  apertura               date not null default (now() at time zone 'America/Bogota')::date,
  compromiso             date not null,
  cerrada_el             timestamptz,
  cerrada_por            uuid references public.perfiles(id) on delete set null,
  cerrada_por_nombre     text,
  cierre_nota            text,
  cierre_fotos           text[] not null default '{}',
  calificacion           smallint check (calificacion between 1 and 5),
  calificacion_nota      text,
  calificada_por         uuid references public.perfiles(id) on delete set null,
  calificada_por_nombre  text,
  calificada_el          timestamptz,
  creado_por             uuid default auth.uid() references public.perfiles(id) on delete set null,
  creado_por_nombre      text,
  creado_en              timestamptz not null default now(),
  actualizado_en         timestamptz not null default now()
);
create index if not exists s5_acciones_insp on public.s5_acciones (inspeccion_id, numero);
create index if not exists s5_acciones_resp on public.s5_acciones (responsable, cerrada_el);

-- ---------------------------------------------------------------------
-- 2. LAS PREGUNTAS DE PERMISO
-- ---------------------------------------------------------------------
/* El nombre con el que se ve una persona: su nombre o, si no tiene, su usuario. */
create or replace function public.s5_nombre(p uuid) returns text
language sql stable security definer set search_path = public
as $$ select coalesce(nullif(btrim(nombre), ''), usuario) from public.perfiles where id = p $$;
grant execute on function public.s5_nombre(uuid) to authenticated;

/* ¿Esta inspección es de quien entró? Manda, se la enviaron, o tiene (o creó) una acción en ella. */
create or replace function public.s5_me_toca(p_insp uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select public.manda()
      or exists (select 1 from public.s5_envios e where e.inspeccion_id = p_insp and e.para = auth.uid())
      or exists (select 1 from public.s5_acciones a where a.inspeccion_id = p_insp
                    and (a.responsable = auth.uid() or a.creado_por = auth.uid()))
$$;
grant execute on function public.s5_me_toca(uuid) to authenticated;

/* ¿Quien entró GESTIONA las acciones de esta inspección? Manda, o se la enviaron. */
create or replace function public.s5_gestiona(p_insp uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select public.manda()
      or exists (select 1 from public.s5_envios e where e.inspeccion_id = p_insp and e.para = auth.uid())
$$;
grant execute on function public.s5_gestiona(uuid) to authenticated;

/* ¿Tiene algo de 5S? (un informe recibido o una acción a su nombre). Abre los formatos para poder leer el informe. */
create or replace function public.s5_tengo_algo() returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.s5_envios where para = auth.uid())
      or exists (select 1 from public.s5_acciones where responsable = auth.uid() or creado_por = auth.uid())
$$;
grant execute on function public.s5_tengo_algo() to authenticated;

/* Las fotos viven en «<inspección>/…»: la carpeta dice de qué inspección son. */
create or replace function public.s5_me_toca_ruta(p_nombre text) returns boolean
language sql stable security definer set search_path = public
as $$
  select case when split_part(p_nombre, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
              then public.s5_me_toca(split_part(p_nombre, '/', 1)::uuid) else false end
$$;
grant execute on function public.s5_me_toca_ruta(text) to authenticated;

/* Le abre a una persona la pantalla de Acciones (si ya la tiene para editar, no la toca). */
create or replace function public.s5_abrir_acciones(p uuid) returns void
language plpgsql security definer set search_path = public
as $$
begin
  update public.perfiles
     set permisos_extra = coalesce(permisos_extra, '{}'::jsonb) || jsonb_build_object('/5s/acciones', 'editar')
   where id = p and coalesce(permisos_extra ->> '/5s/acciones', '') <> 'editar';
exception when undefined_column then null;  -- sin 03-usuarios.sql no hay permisos por persona
end $$;
revoke all on function public.s5_abrir_acciones(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. RLS: lo de siempre (s5_ve) + lo que le toca a cada quien
-- ---------------------------------------------------------------------
alter table public.s5_envios   enable row level security;
alter table public.s5_acciones enable row level security;
grant select on public.s5_envios, public.s5_acciones to authenticated;
revoke insert, update, delete on public.s5_envios, public.s5_acciones from authenticated;

drop policy if exists s5_envios_ver on public.s5_envios;
create policy s5_envios_ver on public.s5_envios for select to authenticated using (public.s5_me_toca(inspeccion_id));
drop policy if exists s5_acciones_ver on public.s5_acciones;
create policy s5_acciones_ver on public.s5_acciones for select to authenticated using (public.s5_me_toca(inspeccion_id));

drop policy if exists s5_inspecciones_toca on public.s5_inspecciones;
create policy s5_inspecciones_toca on public.s5_inspecciones for select to authenticated using (public.s5_me_toca(id));
drop policy if exists s5_inspeccion_puntos_toca on public.s5_inspeccion_puntos;
create policy s5_inspeccion_puntos_toca on public.s5_inspeccion_puntos for select to authenticated using (public.s5_me_toca(inspeccion_id));
drop policy if exists s5_fotos_toca on public.s5_fotos;
create policy s5_fotos_toca on public.s5_fotos for select to authenticated using (public.s5_me_toca(inspeccion_id));

do $$
declare t text;
begin
  foreach t in array array['s5_formatos', 's5_secciones', 's5_cargos_usuario'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_toca', t);
      execute format('create policy %I on public.%I for select to authenticated using ((select public.s5_tengo_algo()))', t || '_toca', t);
    end if;
  end loop;
end $$;

/* LAS FOTOS: las del informe se ven; las del cierre de una acción («…/accion-…») se suben y se quitan. */
drop policy if exists cinco_s_toca_ver on storage.objects;
create policy cinco_s_toca_ver on storage.objects
  for select to authenticated using (bucket_id = 'cinco-s' and public.s5_me_toca_ruta(name));
drop policy if exists cinco_s_accion_subir on storage.objects;
create policy cinco_s_accion_subir on storage.objects
  for insert to authenticated with check (bucket_id = 'cinco-s' and name like '%/accion-%' and public.s5_me_toca_ruta(name));
drop policy if exists cinco_s_accion_borrar on storage.objects;
create policy cinco_s_accion_borrar on storage.objects
  for delete to authenticated using (bucket_id = 'cinco-s' and name like '%/accion-%' and public.s5_me_toca_ruta(name));

-- ---------------------------------------------------------------------
-- 4. ENVIAR EL INFORME
-- ---------------------------------------------------------------------
create or replace function public.s5_enviar(p_insp uuid, p_para uuid[], p_nota text default null) returns integer
language plpgsql security definer set search_path = public
as $$
declare v_n integer := 0; v_p uuid;
begin
  if not public.manda() then raise exception 'Enviar informes es del super administrador.'; end if;
  if not exists (select 1 from public.s5_inspecciones where id = p_insp) then raise exception 'Esa inspección ya no existe.'; end if;
  if coalesce(array_length(p_para, 1), 0) = 0 then raise exception 'Escoge a quién se le envía.'; end if;
  foreach v_p in array p_para loop
    if not exists (select 1 from public.perfiles where id = v_p and activo) then continue; end if;
    insert into public.s5_envios (inspeccion_id, para, para_nombre, de, de_nombre, nota)
    values (p_insp, v_p, public.s5_nombre(v_p), auth.uid(), public.s5_nombre(auth.uid()), nullif(btrim(coalesce(p_nota, '')), ''))
    on conflict (inspeccion_id, para) do update
      set nota = excluded.nota, de = excluded.de, de_nombre = excluded.de_nombre, enviado_en = now(), visto_en = null;
    perform public.s5_abrir_acciones(v_p);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Ninguna de esas personas está activa en CONTROL.'; end if;
  return v_n;
end $$;
revoke all on function public.s5_enviar(uuid, uuid[], text) from public, anon;
grant execute on function public.s5_enviar(uuid, uuid[], text) to authenticated;

create or replace function public.s5_quitar_envio(p_id uuid) returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.manda() then raise exception 'Quitar un envío es del super administrador.'; end if;
  delete from public.s5_envios where id = p_id;
end $$;
revoke all on function public.s5_quitar_envio(uuid) from public, anon;
grant execute on function public.s5_quitar_envio(uuid) to authenticated;

/* Quien lo recibió lo abrió. */
create or replace function public.s5_visto(p_insp uuid) returns void
language sql security definer set search_path = public
as $$ update public.s5_envios set visto_en = now() where inspeccion_id = p_insp and para = auth.uid() and visto_en is null $$;
revoke all on function public.s5_visto(uuid) from public, anon;
grant execute on function public.s5_visto(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5. LAS ACCIONES
-- ---------------------------------------------------------------------
/* ¿Quien entró puede cambiar esta acción? Manda, la creó, o gestiona su informe. */
create or replace function public.s5_accion_mia(a public.s5_acciones) returns boolean
language sql stable security definer set search_path = public
as $$ select public.manda() or a.creado_por = auth.uid() or public.s5_gestiona(a.inspeccion_id) $$;

/* p = { id?, inspeccion_id, item_id?, tipo, que, responsable, apertura, compromiso } → el id. */
create or replace function public.s5_accion_guardar(p jsonb) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id   uuid := nullif(p ->> 'id', '')::uuid;
  v_ins  uuid := nullif(p ->> 'inspeccion_id', '')::uuid;
  v_item uuid := nullif(p ->> 'item_id', '')::uuid;
  v_tipo text := coalesce(nullif(p ->> 'tipo', ''), 'correctiva');
  v_que  text := btrim(coalesce(p ->> 'que', ''));
  v_resp uuid := nullif(p ->> 'responsable', '')::uuid;
  v_ap   date := coalesce(nullif(p ->> 'apertura', '')::date, (now() at time zone 'America/Bogota')::date);
  v_co   date := nullif(p ->> 'compromiso', '')::date;
  a      public.s5_acciones;
begin
  if v_id is not null then
    select * into a from public.s5_acciones where id = v_id;
    if not found then raise exception 'Esa acción ya no existe.'; end if;
    if not public.s5_accion_mia(a) then raise exception 'Esta acción la gestiona quien recibió el informe.'; end if;
    v_ins := a.inspeccion_id;
  else
    if v_ins is null or not exists (select 1 from public.s5_inspecciones where id = v_ins) then raise exception 'Ese informe ya no existe.'; end if;
    if not public.s5_gestiona(v_ins) then raise exception 'Solo quien recibió este informe puede abrirle acciones.'; end if;
  end if;
  if v_tipo not in ('inmediata', 'correctiva', 'preventiva', 'mejora') then raise exception 'Ese tipo de acción no existe.'; end if;
  if v_que = '' then raise exception 'Escribe qué se va a hacer.'; end if;
  if length(v_que) > 600 then raise exception 'La acción es muy larga (máximo 600 letras).'; end if;
  if v_resp is null or not exists (select 1 from public.perfiles where id = v_resp and activo) then raise exception 'Escoge quién la hace (un usuario activo de CONTROL).'; end if;
  if v_co is null then raise exception 'Escoge la fecha de cierre.'; end if;
  if v_co < v_ap then raise exception 'La fecha de cierre no puede ser antes de la apertura.'; end if;
  if v_item is not null and not exists (select 1 from public.s5_inspeccion_puntos where id = v_item and inspeccion_id = v_ins) then
    raise exception 'Ese hallazgo no es de este informe.';
  end if;

  if v_id is null then
    perform 1 from public.s5_inspecciones where id = v_ins for update;  -- el número no se repite con dos al tiempo
    insert into public.s5_acciones (inspeccion_id, item_id, numero, tipo, que, responsable, responsable_nombre, apertura, compromiso, creado_por, creado_por_nombre)
    values (v_ins, v_item, coalesce((select max(numero) from public.s5_acciones where inspeccion_id = v_ins), 0) + 1,
            v_tipo, v_que, v_resp, public.s5_nombre(v_resp), v_ap, v_co, auth.uid(), public.s5_nombre(auth.uid()))
    returning id into v_id;
  else
    update public.s5_acciones
       set item_id = v_item, tipo = v_tipo, que = v_que, responsable = v_resp, responsable_nombre = public.s5_nombre(v_resp),
           apertura = v_ap, compromiso = v_co, actualizado_en = now()
     where id = v_id;
  end if;
  perform public.s5_abrir_acciones(v_resp);
  return v_id;
end $$;
revoke all on function public.s5_accion_guardar(jsonb) from public, anon;
grant execute on function public.s5_accion_guardar(jsonb) to authenticated;

/* Borra la acción y devuelve las rutas de sus fotos del cierre, para quitarlas del bucket. */
create or replace function public.s5_accion_borrar(p_id uuid) returns text[]
language plpgsql security definer set search_path = public
as $$
declare a public.s5_acciones;
begin
  select * into a from public.s5_acciones where id = p_id;
  if not found then return '{}'; end if;
  if not public.s5_accion_mia(a) then raise exception 'Esta acción la gestiona quien recibió el informe.'; end if;
  delete from public.s5_acciones where id = p_id;
  return a.cierre_fotos;
end $$;
revoke all on function public.s5_accion_borrar(uuid) from public, anon;
grant execute on function public.s5_accion_borrar(uuid) to authenticated;

/* Cerrar: qué se hizo (obligatorio) y las fotos que ya subieron a «<inspección>/accion-<id>-…». */
create or replace function public.s5_accion_cerrar(p_id uuid, p_nota text, p_fotos text[] default '{}') returns void
language plpgsql security definer set search_path = public
as $$
declare a public.s5_acciones; f text;
begin
  select * into a from public.s5_acciones where id = p_id;
  if not found then raise exception 'Esa acción ya no existe.'; end if;
  if not (a.responsable = auth.uid() or public.s5_accion_mia(a)) then raise exception 'La cierra su responsable o quien la gestiona.'; end if;
  if a.cerrada_el is not null then raise exception 'Esa acción ya está cerrada.'; end if;
  if btrim(coalesce(p_nota, '')) = '' then raise exception 'Escribe qué se hizo.'; end if;
  foreach f in array coalesce(p_fotos, '{}') loop
    if f not like a.inspeccion_id::text || '/accion-' || a.id::text || '-%' then raise exception 'Una foto no es de esta acción.'; end if;
  end loop;
  update public.s5_acciones
     set cerrada_el = now(), cerrada_por = auth.uid(), cerrada_por_nombre = public.s5_nombre(auth.uid()),
         cierre_nota = btrim(p_nota), cierre_fotos = coalesce(p_fotos, '{}'), actualizado_en = now()
   where id = p_id;
end $$;
revoke all on function public.s5_accion_cerrar(uuid, text, text[]) from public, anon;
grant execute on function public.s5_accion_cerrar(uuid, text, text[]) to authenticated;

/* Reabrir: vuelve a quedar abierta, sin cierre ni calificación. Devuelve las fotos del cierre para quitarlas. */
create or replace function public.s5_accion_reabrir(p_id uuid) returns text[]
language plpgsql security definer set search_path = public
as $$
declare a public.s5_acciones;
begin
  select * into a from public.s5_acciones where id = p_id;
  if not found then raise exception 'Esa acción ya no existe.'; end if;
  if not public.s5_accion_mia(a) then raise exception 'La reabre quien gestiona el informe.'; end if;
  update public.s5_acciones
     set cerrada_el = null, cerrada_por = null, cerrada_por_nombre = null, cierre_nota = null, cierre_fotos = '{}',
         calificacion = null, calificacion_nota = null, calificada_por = null, calificada_por_nombre = null, calificada_el = null,
         actualizado_en = now()
   where id = p_id;
  return a.cierre_fotos;
end $$;
revoke all on function public.s5_accion_reabrir(uuid) from public, anon;
grant execute on function public.s5_accion_reabrir(uuid) to authenticated;

/* Calificar el cierre: 1 Deficiente · 2 Regular · 3 Aceptable · 4 Buena · 5 Excelente. Se puede cambiar. */
create or replace function public.s5_accion_calificar(p_id uuid, p_nota smallint, p_comentario text default null) returns void
language plpgsql security definer set search_path = public
as $$
declare a public.s5_acciones;
begin
  select * into a from public.s5_acciones where id = p_id;
  if not found then raise exception 'Esa acción ya no existe.'; end if;
  if not public.s5_accion_mia(a) then raise exception 'El cierre lo califica quien gestiona el informe.'; end if;
  if a.cerrada_el is null then raise exception 'Primero se cierra; después se califica.'; end if;
  if p_nota is null or p_nota not between 1 and 5 then raise exception 'La calificación va de 1 a 5.'; end if;
  update public.s5_acciones
     set calificacion = p_nota, calificacion_nota = nullif(btrim(coalesce(p_comentario, '')), ''),
         calificada_por = auth.uid(), calificada_por_nombre = public.s5_nombre(auth.uid()), calificada_el = now(), actualizado_en = now()
   where id = p_id;
end $$;
revoke all on function public.s5_accion_calificar(uuid, smallint, text) from public, anon;
grant execute on function public.s5_accion_calificar(uuid, smallint, text) to authenticated;

-- ---------------------------------------------------------------------
-- 6. LAS VISTAS
-- ---------------------------------------------------------------------
drop view if exists public.v_s5_acciones;
create view public.v_s5_acciones with (security_invoker = true) as
with h as (select (now() at time zone 'America/Bogota')::date as hoy)
select a.*,
       i.fecha as insp_fecha, i.area, i.area_id, i.formato, i.formato_id, i.cumplimiento, i.meta,
       p.s, p.pregunta, p.observacion as hallazgo, p.zona, p.severidad,
       case when a.cerrada_el is null and a.compromiso < h.hoy then 'vencida'
            when a.cerrada_el is null then 'abierta'
            when a.calificacion is null then 'por_calificar'
            else 'calificada' end as estado,
       (coalesce((a.cerrada_el at time zone 'America/Bogota')::date, h.hoy) - a.apertura) as dias,
       case when a.cerrada_el is null then null else (a.cerrada_el at time zone 'America/Bogota')::date <= a.compromiso end as a_tiempo
  from public.s5_acciones a
  cross join h
  join public.s5_inspecciones i on i.id = a.inspeccion_id
  left join public.s5_inspeccion_puntos p on p.id = a.item_id;
grant select on public.v_s5_acciones to authenticated;

-- ---------------------------------------------------------------------
-- 7. LO QUE EL INFORME NECESITA Y QUIEN LO RECIBIÓ NO ALCANZA A LEER
--    (la inspección anterior del área y el consecutivo del año: cuentan inspecciones que no son suyas).
-- ---------------------------------------------------------------------
create or replace function public.s5_informe_cuentas(p_insp uuid) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare i public.s5_inspecciones; v_ant numeric; v_n integer;
begin
  if not public.s5_me_toca(p_insp) then return null; end if;
  select * into i from public.s5_inspecciones where id = p_insp;
  if not found then return null; end if;
  select x.cumplimiento into v_ant from public.s5_inspecciones x
   where i.area_id is not null and x.area_id = i.area_id and x.formato_id is not distinct from i.formato_id
     and (x.fecha < i.fecha or (x.fecha = i.fecha and x.creado < i.creado))
   order by x.fecha desc, x.creado desc limit 1;
  select count(*) into v_n from public.s5_inspecciones x
   where x.formato_id is not distinct from i.formato_id and x.fecha >= date_trunc('year', i.fecha)::date and x.creado <= i.creado;
  return jsonb_build_object('anterior', v_ant, 'cuenta', v_n);
end $$;
revoke all on function public.s5_informe_cuentas(uuid) from public, anon;
grant execute on function public.s5_informe_cuentas(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

do $$
begin
  raise notice '----------------------------------------------------------';
  raise notice '5S y PTL · envío de informes y acciones ......... ok';
  raise notice 'envíos ........ %', (select count(*) from public.s5_envios);
  raise notice 'acciones ...... %', (select count(*) from public.s5_acciones);
  raise notice '----------------------------------------------------------';
end $$;
