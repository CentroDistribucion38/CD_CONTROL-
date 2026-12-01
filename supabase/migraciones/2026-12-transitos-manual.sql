-- =====================================================================
-- TRÁNSITOS · AGREGAR MANUAL EN EL CRUCE ZEXI
-- Un SKU con su cantidad que suma al tránsito (ZLTIC) o al stock (ZEXI). Se puede correr varias veces.
-- =====================================================================
/* LO QUE SE AGREGA A MANO EN EL CRUCE ZEXI (el «toolbox»): un SKU con su cantidad que suma al tránsito (ZLTIC) o al
   stock del almacén de tránsito (ZEXI). Sirve para lo que se sabe y SAP todavía no muestra. No se borra al cargar la
   ZLTIC o la ZEXI nuevas: se quita a mano cuando ya no hace falta. */
create table if not exists public.tr_manual (
  id                uuid primary key default gen_random_uuid(),
  material          text not null,
  descripcion       text,
  cantidad          numeric not null check (cantidad <> 0),
  lado              text not null default 'zltic' check (lado in ('zltic', 'zexi')),
  observacion       text,
  creado_por        uuid default auth.uid() references public.perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en         timestamptz not null default now()
);
create index if not exists tr_manual_material on public.tr_manual (material);

create or replace function public.tr_manual_quien() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.creado_por := auth.uid();
  select coalesce(nullif(btrim(nombre), ''), usuario) into new.creado_por_nombre from public.perfiles where id = auth.uid();
  new.material := btrim(new.material);
  return new;
end $$;
drop trigger if exists tr_manual_quien on public.tr_manual;
create trigger tr_manual_quien before insert on public.tr_manual for each row execute function public.tr_manual_quien();

alter table public.tr_manual enable row level security;
grant select, insert, delete on public.tr_manual to authenticated;
drop policy if exists tr_manual_ver on public.tr_manual;
create policy tr_manual_ver on public.tr_manual for select to authenticated using ((select public.tr_ve()));
drop policy if exists tr_manual_poner on public.tr_manual;
create policy tr_manual_poner on public.tr_manual for insert to authenticated with check ((select public.tr_puede('/inventario/transitos/zexi')));
drop policy if exists tr_manual_quitar on public.tr_manual;
create policy tr_manual_quitar on public.tr_manual for delete to authenticated using ((select public.tr_puede('/inventario/transitos/zexi')));

/* ZEXI CONTRA ZLTIC, POR MATERIAL: el stock del almacén de tránsito debe ser lo mismo que suman los renglones en
   tránsito. Diferencia = ZEXI − ZLTIC (positiva: SAP tiene stock en tránsito que la ZLTIC no explica). Lo agregado a
   mano (tr_manual) suma a su lado y se ve aparte en manual_zexi / manual_zltic. */
drop view if exists public.v_tr_zexi;
create view public.v_tr_zexi with (security_invoker = true) as
with e as (
  select material, max(descripcion) as descripcion, max(centro) as centro, max(almacen) as almacen, max(umb) as umb,
         sum(libre) as libre, sum(control_cal) as control_cal, sum(bloqueado) as bloqueado, sum(total) as total
    from public.tr_zexi group by material
), z as (
  select material, max(descripcion) as descripcion, max(umb) as umb, sum(cantidad) as transitos, count(*) as renglones,
         count(distinct factura) as facturas
    from public.tr_zltic group by material
), m as (
  select material, max(descripcion) as descripcion,
         sum(cantidad) filter (where lado = 'zexi') as mz, sum(cantidad) filter (where lado = 'zltic') as ml, count(*) as manuales
    from public.tr_manual group by material
), k as (
  select material from e union select material from z union select material from m
)
select k.material,
       coalesce(e.descripcion, z.descripcion, m.descripcion, mt.descripcion) as descripcion,
       e.centro, e.almacen, coalesce(e.umb, z.umb) as umb,
       coalesce(e.libre, 0) as libre, coalesce(e.control_cal, 0) as control_cal, coalesce(e.bloqueado, 0) as bloqueado,
       coalesce(e.total, 0) + coalesce(m.mz, 0) as zexi,
       coalesce(z.transitos, 0) + coalesce(m.ml, 0) as transitos,
       coalesce(z.renglones, 0) as renglones, coalesce(z.facturas, 0) as facturas,
       coalesce(m.mz, 0) as manual_zexi, coalesce(m.ml, 0) as manual_zltic, coalesce(m.manuales, 0) as manuales,
       (coalesce(e.total, 0) + coalesce(m.mz, 0)) - (coalesce(z.transitos, 0) + coalesce(m.ml, 0)) as diferencia,
       case when e.material is null and m.mz is null then 'SOLO ZLTIC'
            when z.material is null and m.ml is null then 'SOLO ZEXI'
            when coalesce(e.total, 0) + coalesce(m.mz, 0) = coalesce(z.transitos, 0) + coalesce(m.ml, 0) then 'CUADRA'
            else 'DIFERENCIA' end as estado,
       mt.grupo, mt.familia
  from k
  left join e on e.material = k.material
  left join z on z.material = k.material
  left join m on m.material = k.material
  left join public.tr_materiales mt on mt.material = k.material;
grant select on public.v_tr_zexi to authenticated;

notify pgrst, 'reload schema';
