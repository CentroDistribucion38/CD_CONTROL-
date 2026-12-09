-- TIEMPOS GPS SOLO POR GEOCERCA: paradas (ocio) y ruta por placa, calculadas en la base para no bajar miles de posiciones.
-- Ambas corren con los permisos de quien llama (RLS de gps_posiciones: quien ve Tiempos GPS).

create index if not exists gps_posiciones_por_en on public.gps_posiciones (en);

-- PARADAS: el vehículo se queda dentro de un círculo de 40 m al menos p_min_seg segundos. Un hueco de más de 2 h
-- sin posiciones (celular apagado de noche) corta la parada. La app decide si es OCIO (dentro de una geocerca) o
-- PARADA EN VÍA (fuera de las geocercas) según dónde cae (lat, lng).
create or replace function public.gps_paradas(p_desde timestamptz, p_hasta timestamptz default now(), p_min_seg int default 900)
returns table (placa text, inicio timestamptz, fin timestamptz, segundos int, lat double precision, lng double precision, puntos int)
language plpgsql stable as $$
declare
  r record;
  c_placa text; c_lat0 double precision; c_lng0 double precision; c_ini timestamptz; c_fin timestamptz;
  s_lat double precision; s_lng double precision; n int := 0;
  d double precision;
begin
  for r in select p.placa as pl, p.lat as la, p.lng as lo, p.en as t from public.gps_posiciones p
           where p.en >= p_desde and p.en <= p_hasta order by p.placa, p.en loop
    if c_placa is not null and r.pl = c_placa and r.t - c_fin <= interval '2 hours' then
      d := 111320 * sqrt(power(r.la - c_lat0, 2) + power((r.lo - c_lng0) * cos(radians(c_lat0)), 2));
      if d <= 40 then
        c_fin := r.t; s_lat := s_lat + r.la; s_lng := s_lng + r.lo; n := n + 1;
        continue;
      end if;
    end if;
    if c_placa is not null and extract(epoch from c_fin - c_ini) >= p_min_seg then
      placa := c_placa; inicio := c_ini; fin := c_fin; segundos := extract(epoch from c_fin - c_ini)::int;
      lat := s_lat / n; lng := s_lng / n; puntos := n; return next;
    end if;
    c_placa := r.pl; c_lat0 := r.la; c_lng0 := r.lo; c_ini := r.t; c_fin := r.t; s_lat := r.la; s_lng := r.lo; n := 1;
  end loop;
  if c_placa is not null and extract(epoch from c_fin - c_ini) >= p_min_seg then
    placa := c_placa; inicio := c_ini; fin := c_fin; segundos := extract(epoch from c_fin - c_ini)::int;
    lat := s_lat / n; lng := s_lng / n; puntos := n; return next;
  end if;
end $$;

-- RUTA de una placa: un punto cada 20 s como mucho, en un solo JSON [[lat, lng, segundos_epoch], …] (sin el tope de
-- 1.000 filas de la API).
create or replace function public.gps_ruta(p_placa text, p_desde timestamptz, p_hasta timestamptz default now())
returns json language sql stable as $$
  select coalesce(json_agg(json_build_array(x.lat, x.lng, extract(epoch from x.en)::bigint) order by x.en), '[]'::json)
  from (
    select distinct on (floor(extract(epoch from p.en) / 20)) p.lat, p.lng, p.en
    from public.gps_posiciones p
    where p.placa = upper(regexp_replace(p_placa, '[\s-]', '', 'g')) and p.en >= p_desde and p.en <= p_hasta
    order by floor(extract(epoch from p.en) / 20), p.en
  ) x
$$;

grant execute on function public.gps_paradas(timestamptz, timestamptz, int) to authenticated;
grant execute on function public.gps_ruta(text, timestamptz, timestamptz) to authenticated;

-- Los viajes que quedaron abiertos cuando el GPS iba amarrado a facturación: se cierran como cancelados.
update public.gps_recorridos set estado = 'cancelado' where estado = 'en_curso';
