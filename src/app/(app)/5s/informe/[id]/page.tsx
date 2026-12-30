import { createClient } from "@/lib/supabase/server";
import { misPermisos } from "@/lib/permisos";
import { formatoDe, type Envio5S, type Inspeccion5S, type ItemInspeccion, type Responsable5S } from "@/modulos/cinco-s/cinco-s";
import { leerFormatos5S, leerUsuarios5S } from "@/modulos/cinco-s/datos";
import { Informe5S } from "./Informe5S";
import { Falta5S } from "../../Falta";
import "../../cinco-s.css";
import "./informe.css";

export const dynamic = "force-dynamic";

/**
 * 5S · INFORME DE UNA INSPECCIÓN — hojas carta listas para PDF.
 * Se lee todo aquí (la inspección, sus puntos, sus fotos firmadas, la anterior del área y el consecutivo del año)
 * y la pantalla solo lo acomoda en hojas y lo convierte en PDF.
 */
export default async function Informe5SPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ pdf?: string; enviar?: string }>;
}) {
  const { id } = await params;
  const { pdf, enviar } = await searchParams;
  const sb = await createClient();
  const { data: insp, error } = await sb.from("v_s5_inspecciones").select("*").eq("id", id).maybeSingle();
  if (error || !insp) return <Falta5S titulo="Informe" error={error?.message ?? "Esa inspección no existe o no tienes permiso para verla."} />;
  const i = { ...insp, cumplimiento: Number(insp.cumplimiento), meta: Number(insp.meta) } as Inspeccion5S;

  const anio = i.fecha.slice(0, 4);
  const formato = formatoDe(await leerFormatos5S(), i.formato_id);
  const [it, ft, ant, cuenta, area, resp, permisos, prevOl] = await Promise.all([
    sb.from("s5_inspeccion_puntos").select("*").eq("inspeccion_id", id),
    /* «*»: con el paso 3 trae `momento` (antes / después); sin él, todas son del antes. */
    sb.from("s5_fotos").select("*").eq("inspeccion_id", id).order("ruta"),
    i.area_id
      ? (formato.id ? sb.from("s5_inspecciones").select("cumplimiento, fecha, creado").eq("formato_id", formato.id) : sb.from("s5_inspecciones").select("cumplimiento, fecha, creado"))
          .eq("area_id", i.area_id)
          .or(`fecha.lt.${i.fecha},and(fecha.eq.${i.fecha},creado.lt.${i.creado})`)
          .order("fecha", { ascending: false }).order("creado", { ascending: false }).limit(1)
      : Promise.resolve({ data: [] as { cumplimiento: number }[] }),
    (formato.id ? sb.from("s5_inspecciones").select("id", { count: "exact", head: true }).eq("formato_id", formato.id) : sb.from("s5_inspecciones").select("id", { count: "exact", head: true }))
      .gte("fecha", `${anio}-01-01`).lte("creado", i.creado),
    i.area_id ? sb.from("s5_areas").select("responsable_id").eq("id", i.area_id).maybeSingle() : Promise.resolve({ data: null }),
    sb.from("s5_responsables").select("*").order("nombre"),
    misPermisos(),
    /* Los nombres de Supervisor OL que ya se han escrito, para sugerirlos al escribir. */
    sb.from("s5_inspecciones").select("firma_ol").not("firma_ol", "is", null).order("creado", { ascending: false }).limit(300),
  ]);
  /* QUIÉN ES QUIÉN EN 5S (se abre por pantalla):
     · ve5s: tiene alguna pantalla de 5S fuera de Acciones → lee las inspecciones como quien manda (base: s5_ve()).
     · gestiona: Historial con editar → envía el informe, quita envíos y califica las acciones (base: s5_edita('/5s/historial')). */
  const ve5s = permisos.manda || ["/5s", "/5s/cronograma", "/5s/plan", "/5s/historial", "/5s/tablero", "/5s/maestro"].some((r) => permisos.puedeVer(r));
  const gestiona = permisos.manda || permisos.puedeEditar("/5s/historial");
  /* El cargo del responsable: el que quedó en la inspección (paso 10). Las de antes no lo tienen: se toma el del
     responsable del área, solo si es la misma persona que quedó en la inspección. */
  let cargo: string | null = i.responsable_cargo ?? null;
  const respId = (area.data as { responsable_id: string | null } | null)?.responsable_id;
  if (!cargo && respId) {
    const { data } = await sb.from("s5_responsables").select("nombre, cargo").eq("id", respId).maybeSingle();
    if (data && data.nombre === i.responsable) cargo = data.cargo ?? null;
  }
  const rutas = (ft.data ?? []).map((f) => f.ruta as string);
  const firmadas = rutas.length ? await sb.storage.from("cinco-s").createSignedUrls(rutas, 3600) : { data: [] };
  const url = new Map((firmadas.data ?? []).map((x) => [x.path, x.signedUrl]));
  /* LA FIRMA DEL AUDITOR: la que se hizo en la pantalla al guardar (las de antes no la tienen). */
  const fa = await sb.storage.from("cinco-s").createSignedUrl(`${id}/firma-auditor.png`, 3600);
  /* LOS MÓDULOS de la calle que se recorrieron (sin su SQL, ninguno). */
  const mods = await sb.from("s5_modulos_evaluados").select("calle, modulo, cumple").eq("inspeccion_id", id);
  const ordenMod = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true });
  const iS = (s: string) => { const k = formato.secciones.findIndex((x) => x.clave === s); return k < 0 ? 99 : k };
  const items = ((it.data ?? []) as ItemInspeccion[]).map((x) => ({ ...x, peso: Number(x.peso), zona: x.zona ?? null }))
    .sort((a, b) => iS(a.s) - iS(b.s) || a.orden - b.orden);
  let prev = (ant.data ?? [])[0] as { cumplimiento: number } | undefined;
  let consecutivo = cuenta.count ?? 1;
  /* QUIEN SOLO RECIBIÓ EL INFORME (no tiene pantallas de 5S) no alcanza a leer las otras inspecciones: la anterior del
     área y el consecutivo del año los da la base (paso 11). Quien tiene alguna pantalla de 5S las lee como quien manda. */
  if (!ve5s) {
    const { data: c } = await sb.rpc("s5_informe_cuentas", { p_insp: id });
    const x = c as { anterior: number | null; cuenta: number } | null;
    if (x) { prev = x.anterior == null ? undefined : { cumplimiento: Number(x.anterior) }; consecutivo = x.cuenta || 1 }
  }
  /* A QUIÉN SE ENVIÓ y cómo van sus acciones (paso 11; sin su SQL, nada). */
  const [env, acc, usuarios] = await Promise.all([
    sb.from("s5_envios").select("*").eq("inspeccion_id", id).order("enviado_en"),
    sb.from("v_s5_acciones").select("estado").eq("inspeccion_id", id),
    gestiona ? leerUsuarios5S() : Promise.resolve([]),
  ]);
  const estados = ((acc.error ? [] : acc.data) ?? []) as { estado: string }[];

  return (
    <Informe5S
      datos={{
        insp: i, items, cargo,
        fotos: (ft.data ?? []).map((f) => ({ item_id: (f.item_id as string | null) ?? null, modulo: (f.modulo as string | null | undefined) ?? null, url: url.get(f.ruta as string) ?? "", momento: (f.momento === "despues" ? "despues" : "antes") as "antes" | "despues" })).filter((f) => f.url),
        anterior: prev ? Number(prev.cumplimiento) : null,
        numero: `${formato.clave.toUpperCase()}-${anio}-${String(consecutivo).padStart(4, "0")}`,
        formato,
        firma: fa.error ? null : fa.data?.signedUrl ?? null,
        modulos: mods.error ? [] : ((mods.data ?? []) as { calle: string; modulo: string; cumple: boolean }[]).sort((a, b) => ordenMod(a.modulo, b.modulo)),
      }}
      descargar={pdf === "1"}
      responsables={(resp.data ?? []) as Responsable5S[]}
      areaResp={respId ?? null}
      puedeFirmar={permisos.puedeEditar("/5s") || permisos.puedeEditar("/5s/historial")}
      olPrevios={[...new Set(((prevOl.data ?? []) as { firma_ol: string }[]).map((x) => x.firma_ol.trim()).filter(Boolean))].slice(0, 30)}
      manda={gestiona}
      verPlan={permisos.manda || permisos.puedeVer("/5s/plan")}
      nueva={permisos.manda || permisos.puedeVer("/5s")}
      envios={env.error ? null : ((env.data ?? []) as Envio5S[])}
      acciones={acc.error ? null : {
        total: estados.length,
        cerradas: estados.filter((x) => x.estado === "por_calificar" || x.estado === "calificada").length,
        vencidas: estados.filter((x) => x.estado === "vencida").length,
      }}
      usuarios={usuarios}
      abrirEnvio={enviar === "1"}
    />
  );
}
