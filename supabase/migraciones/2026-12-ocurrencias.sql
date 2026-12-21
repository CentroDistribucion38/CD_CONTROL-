-- =====================================================================
-- OCURRENCIAS · la base de datos (módulo nuevo, como SPLAN)
--
-- El flujo:
--   1. OCURRENCIA: dónde pasó (área del plan, proceso, turno) y qué pasó.
--   2. FALLA CONOCIDA: se escoge del maestro de planes de reacción (o «falla nueva»).
--   3. PLAN DE REACCIÓN: se aplica y se responde si funcionó.
--        · funcionó → se finaliza o se investiga;
--        · hay que ajustar el plan → la propuesta va a APROBACIÓN (no cambia sola);
--        · no funcionó / falla nueva → se investiga con el 5W.
--   4. 5W (investigación): apertura → 5 porqués (3 de entrada, hasta 5) → causa raíz → evidencias
--      → acciones preventivas. Se guarda en borrador.
--   5. RELEVO: Líder OL → Coordinador OL → Interventor ABI (califica 1–5 o reversa) → Líder (cierra).
--   6. ACCIONES: todas las del módulo, con responsable, reunión de seguimiento y plazo; se editan con historial.
--
-- Pantallas (permisos en Admin › Roles):
--   /ocurrencias            Bandeja y flujo (ver / editar)
--   /ocurrencias/acciones   Acciones
--   /ocurrencias/tendencias Tendencias
--   /ocurrencias/planes     Planes de reacción, personas y reuniones (maestro)
-- Quién hace cada estación del relevo y quién aprueba cambios del plan sale de oc_personas
-- (Ocurrencias › Planes › Personas). Quien manda puede todo.
--
-- NO TOCA NADA DE GESTIÓN: solo lee sus disparadores para abrir ocurrencias desde ellos.
-- Se puede correr varias veces.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0. QUIÉN VE Y QUIÉN EDITA
-- ---------------------------------------------------------------------
create or replace function public.oc_ve()
returns boolean language sql stable security definer set search_path = public as $$
  select public.mi_nivel_pantalla('/ocurrencias') <> 'ninguno'
      or public.mi_nivel_pantalla('/ocurrencias/acciones') <> 'ninguno'
      or public.mi_nivel_pantalla('/ocurrencias/tendencias') <> 'ninguno'
      or public.mi_nivel_pantalla('/ocurrencias/planes') <> 'ninguno'
$$;
create or replace function public.oc_edita(p_ruta text default '/ocurrencias')
returns boolean language sql stable security definer set search_path = public as $$
  select public.mi_nivel_pantalla(p_ruta) = 'editar'
$$;
grant execute on function public.oc_ve() to authenticated;
grant execute on function public.oc_edita(text) to authenticated;

-- ---------------------------------------------------------------------
-- 1. EL MAESTRO: áreas del plan, fallas conocidas con su plan, reuniones y personas
-- ---------------------------------------------------------------------
create table if not exists public.oc_areas (
  id      text primary key,
  nombre  text not null,
  orden   int  not null default 0,
  activo  boolean not null default true
);

create table if not exists public.oc_fallas (
  id              uuid primary key default gen_random_uuid(),
  area_id         text not null references public.oc_areas(id) on update cascade,
  fallo           text not null,
  causa           text not null default '',
  verificacion    text not null default '',
  plan            text[] not null default '{}',     -- los pasos del plan de reacción
  version         int  not null default 1,
  orden           int  not null default 0,
  activo          boolean not null default true,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid
);
create index if not exists oc_fallas_area on public.oc_fallas (area_id, orden);

create table if not exists public.oc_reuniones (
  id      uuid primary key default gen_random_uuid(),
  nombre  text not null unique,
  orden   int  not null default 0,
  activo  boolean not null default true
);

