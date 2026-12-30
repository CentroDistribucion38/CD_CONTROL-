-- =====================================================================================================================
-- 5S Y PTL SE ABRE POR PANTALLA (30 dic 2026)
--
-- Antes: todo 5S era solo del super administrador (s5_ve() y s5_edita() = manda()).
-- Ahora: cada pantalla se da en Administración › Roles o › Usuarios, con «ver» o «editar», y la base pregunta lo mismo.
-- NADIE GANA ACCESO AL CORRER ESTO: hoy ningún rol tiene pantallas de 5S. Solo cuenta lo que se le dé a cada quien después.
--
-- Qué da cada pantalla:
--   Inspeccionar (/5s)        ver: entra · editar: hace y guarda inspecciones (y sube sus fotos)
--   Cronograma                ver: lo ve · editar: programa, cancela, cierra
--   Plan de acción            ver: lo ve · editar: pone planes y cierra con foto del después
--   Historial                 ver: ve los informes · editar: borra, firma, ENVÍA el informe, quita envíos y califica acciones
--   Tablero                   ver
--   Maestro                   ver: lo ve · editar: áreas, responsables, formatos, puntos, zonas, reglas
--   Acciones                  igual que hoy: a quien se le envía o se le asigna, se le abre sola
--
-- Tener cualquiera de las 6 primeras deja LEER las inspecciones, sus fotos, envíos y acciones (como quien manda).
-- Se puede correr más de una vez.
-- =====================================================================================================================

-- 1) LEER 5S: quien manda, o quien tenga ver/editar en alguna de las 6 pantallas (Acciones va aparte, por s5_me_toca).
create or replace function public.s5_ve()
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select public.manda()
      or exists (select 1 from unnest(array['/5s', '/5s/cronograma', '/5s/plan', '/5s/historial', '/5s/tablero', '/5s/maestro']) as r(ruta)
                  where public.mi_nivel(r.ruta) in ('ver', 'editar'))
$function$;

-- 2) GUARDAR EN 5S: quien manda, o quien tenga «editar» en ESA pantalla.
create or replace function public.s5_edita(p_ruta text)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select p_ruta is not null and (public.manda() or public.mi_nivel(p_ruta) = 'editar')
$function$;

-- 3) GESTIONAR LAS ACCIONES DE UN INFORME (calificar, etc.): quien manda, quien tenga Historial con editar, o a quien se le envió.
create or replace function public.s5_gestiona(p_insp uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select public.manda()
      or public.s5_edita('/5s/historial')
      or exists (select 1 from public.s5_envios e where e.inspeccion_id = p_insp and e.para = auth.uid())
$function$;

-- 4) ENVIAR EL INFORME: quien manda o quien tenga Historial con editar (lo demás, igual que antes).
create or replace function public.s5_enviar(p_insp uuid, p_para uuid[], p_nota text default null::text)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_n integer := 0; v_p uuid;
begin
  if not public.s5_edita('/5s/historial') then raise exception 'Enviar informes es de quien tiene 5S › Historial con editar.'; end if;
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
end $function$;

-- 5) QUITAR UN ENVÍO: quien manda o quien tenga Historial con editar.
create or replace function public.s5_quitar_envio(p_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if not public.s5_edita('/5s/historial') then raise exception 'Quitar un envío es de quien tiene 5S › Historial con editar.'; end if;
  delete from public.s5_envios where id = p_id;
end $function$;

-- 6) LEER ENVÍOS Y ACCIONES: además de a quien le tocan (como hoy), a quien tiene pantallas de 5S.
drop policy if exists s5_envios_ve on public.s5_envios;
create policy s5_envios_ve on public.s5_envios for select to authenticated using ((select public.s5_ve()));
drop policy if exists s5_acciones_ve on public.s5_acciones;
create policy s5_acciones_ve on public.s5_acciones for select to authenticated using ((select public.s5_ve()));

-- COMPROBAR (debe salir: s5_ve y s5_edita nuevas, y las 2 reglas nuevas)
select p.proname, pg_get_functiondef(p.oid) like '%mi_nivel%' or p.proname in ('s5_gestiona','s5_enviar','s5_quitar_envio') as nueva
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('s5_ve', 's5_edita', 's5_gestiona', 's5_enviar', 's5_quitar_envio')
union all
select policyname, true from pg_policies where schemaname = 'public' and policyname in ('s5_envios_ve', 's5_acciones_ve');
