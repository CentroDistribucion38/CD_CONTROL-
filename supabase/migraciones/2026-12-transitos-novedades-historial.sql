-- =====================================================================
-- TRÁNSITOS · NOVEDADES · EL HISTORIAL (para el TABLERO)
--
-- «Quiero otra hoja que diga Tablero, para ir llevando el ranking por CD de las novedades. El tema es que cuando quedan
--  cerradas no aparecen, porque uno va actualizando los tránsitos. Necesito gráficas de las novedades por origen, por
--  causal, el tiempo para responder, Pareto de todo eso, y poder compartirlas.»
--
-- La ZLTIC se reemplaza en cada carga: lo que se cierra sale de tránsitos y con ello su origen, su cantidad y su fecha de
-- entrada. Por eso cada novedad que sale en la pantalla de Novedades queda GUARDADA aquí (una fila por entrega y
-- posición) con todo lo que tenía, y se sigue actualizando mientras está abierta. Cuando deja de salir (la entrega salió
-- de la ZLTIC, o le cambiaron el tipo a uno que no va en Novedades, p. ej. CERRADO), se marca cerrada con la hora:
--   · si le cambiaron el tipo: la hora de ese cambio;
--   · si salió de la ZLTIC: la hora de la primera carga de ZLTIC después de la última vez que se vio.
-- Si vuelve a salir, se reabre. El correo de la entrega (tr_nov_correos) le pone la hora del correo y el verificador.
--
-- Lo registra tr_nov_registrar(), que corre solo cada vez que se abre Novedades o el Tablero. Se puede correr varias veces.
-- =====================================================================
begin;

create table if not exists public.tr_nov_historial (
  id            bigserial primary key,
  entrega       text not null,
  pos           text not null,
  material      text,
  descripcion   text,
  factura       text,
  alm_origen    text,
  origen        text,
  placa         text,
  cantidad      numeric,
  cantidad_real numeric,
  diferencia    numeric,
  tipo          text,
  causal        text,
  observacion   text,
  f_entrada     date,
  h_entrada     time,
  fecha_sm      date,
  manual        boolean not null default false,
  primera_vez   timestamptz not null default now(),
  visto_en      timestamptz not null default now(),
  cerrada_en    timestamptz,
  cierre        text,
  correo_en     timestamptz,
  verificador   text,
  unique (entrega, pos)
);
create index if not exists tr_nov_historial_origen on public.tr_nov_historial (origen);
create index if not exists tr_nov_historial_abiertas on public.tr_nov_historial (cerrada_en) where cerrada_en is null;

alter table public.tr_nov_historial enable row level security;
grant select on public.tr_nov_historial to authenticated;
drop policy if exists tr_nov_historial_ver on public.tr_nov_historial;
create policy tr_nov_historial_ver on public.tr_nov_historial for select to authenticated using ((select public.tr_ve()));

