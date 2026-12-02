-- =====================================================================
-- CONTROL · RECIBO — la ORDEN DE RECIBO en el celular.
--
--   TORRE DE CONTROL  carga el camión que llega: placa, CD origen, documento, transportadora y tipo de vehículo.
--   VERIFICADOR       escoge la placa y llena el camión estiba por estiba (o varias iguales de una vez):
--                     material (código o boom del área de trabajo), cajas y novedad (rotura, falta, revisión, sucio).
--
-- El camión es un SIDER de 36 estibas: lado conductor y lado ayudante, cada uno arriba y abajo, 9 a lo largo.
-- Si el vehículo es más largo, el verificador le agrega columnas con «+».
--
-- TODO ES PARAMETRIZABLE (Maestro): materiales del área de trabajo (código ↔ boom), CD de origen,
-- transportadoras, placas (recuerdan su transportadora) y tipos de vehículo.
--
-- No toca nada de lo que ya existe. Se puede correr varias veces.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- MAESTROS
-- ---------------------------------------------------------------------
create table if not exists public.recibo_materiales (
  codigo        text primary key,
  boom          text unique,                 -- el código de la canasta con envase (550137 ↔ 3500162)
  descripcion   text not null,
  familia       text not null check (familia in ('envase', 'cajas', 'retornable', 'lata', 'pet')),
  cajas_estiba  numeric(10,2),               -- lo que trae una estiba completa (se propone al verificar)
  activo        boolean not null default true,
  orden         integer not null default 0,
  creado_en     timestamptz not null default now()
);

create table if not exists public.recibo_origenes (
  codigo    text primary key,
  nombre    text not null,
  activo    boolean not null default true,
  orden     integer not null default 0
);

create table if not exists public.recibo_transportadoras (
  nombre    text primary key,
  activo    boolean not null default true
);

create table if not exists public.recibo_tipos_vh (
  clave     text primary key,
  nombre    text not null,
  columnas  smallint not null default 9 check (columnas between 1 and 30),  -- estibas a lo largo, por lado y nivel
  activo    boolean not null default true,
  orden     integer not null default 0
);