-- Quién hace qué: lider (Líder OL) · coordinador (Coordinador OL) · interventor (Interventor ABI) · aprobador (cambios del plan).
create table if not exists public.oc_personas (
  usuario_id  uuid primary key references public.perfiles(id) on delete cascade,
  roles       text[] not null default '{}',
  actualizado_en timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. LAS OCURRENCIAS
-- ---------------------------------------------------------------------
create sequence if not exists public.oc_numero;

create table if not exists public.oc_ocurrencias (
  id             uuid primary key default gen_random_uuid(),
  codigo         text not null unique default ('OC-' || lpad(nextval('public.oc_numero')::text, 5, '0')),
  fecha          date not null default ((now() at time zone 'America/Bogota')::date),
  turno          text,
  area_id        text references public.oc_areas(id) on update cascade,
  proceso        text,
  equipo         text,
  descripcion    text not null default '',
  disparador_id  uuid,                                 -- de Gestión, si nació de un disparador
  falla_id       uuid references public.oc_fallas(id) on delete set null,
  falla_nueva    text,                                 -- cuando no estaba en las fallas conocidas
  plan_version   int,
  plan_aplicado  text[],                               -- copia del plan tal como estaba ese día
  resultado      text check (resultado in ('funciono', 'ajustar', 'no_funciono', 'nueva')),
  investigar     boolean not null default false,
  etapa          text not null default 'abierta' check (etapa in ('abierta', 'investigacion', 'cerrada', 'anulada')),
  creado_por     uuid default auth.uid(),
  creado_nombre  text,
  creado_en      timestamptz not null default now(),
  cerrado_en     timestamptz,
  cerrado_por    uuid,
  anulado_motivo text
);
create index if not exists oc_ocurrencias_fecha on public.oc_ocurrencias (fecha desc);
create index if not exists oc_ocurrencias_falla on public.oc_ocurrencias (falla_id);
create index if not exists oc_ocurrencias_etapa on public.oc_ocurrencias (etapa);
create unique index if not exists oc_ocurrencias_disparador on public.oc_ocurrencias (disparador_id)
  where disparador_id is not null and etapa <> 'anulada';

-- El 5W de una ocurrencia (uno por ocurrencia).
--   paso: 1 Líder OL arma · 2 Coordinador OL revisa · 3 Interventor ABI valida y califica · 4 Líder cierra · 5 cerrado
create table if not exists public.oc_analisis (
  ocurrencia_id     uuid primary key references public.oc_ocurrencias(id) on delete cascade,
  problema          text not null default '',
  porques           text[] not null default '{}',
  causa_raiz        text not null default '',
  evidencias        jsonb not null default '[]'::jsonb,   -- [{ruta, nombre, tipo, bytes, en}]
  etapa             smallint not null default 1,           -- 1 apertura · 2 porqués · 3 causa · 4 evidencias · 5 acciones
  paso              smallint not null default 1 check (paso between 1 and 5),
  relevos           jsonb not null default '[]'::jsonb,   -- [{de, a, en, por, nombre, nota}]
  calificacion      smallint check (calificacion is null or calificacion between 1 and 5),
  calificado_por    uuid,
  calificado_nombre text,
  revision          text,                                  -- por qué se devolvió / reversó
  lider_id          uuid,
  lider_nombre      text,
  actualizado_en    timestamptz not null default now(),
  actualizado_por   uuid
);

-- ---------------------------------------------------------------------
-- 3. LAS ACCIONES (correctivas y preventivas)
-- ---------------------------------------------------------------------
create table if not exists public.oc_acciones (
  id              uuid primary key default gen_random_uuid(),
  ocurrencia_id   uuid not null references public.oc_ocurrencias(id) on delete cascade,
  tipo            text not null default 'preventiva' check (tipo in ('correctiva', 'preventiva')),
  accion          text not null,
  responsable_id  uuid references public.perfiles(id) on delete set null,
  responsable     text not null default '',
  reunion         text,
  fecha_inicio    date not null default ((now() at time zone 'America/Bogota')::date),
  fecha_limite    date not null,
  estado          text not null default 'abierta' check (estado in ('abierta', 'hecha', 'cancelada')),
  hecha_en        timestamptz,
  cierre          text,                                    -- qué se hizo / por qué se canceló
  evidencias      jsonb not null default '[]'::jsonb,
  historial       jsonb not null default '[]'::jsonb,     -- [{en, por, nombre, cambio}]
  creado_por      uuid default auth.uid(),
  creado_en       timestamptz not null default now(),
  editado_en      timestamptz
);
create index if not exists oc_acciones_ocurrencia on public.oc_acciones (ocurrencia_id);
create index if not exists oc_acciones_estado on public.oc_acciones (estado, fecha_limite);

-- ---------------------------------------------------------------------
-- 4. LOS CAMBIOS AL PLAN DE REACCIÓN: se proponen y se aprueban
-- ---------------------------------------------------------------------
create table if not exists public.oc_cambios_plan (
  id                uuid primary key default gen_random_uuid(),
  tipo              text not null check (tipo in ('modificar', 'nueva')),
  falla_id          uuid references public.oc_fallas(id) on delete cascade,
  ocurrencia_id     uuid references public.oc_ocurrencias(id) on delete set null,
  area_id           text references public.oc_areas(id) on update cascade,
  fallo             text not null default '',
  causa             text not null default '',
  verificacion      text not null default '',
  plan_antes        text[],
  plan_propuesto    text[] not null default '{}',
  motivo            text not null default '',
  estado            text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'rechazado')),
  solicitado_por    uuid default auth.uid(),
  solicitado_nombre text,
  solicitado_en     timestamptz not null default now(),
  revisado_por      uuid,
  revisado_nombre   text,
  revisado_en       timestamptz,
  nota_revision     text
);
create index if not exists oc_cambios_estado on public.oc_cambios_plan (estado, solicitado_en desc);