create or replace function public.tr_nov_registrar() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_nuevas int := 0; v_cerradas int := 0; v_abiertas int := 0;
begin
  /* Sin sesión (SQL Editor) corre; con sesión, solo quien ve tránsitos. */
  if auth.uid() is not null and not public.tr_ve() then raise exception 'Sin permiso para ver tránsitos'; end if;

  create temporary table if not exists tr_nov_ahora (
    entrega text, pos text, material text, descripcion text, factura text, alm_origen text, origen text, placa text,
    cantidad numeric, cantidad_real numeric, tipo text, causal text, observacion text, f_entrada date, h_entrada time,
    fecha_sm date, manual boolean
  ) on commit drop;
  truncate tr_nov_ahora;

  /* LO QUE HOY SALE EN NOVEDADES: la misma regla de la pantalla (tipo marcado; causal sin quitar, o barril) y lo agregado a mano. */
  insert into tr_nov_ahora
  select v.entrega, v.pos, v.material, v.descripcion, v.factura, v.alm_origen, coalesce(v.cd, v.alm_origen), coalesce(v.placa_entrada, v.placa),
         v.cantidad, v.cantidad_real, v.tipo, v.causal, v.observacion, v.f_entrada, v.h_entrada, v.fecha_sm, false
    from public.v_tr_transitos v
    join public.tr_tipos t on t.id = v.tipo_id
    left join public.tr_causales c on c.id = v.causal_id
   where t.en_novedades and (v.causal_id is null or c.en_novedades is not false or v.descripcion ilike '%barril%');
  insert into tr_nov_ahora
  select coalesce(nullif(btrim(m.entrega), ''), 'SIN ENTREGA'), 'M-' || m.id::text, m.material, m.descripcion, m.factura, m.alm_origen,
         coalesce(nullif(btrim(m.cd), ''), m.alm_origen), null, m.cantidad, m.cantidad_real, t.nombre, c.nombre, m.observacion,
         m.f_entrada, m.h_entrada, null, true
    from public.tr_nov_manual m
    left join public.tr_tipos t on t.id = m.tipo_id
    left join public.tr_causales c on c.id = m.causal_id;

  select count(*) into v_nuevas from tr_nov_ahora a where not exists (select 1 from public.tr_nov_historial h where h.entrega = a.entrega and h.pos = a.pos);

  /* GUARDAR / ACTUALIZAR lo abierto (y reabrir lo que vuelve a salir). */
  insert into public.tr_nov_historial as h (entrega, pos, material, descripcion, factura, alm_origen, origen, placa, cantidad, cantidad_real,
         diferencia, tipo, causal, observacion, f_entrada, h_entrada, fecha_sm, manual)
  select a.entrega, a.pos, a.material, a.descripcion, a.factura, a.alm_origen, a.origen, a.placa, a.cantidad, a.cantidad_real,
         case when a.cantidad_real is null then null else a.cantidad_real - coalesce(a.cantidad, 0) end,
         a.tipo, a.causal, a.observacion, a.f_entrada, a.h_entrada, a.fecha_sm, a.manual
    from tr_nov_ahora a
  on conflict (entrega, pos) do update set
    material = excluded.material, descripcion = excluded.descripcion, factura = coalesce(excluded.factura, h.factura),
    alm_origen = coalesce(excluded.alm_origen, h.alm_origen), origen = coalesce(excluded.origen, h.origen), placa = coalesce(excluded.placa, h.placa),
    cantidad = excluded.cantidad, cantidad_real = excluded.cantidad_real, diferencia = excluded.diferencia,
    tipo = excluded.tipo, causal = excluded.causal, observacion = excluded.observacion,
    f_entrada = coalesce(excluded.f_entrada, h.f_entrada), h_entrada = coalesce(excluded.h_entrada, h.h_entrada),
    fecha_sm = coalesce(excluded.fecha_sm, h.fecha_sm), manual = excluded.manual,
    visto_en = now(), cerrada_en = null, cierre = null;

  /* CERRAR lo que ya no sale. */
  with c as (
    update public.tr_nov_historial h set
      cerrada_en = coalesce(
        case when z.entrega is not null then n.actualizado_en end,
        (select min(g.creado_en) from public.tr_cargas g where g.tipo = 'zltic' and g.creado_en > h.visto_en),
        now()),
      cierre = case
        when h.manual then 'Quitado de Novedades'
        when z.entrega is not null then 'Pasó a ' || coalesce(t.nombre, 'otro tipo')
        else 'Salió de tránsitos' end
    from public.tr_nov_historial h2
    left join (select distinct entrega, pos from public.tr_zltic) z on z.entrega = h2.entrega and z.pos = h2.pos
    left join public.tr_novedades n on n.entrega = h2.entrega and n.pos = h2.pos
    left join public.tr_tipos t on t.id = n.tipo_id
    where h.id = h2.id and h.cerrada_en is null
      and not exists (select 1 from tr_nov_ahora a where a.entrega = h.entrega and a.pos = h.pos)
    returning 1
  ) select count(*) into v_cerradas from c;

  /* EL CORREO DE LA ENTREGA: hora y verificador. */
  update public.tr_nov_historial h set correo_en = c.creado_en, verificador = c.verificador
    from public.tr_nov_correos c
   where c.entrega = h.entrega and (h.correo_en is distinct from c.creado_en or h.verificador is distinct from c.verificador);

  select count(*) into v_abiertas from public.tr_nov_historial where cerrada_en is null;
  return jsonb_build_object('nuevas', v_nuevas, 'cerradas', v_cerradas, 'abiertas', v_abiertas);
end $$;

revoke all on function public.tr_nov_registrar() from public;
grant execute on function public.tr_nov_registrar() to authenticated;

commit;

-- Arranca con lo que hoy está en Novedades (lo cerrado antes no guardó el origen ni la cantidad: el tablero empieza hoy).
select public.tr_nov_registrar() as primera_foto;