create table if not exists public.recibo_placas (
  placa          text primary key,
  transportadora text references public.recibo_transportadoras (nombre) on update cascade on delete set null,
  tipo_vh        text references public.recibo_tipos_vh (clave) on update cascade on delete set null,
  activo         boolean not null default true,
  creado_en      timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- EL CAMIÓN QUE LLEGA Y SUS ESTIBAS
-- ---------------------------------------------------------------------
create table if not exists public.recibo_viajes (
  id             uuid primary key default gen_random_uuid(),
  placa          text not null,
  origen         text not null,
  documento      text not null,
  transportadora text,
  destino        text,
  tipo_vh        text not null default 'sider',
  columnas       smallint not null default 9 check (columnas between 1 and 30),
  verificador    uuid references public.perfiles (id) on delete set null,   -- asignado por la torre (opcional)
  estado         text not null default 'por_verificar' check (estado in ('por_verificar', 'verificando', 'cerrado', 'anulado')),
  observacion    text,
  llego_en       timestamptz not null default now(),
  creado_por     uuid default auth.uid(),
  verificado_por uuid references public.perfiles (id) on delete set null,
  iniciado_en    timestamptz,
  cerrado_en     timestamptz
);
alter table public.recibo_viajes add column if not exists destino text;   -- CD destino (para el formato impreso)
create index if not exists recibo_viajes_estado on public.recibo_viajes (estado, llego_en desc);
create index if not exists recibo_viajes_llego on public.recibo_viajes (llego_en desc);

create table if not exists public.recibo_estibas (
  id            uuid primary key default gen_random_uuid(),
  viaje_id      uuid not null references public.recibo_viajes (id) on delete cascade,
  lado          text not null check (lado in ('conductor', 'ayudante')),
  nivel         text not null check (nivel in ('arriba', 'abajo')),
  columna       smallint not null check (columna between 1 and 30),
  codigo        text not null,               -- el código del material (o del envase, si se escogió por boom)
  boom          boolean not null default false,  -- true = canasta con envase (se escogió por el código boom)
  descripcion   text,
  familia       text,
  cajas         numeric(10,2) not null default 0 check (cajas >= 0),
  rotura        numeric(10,2) not null default 0 check (rotura >= 0),
  falta         numeric(10,2) not null default 0 check (falta >= 0),
  revision      numeric(10,2) not null default 0 check (revision >= 0),
  sucio         numeric(10,2) not null default 0 check (sucio >= 0),
  vence         date,
  fuera_maestro boolean not null default false,   -- el código no estaba en el área de trabajo
  verificado_por uuid default auth.uid(),
  verificado_en  timestamptz not null default now(),
  unique (viaje_id, lado, nivel, columna)
);
create index if not exists recibo_estibas_viaje on public.recibo_estibas (viaje_id);

-- ---------------------------------------------------------------------
-- PERMISOS: /recibo (Verificar), /recibo/llegadas (Torre de control), /recibo/maestro.
-- Quien ve cualquiera lee; escribir lo decide cada pantalla.
-- ---------------------------------------------------------------------
create or replace function public.recibo_puede_ver()
returns boolean language sql stable security definer set search_path = public as $$
  select public.mi_nivel_pantalla('/recibo') <> 'ninguno'
      or public.mi_nivel_pantalla('/recibo/llegadas') <> 'ninguno'
      or public.mi_nivel_pantalla('/recibo/maestro') <> 'ninguno'
$$;
grant execute on function public.recibo_puede_ver() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['recibo_materiales', 'recibo_origenes', 'recibo_transportadoras', 'recibo_tipos_vh',
                           'recibo_placas', 'recibo_viajes', 'recibo_estibas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ver', t);
    execute format('create policy %I on public.%I for select using (public.recibo_puede_ver())', t || '_ver', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Maestros: Maestro en «editar». Las placas y transportadoras también las crea la torre al cargar un camión.
do $$
declare t text;
begin
  foreach t in array array['recibo_materiales', 'recibo_origenes', 'recibo_tipos_vh'] loop
    execute format('drop policy if exists %I on public.%I', t || '_esc', t);
    execute format('create policy %I on public.%I for all
      using (public.mi_nivel_pantalla(''/recibo/maestro'') = ''editar'')
      with check (public.mi_nivel_pantalla(''/recibo/maestro'') = ''editar'')', t || '_esc', t);
  end loop;
  foreach t in array array['recibo_placas', 'recibo_transportadoras'] loop
    execute format('drop policy if exists %I on public.%I', t || '_esc', t);
    execute format('create policy %I on public.%I for all
      using (public.mi_nivel_pantalla(''/recibo/maestro'') = ''editar'' or public.mi_nivel_pantalla(''/recibo/llegadas'') = ''editar'')
      with check (public.mi_nivel_pantalla(''/recibo/maestro'') = ''editar'' or public.mi_nivel_pantalla(''/recibo/llegadas'') = ''editar'')', t || '_esc', t);
  end loop;
end $$;

-- Viajes: los crea y corrige la torre; el verificador los mueve (verificando → cerrado) y les agrega columnas.
drop policy if exists recibo_viajes_ins on public.recibo_viajes;
create policy recibo_viajes_ins on public.recibo_viajes for insert
  with check (public.mi_nivel_pantalla('/recibo/llegadas') = 'editar');
drop policy if exists recibo_viajes_upd on public.recibo_viajes;
create policy recibo_viajes_upd on public.recibo_viajes for update
  using (public.mi_nivel_pantalla('/recibo/llegadas') = 'editar' or public.mi_nivel_pantalla('/recibo') = 'editar');
drop policy if exists recibo_viajes_del on public.recibo_viajes;
create policy recibo_viajes_del on public.recibo_viajes for delete
  using (public.mi_nivel_pantalla('/recibo/llegadas') = 'editar');

-- Estibas: las llena el verificador.
drop policy if exists recibo_estibas_esc on public.recibo_estibas;
create policy recibo_estibas_esc on public.recibo_estibas for all
  using (public.mi_nivel_pantalla('/recibo') = 'editar')
  with check (public.mi_nivel_pantalla('/recibo') = 'editar');

-- Por rol (no pisa lo ya puesto a mano): admin y supervisor editan las tres pantallas.
do $$
begin
  if to_regclass('public.rol_permisos') is not null then
    insert into public.rol_permisos (rol, seccion, nivel)
    select r.clave, s.ruta, 'editar'::public.nivel_permiso
      from public.roles r
      cross join (values ('/recibo'), ('/recibo/llegadas'), ('/recibo/maestro')) as s(ruta)
     where r.clave in ('admin', 'supervisor')
    on conflict (rol, seccion) do nothing;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- SOPORTE FOTOGRÁFICO DEL VEHÍCULO: fotos selladas (placa, hora) tomadas por el verificador.
-- Bucket privado «recibo»: ve quien ve Recibo, sube quien verifica, borra quien verifica o la torre.
-- ---------------------------------------------------------------------
create table if not exists public.recibo_fotos (
  id         uuid primary key default gen_random_uuid(),
  viaje_id   uuid not null references public.recibo_viajes (id) on delete cascade,
  ruta       text not null unique,
  etiqueta   text not null default 'Vehículo',
  bytes      integer,
  tomada_en  timestamptz,
  subido_por uuid default auth.uid(),
  creado_en  timestamptz not null default now()
);
create index if not exists recibo_fotos_viaje on public.recibo_fotos (viaje_id, creado_en);
alter table public.recibo_fotos enable row level security;
grant select, insert, update, delete on public.recibo_fotos to authenticated;
drop policy if exists recibo_fotos_ver on public.recibo_fotos;
create policy recibo_fotos_ver on public.recibo_fotos for select using (public.recibo_puede_ver());
drop policy if exists recibo_fotos_ins on public.recibo_fotos;
create policy recibo_fotos_ins on public.recibo_fotos for insert with check (public.mi_nivel_pantalla('/recibo') = 'editar');
drop policy if exists recibo_fotos_del on public.recibo_fotos;
create policy recibo_fotos_del on public.recibo_fotos for delete
  using (public.mi_nivel_pantalla('/recibo') = 'editar' or public.mi_nivel_pantalla('/recibo/llegadas') = 'editar');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recibo', 'recibo', false, 15728640, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 15728640,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists recibo_fotos_obj_ver on storage.objects;
create policy recibo_fotos_obj_ver on storage.objects
  for select to authenticated using (bucket_id = 'recibo' and public.recibo_puede_ver());
drop policy if exists recibo_fotos_obj_subir on storage.objects;
create policy recibo_fotos_obj_subir on storage.objects
  for insert to authenticated with check (bucket_id = 'recibo' and public.mi_nivel_pantalla('/recibo') = 'editar');
drop policy if exists recibo_fotos_obj_borrar on storage.objects;
create policy recibo_fotos_obj_borrar on storage.objects
  for delete to authenticated using (bucket_id = 'recibo'
    and (public.mi_nivel_pantalla('/recibo') = 'editar' or public.mi_nivel_pantalla('/recibo/llegadas') = 'editar'));

-- ---------------------------------------------------------------------
-- DATOS INICIALES (del Excel «Área de trabajo» y del formato ORDEN DE RECIBO). Se editan en el Maestro.
-- ---------------------------------------------------------------------
insert into public.recibo_tipos_vh (clave, nombre, columnas, orden) values ('sider', 'Sider · 36 estibas', 9, 1)
on conflict (clave) do nothing;

-- Los CENTROS DE DISTRIBUCIÓN (origen y destino). Se buscan por código o por nombre.
insert into public.recibo_origenes (codigo, nombre, orden) values
  ('AG01', 'Barranquilla', 1),
  ('AG03', 'Santa Marta', 2),
  ('AG04', 'Valledupar', 3),
  ('AG05', 'Corozal', 4),
  ('AV01', 'Yumbo', 5),
  ('AV02', 'Bucaramanga', 6),
  ('AV03', 'Barranquilla', 7),
  ('AV04', 'Tibasosa', 8),
  ('AV05', 'Itagüí', 9),
  ('AV06', 'Tocancipá', 10),
  ('AV10', 'Turbaco', 11),
  ('AV11', 'Santa Marta', 12),
  ('AV12', 'Valledupar', 13),
  ('AV13', 'Corozal', 14),
  ('AV16', 'Pereira', 15),
  ('AV18', 'Neiva', 16),
  ('AV19', 'Villavicencio', 17),
  ('AV20', 'Cúcuta', 18),
  ('AV23', 'Bga Girón', 19),
  ('AV25', 'Honda', 20),
  ('AV26', 'Autosur', 21),
  ('AV29', 'San Andrés', 22),
  ('AV30', 'Riohacha', 23),
  ('AV31', 'Bosconia', 24),
  ('AV32', 'Magangué', 25),
  ('AV33', 'Aguachica', 26),
  ('AV35', 'San Gil', 27),
  ('AV36', 'Fonseca', 28),
  ('AV37', 'Barrancabermeja', 29),
  ('AV38', 'Curumaní', 30),
  ('AV39', 'Montería', 31),
  ('AV40', 'Caucasia', 32),
  ('AV41', 'Apartadó', 33),
  ('AV48', 'KACartagena', 34),
  ('AV49', 'Barranquilla 2', 35),
  ('AV50', 'Funza', 36),
  ('AV55', 'Girardota', 37),
  ('AV74', 'Arenosa', 38),
  ('AV76', 'Galapa', 39),
  ('AV77', 'Forjandes', 40),
  ('BA02', 'Bucaramanga', 41),
  ('BA04', 'Tibasosa', 42),
  ('BA10', 'Cúcuta', 43),
  ('BA20', 'Fabrica de Tapas', 44),
  ('BA26', 'Tocancipá', 45),
  ('BA27', 'Cerveceria Tocancipá', 46),
  ('BA28', 'Atlantico', 47),
  ('BA35', 'Santa Marta FERREO', 48),
  ('CV01', 'Yumbo', 49),
  ('IG01', 'Indugral', 50),
  ('MC04', 'Cartagena', 51),
  ('UN01', 'Itagüí', 52),
  ('UN02', 'Montería', 53),
  ('UN03', 'Honda - Unión', 54),
  ('UN05', 'Caucasia', 55),
  ('UN06', 'Apartadó', 56),
  ('UN07', 'Rionegro', 57),
  ('UN14', 'Cartagena Unión', 58)
on conflict (codigo) do update set nombre = excluded.nombre, orden = excluded.orden;
-- Los almacenes que traía una versión anterior (AG18, AG22…) no son centros: se quitan si nunca se usaron.
delete from public.recibo_origenes o
 where o.codigo not in ('AG01','AG03','AG04','AG05','AV01','AV02','AV03','AV04','AV05','AV06','AV10','AV11','AV12','AV13','AV16','AV18','AV19','AV20','AV23','AV25','AV26','AV29','AV30','AV31','AV32','AV33','AV35','AV36','AV37','AV38','AV39','AV40','AV41','AV48','AV49','AV50','AV55','AV74','AV76','AV77','BA02','BA04','BA10','BA20','BA26','BA27','BA28','BA35','CV01','IG01','MC04','UN01','UN02','UN03','UN05','UN06','UN07','UN14')
   and not exists (select 1 from public.recibo_viajes v where v.origen = o.codigo or v.destino = o.codigo);

insert into public.recibo_transportadoras (nombre) values
  ('Logisinú'), ('Gavilanes'), ('Paruma'), ('CTC'), ('Cervilicores')
on conflict (nombre) do nothing;

-- Las placas NO se cargan de antemano: la torre las escribe (3 letras y 3 números) y cada una se aprende sola.
-- Si una versión anterior de este archivo las cargó y nunca se usaron, se quitan.
delete from public.recibo_placas p
 where p.placa in ('TGK775','JYM957','LQO766','LKK479','JYM958','JYW540','NLW768','LUN900','WCO324','SBL516','SBL485',
                   'SBL486','TLQ792','LKK703','VCM547','SNM706','SNO319','XJA088','SZK166','XKE636','TZK505','SNR174')
   and not exists (select 1 from public.recibo_viajes v where v.placa = p.placa);

-- Envase vacío y cajas vacías, con su boom (canasta con envase).
insert into public.recibo_materiales (codigo, boom, descripcion, familia, cajas_estiba, orden) values
  ('3500162', '550137', 'Envase Marrón 330R', 'envase', 45, 1),
  ('3500213', '550170', 'Envase Flint 330R', 'envase', 45, 2),
  ('3500232', '550180', 'Envase Green 330R', 'envase', 45, 3),
  ('3500312', '550264', 'Envase Marrón 350R Nueva', 'envase', 45, 4),
  ('3500005', '550283', 'Envase Costeñita 175R', 'envase', 54, 5),
  ('3500207', '550171', 'Botella Marrón 225R', 'envase', null, 6),
  ('3500373', '550286', 'Envase Marrón 750R', 'envase', 36, 7),
  ('3500383', '550289', 'Envase Flint 750R', 'envase', 36, 8),
  ('3500446', '550344', 'Envase Marrón Club Col 330R', 'envase', 45, 9),
  ('3500887', '550439', 'Botella Flint 1000R', 'envase', 36, 10),
  ('3500888', '550438', 'Botella Marrón 1000CC', 'envase', 36, 11),
  ('3501225', '550443', 'Botella Flint 250 CC', 'envase', 45, 12),
  ('3501226', '550445', 'Botella Marrón 250 CC', 'envase', 45, 13),
  ('3500472', '550376', 'Envase Flint 175R', 'envase', 54, 14),
  ('3501430', '550448', 'Envase Costeña Bacana 320CC R', 'envase', 45, 15),
  ('3503016', '550466', 'Envase Marrón Budweiser 250cc R', 'envase', 45, 16),
  ('3501539', '550452', 'Botella Marrón 850 ML R', 'envase', 36, 17),
  ('412644', null, 'Envase Marrón 330NR Nuevo', 'envase', null, 18),
  ('412671', null, 'Envase Marrón 330NR Club Colombia Nueva', 'envase', null, 19),
  ('412707', null, 'Envase Flint Águila 330NR Nuevo', 'envase', null, 20),
  ('421887', null, 'Envase Flint Corona 210ML Reusable ESP', 'envase', null, 21),
  ('3500159', '550135', 'Caja Plástica Café 330cc X 30', 'cajas', null, 30),
  ('3500231', '550185', 'Caja Plástica Café 225cc X 38', 'cajas', null, 31),
  ('3500374', '550287', 'Caja Plástica Marrón 750cc x 16', 'cajas', null, 32),
  ('3501211', '550441', 'Caja Plástica Marrón 1000cc x13', 'cajas', null, 33),
  ('3501224', '550444', 'Caja Plástica Marrón 250cc x38', 'cajas', null, 34),
  ('3500025', '550024', 'Barril Acero INOX DIN 30 LT', 'cajas', null, 35),
  ('3500026', '550025', 'Barril Acero INOX DIN 50 LT', 'cajas', null, 36),
  ('3500493', null, 'Barril Acero INOX DIN 20 LT', 'cajas', null, 37),
  ('3500587', '550427', 'BBC Barril Acero INOX DIN 30 LT', 'cajas', null, 38),
  ('3500024', '550032', 'Cilindro CO2 20 kg', 'cajas', null, 39),
  ('3500163', '550186', 'Estiba Cerv. Madera 1280X1080X120', 'cajas', null, 40)
on conflict (codigo) do nothing;

-- Producto retornable, TW-lata y PET (del formato).
insert into public.recibo_materiales (codigo, descripcion, familia, orden) values
  ('31', 'Club Col Brr 30L X 1', 'retornable', 100), ('3760', 'Club Col NG R 330cc X 30 N', 'retornable', 101),
  ('9139', 'Águila Light RN 250cc X 38', 'retornable', 102), ('2183', 'Pony Malta R 225cc X 38', 'retornable', 103),
  ('2511', 'Cola&Pola RN 330cc X 30', 'retornable', 104), ('7780', 'BBC Lager Brr 30L x 1', 'retornable', 105),
  ('7790', 'BBC Cajicá Miel Brr 30L X 1', 'retornable', 106), ('3583', 'Águila R 750cc X 16', 'retornable', 107),
  ('3659', 'Poker R 750cc X 16', 'retornable', 108), ('15781', 'Club Col Dorada R 850CCX13', 'retornable', 109),
  ('13451', 'Costeña Bacana BR 320CCX30', 'retornable', 110), ('3664', 'Águila Lig R 750cc x 16', 'retornable', 111),
  ('2976', 'Cola&Pola Lta 330cc X 6', 'lata', 200), ('8923', 'Azteca Lata 330 X 6', 'lata', 201),
  ('1413', 'Costeña Lta 330cc X 6', 'lata', 202), ('14703', 'Águila 0.0 Lta 330CCX6', 'lata', 203),
  ('7993', 'Budweiser Lta CO 269ccX24', 'lata', 204), ('9672', 'Budweiser Lta CO 269ccX6', 'lata', 205),
  ('8042', 'Budweiser NR 250ccX6', 'lata', 206), ('7991', 'Budweiser NR 250CCX24', 'lata', 207),
  ('3228', 'Redds Cold Lta 269ccX6', 'lata', 208), ('5257', 'Club Col NG Lta 330ccX6 N', 'lata', 209),
  ('5255', 'Club Col RJ Lta 330ccX6 N', 'lata', 210), ('20463', 'Stella Artois NRB 300CC X6', 'lata', 211),
  ('17154', 'Corona Extra 269 Lta X24 REM', 'lata', 212), ('17155', 'Corona Extra 269 Lta X6 REM', 'lata', 213),
  ('15366', 'Stella Artois Lata 269 x6', 'lata', 214), ('13766', 'Bahía Lta 330CC X 6', 'lata', 215),
  ('14647', 'Stella Artois NR 330 X6', 'lata', 216), ('19303', 'Bahía Lager Lta 330CC X6', 'lata', 217),
  ('7599', 'BBC Cajicá Miel NR330CCX4', 'lata', 218), ('7605', 'BBC Monserrate RJ NR330CCX4', 'lata', 219),
  ('20050', 'Corona NRB 330CC X6', 'lata', 220), ('9508', 'Coronita NR 210cc X 6', 'lata', 221),
  ('9509', 'Corona NR 355cc X 6', 'lata', 222), ('7596', 'BBC Lager NR330CCX6', 'lata', 223),
  ('19898', 'Michelob Ultra BNR Ámbar 355CC X6', 'lata', 224), ('5630', 'Águila Lta 473cc X 6', 'lata', 225),
  ('11969', 'Pony Malta Pet 2.0L X6', 'pet', 300), ('12026', 'Agua Zalva Sin Gas Pet 600 X 12', 'pet', 301),
  ('21173', 'Pony Less Sugar 1000CC X15', 'pet', 302)
on conflict (codigo) do nothing;

commit;
notify pgrst, 'reload schema';