-- Aprobar o rechazar un cambio: solo quien tiene el rol «aprobador» (o quien manda). Al aprobar, el plan cambia
-- de una vez (y sube de versión) o nace la falla nueva en el maestro.
create or replace function public.oc_revisar_cambio(p_id uuid, p_aprobar boolean, p_nota text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  c public.oc_cambios_plan;
  v_nombre text;
begin
  if not (public.manda() or exists (select 1 from public.oc_personas where usuario_id = auth.uid() and 'aprobador' = any(roles))) then
    raise exception 'Solo quien aprueba planes de reacción puede revisar este cambio (Ocurrencias › Planes › Personas).';
  end if;
  select * into c from public.oc_cambios_plan where id = p_id for update;
  if not found then raise exception 'Ese cambio ya no está.'; end if;
  if c.estado <> 'pendiente' then raise exception 'Ese cambio ya fue revisado.'; end if;
  if not p_aprobar and btrim(coalesce(p_nota, '')) = '' then raise exception 'Escribe por qué no se aprueba.'; end if;
  select coalesce(nullif(nombre, ''), usuario) into v_nombre from public.perfiles where id = auth.uid();

  if p_aprobar then
    if c.tipo = 'modificar' then
      update public.oc_fallas
         set plan = c.plan_propuesto,
             verificacion = coalesce(nullif(c.verificacion, ''), verificacion),
             version = version + 1, actualizado_en = now(), actualizado_por = auth.uid()
       where id = c.falla_id;
    else
      insert into public.oc_fallas (area_id, fallo, causa, verificacion, plan, orden, actualizado_por)
      values (c.area_id, c.fallo, c.causa, c.verificacion, c.plan_propuesto,
              coalesce((select max(orden) + 1 from public.oc_fallas where area_id = c.area_id), 1), auth.uid())
      returning id into c.falla_id;
      update public.oc_cambios_plan set falla_id = c.falla_id where id = c.id;
      -- La ocurrencia que la propuso queda ligada a la falla que nació.
      if c.ocurrencia_id is not null then
        update public.oc_ocurrencias set falla_id = c.falla_id where id = c.ocurrencia_id and falla_id is null;
      end if;
    end if;
  end if;

  update public.oc_cambios_plan
     set estado = case when p_aprobar then 'aprobado' else 'rechazado' end,
         revisado_por = auth.uid(), revisado_nombre = v_nombre, revisado_en = now(),
         nota_revision = nullif(btrim(coalesce(p_nota, '')), '')
   where id = c.id;
end $$;
revoke all on function public.oc_revisar_cambio(uuid, boolean, text) from public, anon;
grant execute on function public.oc_revisar_cambio(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------
-- 5. PERMISOS POR FILA
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['oc_areas', 'oc_fallas', 'oc_reuniones', 'oc_personas', 'oc_ocurrencias',
                           'oc_analisis', 'oc_acciones', 'oc_cambios_plan'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ver', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.oc_ve())', t || '_ver', t);
    execute format('drop policy if exists %I on public.%I', t || '_esc', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- El maestro: quien tiene Planes en «editar».
do $$
declare t text;
begin
  foreach t in array array['oc_areas', 'oc_fallas', 'oc_reuniones', 'oc_personas'] loop
    execute format('create policy %I on public.%I for all to authenticated
      using (public.oc_edita(''/ocurrencias/planes'')) with check (public.oc_edita(''/ocurrencias/planes''))', t || '_esc', t);
  end loop;
end $$;

-- El flujo: quien tiene Ocurrencias en «editar» (las estaciones del relevo las cuida la aplicación).
do $$
declare t text;
begin
  foreach t in array array['oc_ocurrencias', 'oc_analisis', 'oc_cambios_plan'] loop
    execute format('create policy %I on public.%I for all to authenticated
      using (public.oc_edita()) with check (public.oc_edita())', t || '_esc', t);
  end loop;
end $$;

-- Las acciones: quien tiene Ocurrencias o Acciones en «editar».
create policy oc_acciones_esc on public.oc_acciones for all to authenticated
  using (public.oc_edita() or public.oc_edita('/ocurrencias/acciones'))
  with check (public.oc_edita() or public.oc_edita('/ocurrencias/acciones'));

grant usage, select on sequence public.oc_numero to authenticated;

-- ---------------------------------------------------------------------
-- 6. LAS EVIDENCIAS: bucket privado
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ocurrencias', 'ocurrencias', false, 15728640,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 15728640,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

drop policy if exists oc_ver on storage.objects;
create policy oc_ver on storage.objects
  for select to authenticated using (bucket_id = 'ocurrencias' and public.oc_ve());
drop policy if exists oc_subir on storage.objects;
create policy oc_subir on storage.objects
  for insert to authenticated with check (bucket_id = 'ocurrencias' and (public.oc_edita() or public.oc_edita('/ocurrencias/acciones')));
drop policy if exists oc_borrar on storage.objects;
create policy oc_borrar on storage.objects
  for delete to authenticated using (bucket_id = 'ocurrencias' and (public.oc_edita() or public.oc_edita('/ocurrencias/acciones')));

-- ---------------------------------------------------------------------
-- 7. EL ARRANQUE: las áreas y los planes de reacción del Excel de Logística (solo si está vacío),
--    y las reuniones de seguimiento.
-- ---------------------------------------------------------------------
insert into public.oc_areas (id, nombre, orden) values
  ('ftct', 'FTCT', 4),
  ('dcbl', 'DCBL', 3),
  ('wnp', 'WNP', 5),
  ('cero-exposicion', 'Cero Exposición', 6),
  ('wqi', 'WQI', 7),
  ('pasivos', 'Pasivos', 1),
  ('quiebra', 'Quiebra', 2),
  ('maquila-exportacion', 'Maquila Exportación', 8),
  ('maquila-nacional', 'Maquila Nacional y WH', 9),
  ('fpa', 'FPA', 10),
  ('ppa', 'PPA', 11),
  ('ira', 'IRA', 12)
on conflict (id) do nothing;

insert into public.oc_fallas (area_id, fallo, causa, verificacion, plan, orden)
select * from (values
  ('ftct', 'Disponibilidad de FLT', 'Mecanica FLT', 'Verificacion por parte de Distoyota de falla del FTL', array['Reportar falla por el grupo de montacargas y se procede a escoger maquina Stand by']::text[], 1),
  ('ftct', 'Disponibilidad de Flota', 'Mecanica VH', 'Verificacion por parte de Multiservicios falla , analisis causal y concepto de idoneidad del vehiculo', array['Se informa a la ET y se procede a descargar el vh, teniendo en cuenta cuando este no cumple minimos o BPM, y en las fases se reduce la capacidad de atencion']::text[], 2),
  ('ftct', 'Disponibilidad de EDS', 'Estacion de Gas', 'Verificación por parte de COCASEN e I&S de falla del equipo y causas inmediatas para reestablecer el servicio', array['Se realiza tanqueo externo fuera del CD y se deja maquinas de apoyo para realizar relevos']::text[], 3),
  ('ftct', 'Bloque de Bahia', 'Mantenimiento Bahia', 'Identificación de factor de bloqueo por 5s , condicion insegura o personal en el area', array['Se cambia el ingreso de vhs a una bahia adicional para proceder con la atencion']::text[], 4),
  ('ftct', 'Fallas en la planeación de cargue de Loads asignado a vehiculo', 'Falta de Orden de Cargue', 'Causas de Orden Administrativo en el equipo TEV', array['Se da aviso a la Empresa de Transporte para el envio de la ODC antes que el vh ingrese a bahia']::text[], 5),
  ('ftct', 'Disponibilidad de Conductor de Vehiculo tipo Sider', 'Conductor Ausente', 'Gestión Administrativa de fletes y legalización de viaje anterior en oficinas TEV', array['Alerta a la ET para ubicación del conductor, se deja la novedad descrita cuando el vh esta cargado y conductor ausente para conciliar novedad en atencion con ET']::text[], 6),
  ('ftct', 'Comunicación entre TEV y Logistica para reportar Autorización de apertura de sider con novedad', 'Falta de Autorizacion', 'No reporte de la novedad en vehiculo entre empresas contratistas y TEV para el envio de solicitud de autorización de ingreso y conteo en Logistica', array['Falta de correo para apertura del vh para realizar conteo, se notifica a la ET y se da una espera de 5min para proceder con la atencion de lo contrario no se da atencion']::text[], 7),
  ('ftct', 'Ausencia de control de transporte de carga', 'Rotura de sellos', 'Posible vandalismos de carga en ruta o adulteración de la misma en carretera', array['La ET envia correo antes que el vh ingrese a su atencion, se notifica y se da aviso para proceder con el conteo de lo contrario el vh no se da atencion sin autorizacion']::text[], 8),
  ('ftct', 'Fallas en el proceso de planeación de carga para despacho a los CD2 y CD3 acorde a la capacidad de los vehiculos', 'Descope', 'No se cuenta con plan de generación de descope de Producto retornable desde la lineas de Envasado acorde a la necesidad del plan de Transporte', array['Aviso por parte de pedidos una hora antes del ingreso para realizar el alistamiento del descope del pt/err, de lo contrario aumento de HC con sinergias para el descope cuando el vh este en atencion para agilizar descope']::text[], 9),
  ('ftct', 'Incumplimiento en el RTI de Envases acorde a las directriz de TMS', 'Mix de Envases', 'Poca existencia de Envases en los Dry genera el despacho de saldos de las ultimas existencias CD3', array['Validar la ubicación del envase y poner un OPM adicional para acercar el envase o apoyar el cargue']::text[], 10),
  ('ftct', 'Fallas en la Planeación de cargue Pt vs Envasado', 'Cambios de Producto', 'Retraso en plan de Envasado o producto no disponible para cargue por calidad', array['Validar las ubicaciones mediante el FEFO del cambio del pt cuando no se cuenta con inventario del SKU a cargar']::text[], 11),
  ('ftct', 'Fallas en la impresión de Load para cargue', 'Falta de Load', 'Simultaneidad en la generación de documentos genera retraso en la impresión de loads confirmados', array['Dar aviso al personal de pedidos y este sea compartido directamente a los OPM o se realiza el cargue de marca mayor']::text[], 12),
  ('ftct', 'Disponibilidad de Personal Opms para prealistamiento de carga', 'Alistamiento de Producto', 'Fallas en la sinergia entre procesos WH ( Lineas , T1 y Maquila ) para cubir necesidades de prealistamietno de carga', array['En turno C se realiza alistamiento de PT para los SKUS tipo C que van a salir al sigueinte dia, se procede cuando el vh esta en bahia acercar el PT con un OPM adicional']::text[], 13),
  ('ftct', 'Concentracion de OPM para alistamiento correcto de carga', 'Error de cargue', 'Fallas de Lectura de Opms , Problemas de Visión y disciplina operativa para realizar cargue sin error', array['se ingresa el vh a bahia y se da atencion inmediata para correccion de cargue y se procede a realizar 5why']::text[], 14),
  ('ftct', 'fallas en la adherencia a ABC del producto Almacenado', 'Producto Trocado en Modulo', 'Fallas en la verificación por turno del PTL en el almacenamiento del producto de lineas y foraneo para el correcto almacenamiento en modulos', array['Se valida FEFO por parte del OPM da aviso y con sinergia de otro OPM se destapa el pt mientras se adelanta el vh con otro SKU']::text[], 15),
  ('ftct', 'Retraso en la atención de Fase 1 y 2', 'Demora Transito - Conteo', 'Fallas en la atención vehiculo genera salida simultanea de sider a fase 3 generando cola de espera', array['El verificador de fase 1 o con sinergia de verificador back up se procede a dar ayuda en nave 2 para agilizar conteos']::text[], 16),
  ('ftct', 'fallas en la adherencia a ABC del producto Almacenado', 'Producto Tapado', 'Fallas en la verificación por turno del PTL en el almacenamiento del producto de lineas y foraneo para el correcto almacenamiento en modulos', array['Se valida FEFO por parte del OPM da aviso y con sinergia de otro OPM se destapa el pt mientras se adelnata el vh con otro SKU']::text[], 17),
  ('ftct', 'Incumplimiento Kpi de Rotura', 'Rotura Err - Pt', 'Estibas en mal estado o maniobra de errada de la carga por parte de Opm', array['Se da aviso al equipo encargado y se presta atencion con un OPM para agilizar la atencion luego de la recoleccion']::text[], 18),
  ('ftct', 'Cumplimiento de plan de atención T1 por turno', 'Demora Turno Anterior', 'Falllas en la eficacia de planes de reacción en fase 1 , 2 o 3', array['Se procede a extender personal para habilitar bahias externar y darle nivelacion a los carros atrasados']::text[], 19),
  ('dcbl', 'Disponibilidad de FLT', 'Mecanica FLT', 'Verificacion por parte de Distoyota de falla del FTL', array['Reportar falla por el grupo de montacargas y se procede a escoger maquina Stand by']::text[], 1),
  ('dcbl', 'Disponibilidad de Sider Para Movimiento Internos', 'Mecanica VH', 'Verificacion por parte de Multiservicios falla , analisis causal y concepto de idoneidad del vehiculo', array['Gestionar plan de Mantenimiento de Vehiculo dando prioridad de asignación a atención de Linea Pet']::text[], 2),
  ('dcbl', 'Disponibilidad de EDS', 'Estacion de Gas', 'Verificación por parte de COCASEN e I&S de falla del equipo y causas inmediatas para reestablecer el servicio', array['Se realiza tanqueo externo fuera del CD y se deja maquinas de apoyo para realizar relevos']::text[], 3),
  ('dcbl', 'Falta de aseo de vehiculos para Movimientos Internos', 'Fallas en el plan de limpieza Easy de vehiculos', 'Presencia de rotura en el vehiculo', array['Realizar barrido del vehiculo de la mano de escalera tipo avión autorizada']::text[], 4),
  ('dcbl', 'Incumplimiento en el RTI de Envases acorde a las directriz de TMS', 'Mix de Envases', 'Poca existencia de Envases en los Dry genera el despacho de saldos de las ultimas existencias CD3', array['Validar transitos de envases para priorizar los retornos ajustados al plan']::text[], 5),
  ('dcbl', 'Disponibilidad de Personal Opms para atención de lineas Rb y Nr', 'Ausentismo no justificado o no informado oportunamente', 'Fallas en la sinergia entre procesos WH ( Lineas , T1 y Maquila ) para cubir necesidades de atención a Lineas como Prioridad', array['Establer plan de contingencias por procesos priorizando la disponibilidad de OPMs para el procesos de lineas']::text[], 6),
  ('dcbl', 'fallas en ejecución de FIFO para rotación Envase', 'Modulos de Envases sin marcación', 'Fallas en la verificación por turno del PTL en el almacenamiento del envase de lineas para el correcto almacenamiento en modulos con demarcación', array['Realizar diariamente fifo de envases de la mano de la marcación 100% de modulos']::text[], 7),
  ('dcbl', 'Incumplimiento Calidad de Envases', 'Novedad en la clasificacion de la botella del mercado', 'Modulos de envases no recuperables sin marcación en el CD', array['Cambio de lotes de envases para ingresar al sistema y bloqueo de modulos con novedad']::text[], 8),
  ('wnp', 'Cumplimiento del volumen movilizado por dia', 'Sin disponibilidad de Pt', 'Retraso en plan de Envasado', array['Cambio de Load para no perder volumen']::text[], 1),
  ('wnp', 'Cumplimiento del volumen movilizado por dia', 'Sin disponibilidad de Vehiculos', 'Retraso en la atención Dry', array['Adelanto de Loads locales']::text[], 2),
  ('wnp', 'Cumplimiento del volumen movilizado por dia', 'Sin disponibilidad de franjas para cargue', 'Aumento no planeado del volumen programado', array['Adionar franjas de cargue por fuera de programación']::text[], 3),
  ('wnp', 'Cumplimiento del volumen movilizado por dia', 'Sin disponibilidad de OPMs para cargue de Loads', 'Ausentismo no justificado', array['Sinergias con proceso inactivos o de poco movimiento']::text[], 4),
  ('wnp', 'Cumplimiento del volumen movilizado por dia', 'Sin disponibilidad de FLTs para cargue', 'Fallas en plan de mantenimiento', array['Uso de Equipo Stand By o FLTs de proceso inactivos']::text[], 5),
  ('cero-exposicion', 'Eventos de comportamiento precursores', 'Exceso de confianza', 'No esta definido Matriz de consecuencia', array['Analisis de eventos en comité Safety']::text[], 1),
  ('cero-exposicion', 'Eventos de incumplimiento regla de Oro', 'Falta de madurez en cultura de seguridad', 'Fallas en plan de Entrenamiento Safety', array['Desarrollo de los cursos de entranamiento y participacion en el centro de entrenamiento']::text[], 2),
  ('cero-exposicion', 'Eventos asociados a condiciones inseguras', 'Fallas en plan de Mantenimiento Equipos e Instalaciones', 'Fallas en cierre de riesgos asociados a condiciones', array['Establer cuadro de seguimiento de cotizaciones y necesidades de que mitiguen condiciones de alto riesgo']::text[], 3),
  ('wqi', 'Aumento de Averias por concepto almacenamiento', 'Contaminacion de Pt por plagas', 'novedades en cerramiento de deposito', array['Plan de Limpieza de zonas e instalaciones de polisombras de control de acceso de aves']::text[], 1),
  ('wqi', 'Golpes a Producto Almacenado', 'Fallas en PTL por parte de Opms', 'Mal estado de estibas', array['Verirficacion del proceso de reparación de estibas']::text[], 2),
  ('wqi', 'Rotura de Operación', 'Fallas en PTL por parte de Opms', 'Mal estado de estibas', array['Cambio de estibas en mal estado recibidas por T1']::text[], 3),
  ('pasivos', 'Unidades rechazadas presorting', '#ESTIBAS EER RGB EXTRASUCIO PRE SORTING', 'Envase extrasucio depurado en pre sorting', array['Depurar envase.', 'Notificar a OPM novedades para validacion 360 de las estibas.', 'Notificar a lider para trazabilidad de las estibas ingresadas.', 'Validación de modulo.']::text[], 1),
  ('pasivos', 'Unidades rechazadas Sorting (HL)', '#ESTIBAS EER RGB LAVADO SORTING FABRICA', '% alto de envase rechazado en lineas de produccion', array['Detener el flujo del lote afectado.', 'Verificar cumplimiento de parámetros del proceso de lavado.', 'Auditar muestra representativa del material rechazado.', 'Identificar causa raíz (lavado deficiente, manipulación, contaminación posterior).', 'Clasificar las unidades afectadas.', 'Aplicar SOP plan de reaccion cuando el rechazo supere el 5% en EBIs.']::text[], 2),
  ('pasivos', 'Unidades rechazadas T2 (%)', '%AI EN MIL-STAND', '%AI alto en la verificación de EER ingresado desde T2', array['Verificar el porcentaje AI.', 'Notificar que el AI supera el limite al equipo de T2.', 'Registrar evento de lote en mal estado.', 'Validación 360 de modulo en que se descargo el lote.']::text[], 3),
  ('pasivos', 'Unidades rechazadas en máquina (HL)', '# UNIDADES RECHAZADAS POR MAQUINA', '# cajas rechazadas por maquina pendientes por destape / re ingreso', array['Identificar la máquina con mayor contribución al rechazo.', 'Validar estado de sensores, cámaras y dispositivos de inspección.', 'Ejecutar limpieza y ajuste del equipo.', 'Revisar parámetros de operación y calibración.', 'Solicitar intervención de mantenimiento si aplica.', 'Documentar causa y acción tomada.', 'Validar reducción del rechazo durante las siguientes 24 horas.']::text[], 4),
  ('pasivos', 'Inventarios (HL)', '#HL EER RGB PASIVO BLOQUEADOS EN SAP', 'Conteo fisico vs bloqueo en sistema no coindicen', array['Realizar reconteo de referencia con diferencia.', 'Validar posiciones de envase pasivo.', 'Realizar bloqueo con reconteo.', 'Confirmar que coincida fisico vs sistema.']::text[], 5),
  ('maquila-exportacion', 'Daño de Equipo Termo encogido', 'Daño en banda transportadora o temperatura del equipo', 'Fallas en plan de mantenimiento preventivo', array['Mantenimiento externo y apoyo con equipo de maquila nacional']::text[], 1),
  ('maquila-exportacion', 'Daño de equipo de Pegante', 'Daño en manguera o boquilla de inyección', 'Fallas en plan de mantenimiento preventivo', array['Mantenimiento externo y apoyo con equipo de maquila nacional']::text[], 2),
  ('maquila-exportacion', 'Fallas en la productividad por persona', 'Ausencia de personal', 'Ausentismo no justificado', array['Sinergias con procesos WH']::text[], 3),
  ('maquila-exportacion', 'Falta de multiempaque', 'Sin disponibilidad de cartón versus plan', 'Falta de monitoreo de plan de abastecimiento de insumos', array['Apoyo de personal a Maquila Nacional']::text[], 4),
  ('maquila-exportacion', 'Falta de estibas para operación', 'Sin disponibilidad de cartón versus plan', 'Falta de monitoreo de plan de abastecimiento de insumos', array['Pedido local con proveedor y uso de estiba cerveceria']::text[], 5),
  ('maquila-nacional', 'Daño de Equipo Termo encogido', 'Daño en banda transportadora o temperatura del equipo', 'Fallas en plan de mantenimiento preventivo', array['Mantenimiento externo y apoyo con equipo de maquila Exportacion']::text[], 1),
  ('maquila-nacional', 'Daño de equipo de Pegante', 'Daño en manguera o boquilla de inyección', 'Fallas en plan de mantenimiento preventivo', array['Mantenimiento externo y apoyo con equipo de maquila Exportacion']::text[], 2),
  ('maquila-nacional', 'Fallas en la productividad por persona', 'Ausencia de personal', 'Ausentismo no justificado', array['Sinergias con procesos WH']::text[], 3),
  ('maquila-nacional', 'Falta de multiempaque', 'Sin disponibilidad de cartón versus plan', 'Falta de monitoreo de plan de abastecimiento de insumos', array['Apoyo de personal a Maquila Exportacion']::text[], 4),
  ('maquila-nacional', 'Falta de estibas para operación', 'Sin disponibilidad de cartón versus plan', 'Falta de monitoreo de plan de abastecimiento de insumos', array['Pedido local con proveedor y uso de estiba cerveceria']::text[], 5)
) v(area_id, fallo, causa, verificacion, plan, orden)
where not exists (select 1 from public.oc_fallas);

insert into public.oc_reuniones (nombre, orden) values
  ('Reunión de arranque de turno', 1),
  ('Reunión diaria del área', 2),
  ('Reunión semanal de Logística', 3),
  ('Comité mensual', 4)
on conflict (nombre) do nothing;

commit;
notify pgrst, 'reload schema';
