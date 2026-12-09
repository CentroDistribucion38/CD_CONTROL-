"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * EL MAPA (Leaflet, cargado desde cdnjs al abrir la pantalla: no engorda la app).
 * Dibuja las zonas con su etiqueta, los vehículos moviéndose suave, las líneas de flujo entre zonas
 * y deja dibujar zonas nuevas (rectángulo o polígono) con el ratón.
 */
import { useEffect, useRef, useState } from "react";
import type { Punto } from "@/modulos/traspasos/gps/geo";

declare global { interface Window { L?: any } }

const VERSION = "1.9.4";
let cargando: Promise<any> | null = null;
function cargarLeaflet(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("sin ventana"));
  if (window.L) return Promise.resolve(window.L);
  if (cargando) return cargando;
  cargando = new Promise((ok, mal) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = `https://cdnjs.cloudflare.com/ajax/libs/leaflet/${VERSION}/leaflet.min.css`;
    document.head.appendChild(css);
    const s = document.createElement("script");
    s.src = `https://cdnjs.cloudflare.com/ajax/libs/leaflet/${VERSION}/leaflet.min.js`;
    s.onload = () => ok(window.L);
    s.onerror = () => { cargando = null; mal(new Error("No se pudo cargar el mapa. Revisa la conexión.")) };
    document.head.appendChild(s);
  });
  return cargando;
}

export type CapaBase = "calles" | "oscuro" | "satelite";
/* Los fondos del mapa. CARTO empezó a pedir clave («API KEY REQUIRED» encima del mapa): calles y oscuro pasan a los
   mapas de Esri, que no la piden (los mismos del satélite). maxNativeZoom: hasta dónde hay imagen; más cerca se amplía. */
const CAPAS: Record<CapaBase, { url: string; atrib: string; sub?: string; nativo: number }> = {
  calles: { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", atrib: "Mapa © Esri · OpenStreetMap", nativo: 19 },
  oscuro: { url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", atrib: "Mapa © Esri", nativo: 16 },
  satelite: { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", atrib: "Imágenes © Esri", nativo: 19 },
};

export type ZonaMapa = { id: string; nombre: string; color: string; poligono: Punto[]; adentro: number; /** escogida otra zona: esta se apaga */ apagada?: boolean;
  /** la zona de la placa escogida: borde grueso con brillo para verla bien sobre el satélite */ destacada?: boolean };
export type VehiculoMapa = { id: string; etiqueta: string; /** segunda línea de la placa escogida: «En ARENOSA · 6 min» */ detalle?: string; lat: number; lng: number; rumbo: number | null; estado: "dentro" | "transito" | "quieto"; color: string; /** sin señal hace rato: se pinta claro */ apagado?: boolean };
export type FlujoMapa = { origen: Punto; destino: Punto; viajes: number; texto: string };
/** La línea de un recorrido (parte 3): en curso en rojo; la escogida, más gruesa y encima. */
export type RutaMapa = { id: string; puntos: Punto[]; enCurso: boolean; sel: boolean; texto: string; /** el color del vehículo */ color?: string };
/** Una parada: OCIO (dentro de una zona) o EN VÍA (fuera). El círculo crece con los minutos. */
export type ParadaMapa = { id: string; lat: number; lng: number; segundos: number; color: string; enVia: boolean; texto: string };

const escapar = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

export function MapaGps({ zonas, vehiculos, flujos, capa, dibujo, alDibujar, alCancelarDibujo, seleccion, alSeleccionar, ajustar, centroInicial, edicion, alEditar, rutas = [], alRuta, encuadrar, repetir, paradas = [] }: {
  zonas: ZonaMapa[]; vehiculos: VehiculoMapa[]; flujos: FlujoMapa[]; capa: CapaBase;
  rutas?: RutaMapa[]; alRuta?: (id: string) => void; paradas?: ParadaMapa[];
  /** Encuadrar el mapa sobre estos puntos cada vez que cambia la llave (al escoger un recorrido). */
  encuadrar?: { puntos: Punto[]; llave: string } | null;
  /** Repetir un recorrido: un camión recorre la línea en ~12 s. Cambia la llave para volver a empezar. */
  repetir?: { puntos: Punto[]; llave: string; etiqueta: string } | null;
  dibujo: null | "rect" | "poli" | "punto"; alDibujar: (p: Punto[]) => void; alCancelarDibujo: () => void;
  /** Una zona que se está ajustando: sus puntos se arrastran; los «+» del medio agregan un punto; doble clic en un punto lo quita. */
  edicion?: { poligono: Punto[]; color: string; llave: string } | null; alEditar?: (p: Punto[]) => void;
  seleccion: string | null; alSeleccionar: (id: string | null) => void;
  /** Cada vez que cambia, el mapa se encuadra sobre las zonas. */
  ajustar: number; centroInicial: Punto;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const mapa = useRef<any>(null);
  const L = useRef<any>(null);
  const base = useRef<any>(null);
  const grupoZonas = useRef<any>(null), grupoFlujos = useRef<any>(null), grupoDibujo = useRef<any>(null), grupoEdicion = useRef<any>(null), grupoRutas = useRef<any>(null), grupoParadas = useRef<any>(null);
  const marcas = useRef(new Map<string, any>());
  const dibujando = useRef(false);
  const cb = useRef({ alDibujar, alCancelarDibujo, alSeleccionar, alEditar, alRuta });
  cb.current = { alDibujar, alCancelarDibujo, alSeleccionar, alEditar, alRuta };
  const [listo, setListo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /* Crear el mapa una vez. */
  useEffect(() => {
    let vivo = true;
    let obs: ResizeObserver | null = null;
    cargarLeaflet().then((leaf) => {
      if (!vivo || !caja.current || mapa.current) return;
      L.current = leaf;
      /* Zoom fino con la rueda (medio nivel por paso, hasta ver la calle de cerca); el doble clic NO acerca: abre o cierra
         la pantalla completa. */
      const m = leaf.map(caja.current, { zoomControl: false, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 140, wheelDebounceTime: 20, doubleClickZoom: false, maxZoom: 22 }).setView(centroInicial, 16);
      leaf.control.zoom({ position: "bottomright" }).addTo(m);
      m.attributionControl.setPrefix(false);
      grupoZonas.current = leaf.layerGroup().addTo(m);
      grupoFlujos.current = leaf.layerGroup().addTo(m);
      grupoRutas.current = leaf.layerGroup().addTo(m);
      grupoParadas.current = leaf.layerGroup().addTo(m);
      grupoDibujo.current = leaf.layerGroup().addTo(m);
      grupoEdicion.current = leaf.layerGroup().addTo(m);
      m.on("click", () => { if (!dibujando.current) cb.current.alSeleccionar(null) });
      m.on("dblclick", () => { if (!dibujando.current) alternarRef.current() });
      mapa.current = m;
      setTimeout(() => m.invalidateSize(), 60);
      if (typeof ResizeObserver !== "undefined" && caja.current) { obs = new ResizeObserver(() => m.invalidateSize()); obs.observe(caja.current) }
      setListo(true);
    }).catch((e: Error) => { if (vivo) setError(e.message) });
    return () => { vivo = false; obs?.disconnect(); mapa.current?.remove(); mapa.current = null; marcas.current.clear(); setListo(false) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* El fondo del mapa. */
  useEffect(() => {
    if (!listo) return;
    const c = CAPAS[capa];
    base.current?.remove();
    base.current = L.current.tileLayer(c.url, { attribution: c.atrib, subdomains: c.sub ?? "abc", maxZoom: 22, maxNativeZoom: c.nativo }).addTo(mapa.current);
    base.current.bringToBack();
    caja.current?.setAttribute("data-capa", capa);
  }, [listo, capa]);

  /* Las zonas, con su nombre y cuántos hay adentro. */
  useEffect(() => {
    if (!listo) return;
    const g = grupoZonas.current; g.clearLayers();
    for (const z of zonas) {
      if (z.poligono.length < 3) continue;
      /* EL BORDE QUE RESALTA: tres trazos encimados (oscuro ancho, blanco y el color de la zona), como las rutas de
         los mapas grandes: se ve sobre satélite, calles u oscuro. Los nombres van en la barra «Zonas» de arriba, no
         sobre el mapa (no tapan el satélite). Escogida una zona, las demás se apagan. */
      const ap = !!z.apagada, de = !!z.destacada;
      if (!ap) {
        L.current.polygon(z.poligono, { color: "#0b0d10", weight: de ? 14 : 9, opacity: de ? 0.7 : 0.55, fill: false, interactive: false, lineJoin: "miter" }).addTo(g);
        L.current.polygon(z.poligono, { color: "#ffffff", weight: de ? 9 : 6, opacity: 1, fill: false, interactive: false, lineJoin: "miter" }).addTo(g);
      }
      L.current.polygon(z.poligono, { color: z.color, weight: ap ? 2 : de ? 5 : 3.5, opacity: ap ? 0.45 : 1, lineJoin: "miter", fillColor: z.color, fillOpacity: ap ? 0.05 : de ? 0.22 : z.adentro > 0 ? 0.3 : 0.16, className: "tg-zona" + (de ? " destacada" : z.adentro > 0 && !ap ? " activa" : "") })
        .bindTooltip(`${escapar(z.nombre)}${z.adentro ? ` · ${z.adentro} adentro` : ""}`, { sticky: true, className: "tg-tip" }).addTo(g);
    }
  }, [listo, zonas]);

  /* Encuadrar sobre las zonas (al abrir y cuando se pide). */
  useEffect(() => {
    if (!listo || zonas.length === 0) return;
    const pts = zonas.flatMap((z) => z.poligono);
    if (pts.length) mapa.current.fitBounds(L.current.latLngBounds(pts), { padding: [60, 60], maxZoom: 17 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, ajustar, zonas.length > 0]);

  /* Las líneas de flujo entre zonas: más gruesas mientras más viajes. */
  useEffect(() => {
    if (!listo) return;
    const g = grupoFlujos.current; g.clearLayers();
    for (const f of flujos) {
      const l = L.current.polyline([f.origen, f.destino], { color: "#ffc20e", weight: 2 + Math.min(4, Math.ceil(f.viajes / 4)), opacity: 0.85, className: "tg-flujo", lineCap: "butt" }).addTo(g);
      l.bindTooltip(escapar(f.texto), { sticky: true, className: "tg-tip" });
    }
  }, [listo, flujos]);

  /* LOS RECORRIDOS (parte 3): la línea de cada viaje con seguimiento. Debajo un trazo blanco para que se lea sobre
     cualquier fondo; la escogida va más gruesa. Tocar una línea la escoge. */
  useEffect(() => {
    if (!listo) return;
    const g = grupoRutas.current; g.clearLayers();
    const orden = [...rutas].sort((a, b) => Number(a.sel) - Number(b.sel));
    for (const r of orden) {
      if (r.puntos.length < 2) continue;
      const w = r.sel ? 6 : r.enCurso ? 4 : 3;
      L.current.polyline(r.puntos, { color: "#ffffff", weight: w + 4, opacity: r.sel || r.enCurso ? 0.9 : 0.5, interactive: false, lineJoin: "round", lineCap: "round" }).addTo(g);
      const l = L.current.polyline(r.puntos, { color: r.color ?? (r.enCurso ? "#d64550" : r.sel ? "#15171a" : "#5a6470"), weight: w, opacity: r.sel || r.enCurso ? 1 : 0.55, lineJoin: "round", lineCap: "round", className: "tg-ruta" }).addTo(g);
      l.bindTooltip(escapar(r.texto), { sticky: true, className: "tg-tip" });
      l.on("click", (e: any) => { L.current.DomEvent.stopPropagation(e); cb.current.alRuta?.(r.id) });
      if (r.sel) {
        const a = r.puntos[0];
        L.current.circleMarker(a, { radius: 6, color: "#15171a", weight: 2, fillColor: "#ffffff", fillOpacity: 1, interactive: false }).addTo(g);
      }
    }
  }, [listo, rutas]);

  /* LAS PARADAS: un círculo por parada, más grande mientras más minutos (raíz, para que una de 3 h no tape todo).
     Ocio (en zona) relleno del color del vehículo; en vía, con borde rojo. */
  useEffect(() => {
    if (!listo) return;
    const g = grupoParadas.current; g.clearLayers();
    for (const p of paradas) {
      const r = Math.min(26, 6 + Math.sqrt(p.segundos / 60) * 2);
      const c = L.current.circleMarker([p.lat, p.lng], { radius: r, color: p.enVia ? "#d64550" : "#14161a", weight: p.enVia ? 3 : 2, fillColor: p.color, fillOpacity: 0.55, className: "tg-parada" }).addTo(g);
      c.bindTooltip(escapar(p.texto), { sticky: true, className: "tg-tip" });
    }
  }, [listo, paradas]);

  /* Encuadrar sobre el recorrido escogido. */
  useEffect(() => {
    if (!listo || !encuadrar || encuadrar.puntos.length < 2) return;
    mapa.current.fitBounds(L.current.latLngBounds(encuadrar.puntos), { padding: [60, 60], maxZoom: 19 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, encuadrar?.llave]);

  /* REPETIR EL RECORRIDO: un marcador recorre la línea en ~12 s (por distancia, así va más lento donde hay más puntos juntos). */
  useEffect(() => {
    if (!listo || !repetir || repetir.puntos.length < 2) return;
    const pts = repetir.puntos;
    const acum = [0];
    for (let i = 1; i < pts.length; i++) acum.push(acum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = acum[acum.length - 1] || 1, dur = 12_000;
    const m = L.current.marker(pts[0], { interactive: false, zIndexOffset: 900, icon: L.current.divIcon({ className: "tg-veh tg-repite", html: `<span class="tg-punto"><i class="tg-flecha"></i></span><span class="tg-placa">${escapar(repetir.etiqueta)}</span>`, iconSize: [0, 0] }) }).addTo(mapa.current);
    let raf = 0; const t0 = performance.now();
    const paso = (t: number) => {
      const f = Math.min(1, (t - t0) / dur), d = f * total;
      let i = 1; while (i < acum.length - 1 && acum[i] < d) i++;
      const a = pts[i - 1], b = pts[i], k = (d - acum[i - 1]) / ((acum[i] - acum[i - 1]) || 1);
      m.setLatLng([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
      const el: HTMLElement | undefined = m.getElement();
      const fl = el?.querySelector<HTMLElement>(".tg-flecha");
      if (fl) fl.style.transform = `rotate(${(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI}deg)`;
      if (f < 1) raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => { cancelAnimationFrame(raf); m.remove() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, repetir?.llave]);

  /* Los vehículos: se crean una vez y después solo se mueven (el CSS los desliza). */
  useEffect(() => {
    if (!listo) return;
    const hay = new Set<string>();
    for (const v of vehiculos) {
      hay.add(v.id);
      let m = marcas.current.get(v.id);
      const html = `<span class="tg-pulso"></span><span class="tg-punto tg-camion"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 6h13v10H1zM14 9h5l4 4v3h-9z" fill="#fff"/><circle cx="5.5" cy="17.5" r="2.3" fill="#fff" stroke="#14161a" stroke-width="1.4"/><circle cx="18" cy="17.5" r="2.3" fill="#fff" stroke="#14161a" stroke-width="1.4"/><path d="M16 10.5h2.6l2 2.3H16z" fill="#14161a"/></svg></span><span class="tg-placa"><b>${escapar(v.etiqueta)}</b><small>${escapar(v.detalle ?? "")}</small></span>`;
      if (!m) {
        m = L.current.marker([v.lat, v.lng], { icon: L.current.divIcon({ className: "tg-veh", html, iconSize: [0, 0] }), zIndexOffset: 500, riseOnHover: true }).addTo(mapa.current);
        m.on("click", (e: any) => { L.current.DomEvent.stopPropagation(e); cb.current.alSeleccionar(v.id) });
        marcas.current.set(v.id, m);
      } else {
        m.setLatLng([v.lat, v.lng]);
      }
      const el: HTMLElement | undefined = m.getElement();
      if (el) {
        el.dataset.estado = v.estado; el.dataset.sel = seleccion === v.id ? "1" : ""; el.dataset.otro = seleccion && seleccion !== v.id ? "1" : ""; el.dataset.apagado = v.apagado ? "1" : "";
        el.style.setProperty("--c", v.color);
        const pb = el.querySelector(".tg-placa b"), ps = el.querySelector(".tg-placa small");
        if (pb && pb.textContent !== v.etiqueta) pb.textContent = v.etiqueta;
        if (ps && ps.textContent !== (v.detalle ?? "")) ps.textContent = v.detalle ?? "";
        const fl = el.querySelector<HTMLElement>(".tg-flecha"); if (fl) fl.style.transform = `rotate(${v.rumbo ?? 0}deg)`;
      }
    }
    for (const [id, m] of marcas.current) if (!hay.has(id)) { m.remove(); marcas.current.delete(id) }
  }, [listo, vehiculos, seleccion]);

  /* LA PLACA ESCOGIDA: el mapa vuela hasta ella y encuadra su geocerca (borde resaltado, las demás apagadas); los demás
     vehículos se apagan para ver solo esa. Si se mueve fuera de la vista, el mapa la sigue sin cambiar el zoom. */
  useEffect(() => {
    if (!listo || !seleccion) return;
    const v = vehiculos.find((x) => x.id === seleccion);
    if (!v) return;
    /* Si está (o estuvo por última vez) en una zona, se encuadra la geocerca completa con el camión adentro:
       se ve el borde entero, no solo el patio a nivel 19. Fuera de zonas, se acerca al camión. */
    const z = zonas.find((x) => x.destacada && x.poligono.length >= 3);
    if (z) mapa.current.flyToBounds(L.current.latLngBounds([...z.poligono, [v.lat, v.lng]]), { padding: [70, 70], maxZoom: 19, duration: 1 });
    else mapa.current.flyTo([v.lat, v.lng], Math.max(mapa.current.getZoom(), 18), { duration: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, seleccion]);
  const posSel = seleccion ? vehiculos.find((x) => x.id === seleccion) : undefined;
  const ultimaSel = useRef<string | null>(null);
  useEffect(() => {
    if (!listo || !posSel) return;
    if (ultimaSel.current !== seleccion) { ultimaSel.current = seleccion; return }   /* recién escogida: manda el vuelo de arriba */
    const m = mapa.current;
    if (!m.getBounds().pad(-0.15).contains([posSel.lat, posSel.lng])) m.panTo([posSel.lat, posSel.lng], { animate: true, duration: 0.8 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, posSel?.lat, posSel?.lng]);

  /* DIBUJAR UNA ZONA: rectángulo (dos clics) o polígono (clics y doble clic o Enter). Esc cancela. */
  useEffect(() => {
    if (!listo || !dibujo) return;
    const m = mapa.current, leaf = L.current, g = grupoDibujo.current;
    g.clearLayers();
    dibujando.current = true;
    m.getContainer().style.cursor = "crosshair";
    m.doubleClickZoom.disable();
    const estilo = { color: "#ffc20e", weight: 3, dashArray: "6 6", fillColor: "#ffc20e", fillOpacity: 0.18 };
    let pts: [number, number][] = [];
    let vista: any = null, linea: any = null;
    const fin = (lista: [number, number][]) => { g.clearLayers(); cb.current.alDibujar(lista) };

    const clic = (e: any) => {
      const p: [number, number] = [e.latlng.lat, e.latlng.lng];
      if (dibujo === "punto") { fin([p]); return }
      if (dibujo === "rect") {
        if (pts.length === 0) { pts = [p]; return }
        const [a] = pts;
        fin([[a[0], a[1]], [a[0], p[1]], [p[0], p[1]], [p[0], a[1]]]);
        pts = [];
      } else {
        pts.push(p);
        linea?.remove();
        linea = leaf.polyline(pts, estilo).addTo(g);
        leaf.circleMarker(p, { radius: 5, color: "#111", weight: 2, fillColor: "#ffc20e", fillOpacity: 1 }).addTo(g);
      }
    };
    const mover = (e: any) => {
      if (dibujo === "rect" && pts.length === 1) {
        const a = pts[0], p: [number, number] = [e.latlng.lat, e.latlng.lng];
        vista?.remove();
        vista = leaf.rectangle([a, p], estilo).addTo(g);
      } else if (dibujo === "poli" && pts.length > 0) {
        vista?.remove();
        vista = leaf.polyline([...pts, [e.latlng.lat, e.latlng.lng]], { ...estilo, fill: false }).addTo(g);
      }
    };
    const doble = () => { if (dibujo === "poli" && pts.length >= 3) { const l = pts.slice(0, -1).length >= 3 ? pts.slice(0, -1) : pts; fin(l); pts = [] } };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") { g.clearLayers(); cb.current.alCancelarDibujo() }
      if (e.key === "Enter" && dibujo === "poli" && pts.length >= 3) { fin(pts); pts = [] }
    };
    m.on("click", clic); m.on("mousemove", mover); m.on("dblclick", doble);
    document.addEventListener("keydown", tecla);
    return () => {
      m.off("click", clic); m.off("mousemove", mover); m.off("dblclick", doble);
      document.removeEventListener("keydown", tecla);
      m.getContainer().style.cursor = "";
      dibujando.current = false;
      g.clearLayers();
    };
  }, [listo, dibujo]);

  /* AJUSTAR UNA ZONA: el borde punteado amarillo, un cuadrito por esquina que se arrastra y un «+» en la mitad de cada
     lado para agregar una esquina. Doble clic en una esquina la quita (mínimo 3). Al entrar se encuadra sobre la zona. */
  const llaveEd = edicion?.llave ?? null;
  useEffect(() => {
    if (!listo || !llaveEd || !edicion) return;
    const pts = edicion.poligono;
    if (pts.length) mapa.current.fitBounds(L.current.latLngBounds(pts), { padding: [70, 70], maxZoom: 18 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, llaveEd]);
  /* Se rehace SOLO si cambian los puntos, el color o la zona: antes dependía del objeto `edicion`, que es nuevo en cada
     render (el reloj de la pantalla renderiza cada segundo) y borraba el cuadrito a mitad del arrastre. */
  const edPol = edicion?.poligono ?? null, edColor = edicion?.color ?? null;
  useEffect(() => {
    if (!listo) return;
    const g = grupoEdicion.current, leaf = L.current;
    g.clearLayers();
    if (!edicion || edicion.poligono.length < 3) return;
    let pts = edicion.poligono.map((p) => [p[0], p[1]] as Punto);
    const poli = leaf.polygon(pts, { color: "#111", weight: 2.5, dashArray: "6 5", fillColor: edicion.color, fillOpacity: 0.25, interactive: false }).addTo(g);
    const esquina = leaf.divIcon({ className: "tg-vert", html: "<i></i>", iconSize: [18, 18], iconAnchor: [9, 9] });
    const medio = leaf.divIcon({ className: "tg-vert-mas", html: "<i>+</i>", iconSize: [18, 18], iconAnchor: [9, 9] });
    pts.forEach((p, k) => {
      const mk = leaf.marker(p, { draggable: true, icon: esquina, zIndexOffset: 900, keyboard: false }).addTo(g);
      mk.on("drag", (e: any) => { const ll = e.target.getLatLng(); pts = pts.map((q, j) => (j === k ? [ll.lat, ll.lng] as Punto : q)); poli.setLatLngs(pts) });
      mk.on("dragend", () => cb.current.alEditar?.(pts));
      mk.on("dblclick", (e: any) => { leaf.DomEvent.stopPropagation(e); if (pts.length > 3) cb.current.alEditar?.(pts.filter((_, j) => j !== k)) });
    });
    pts.forEach((p, k) => {
      const q = pts[(k + 1) % pts.length];
      const mid: Punto = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const mk = leaf.marker(mid, { icon: medio, zIndexOffset: 800, keyboard: false, title: "Agregar una esquina aquí" }).addTo(g);
      mk.on("click", (e: any) => { leaf.DomEvent.stopPropagation(e); const n = [...pts]; n.splice(k + 1, 0, mid); cb.current.alEditar?.(n) });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, edPol, edColor, llaveEd]);

  /* PANTALLA COMPLETA: doble clic en el mapa o el botón. Con la API del navegador si existe (Esc la cierra); si no
     (iPhone), la columna del mapa se fija encima de todo. */
  const [completa, setCompleta] = useState(false);
  const alternar = () => {
    const col = (caja.current?.closest(".tg-mapa-col") as HTMLElement | null) ?? caja.current?.parentElement ?? null;
    if (!col) return;
    if (document.fullscreenElement) { void document.exitFullscreen(); return }
    if (col.classList.contains("pantalla")) { col.classList.remove("pantalla"); setCompleta(false); return }
    if (col.requestFullscreen) col.requestFullscreen().catch(() => { col.classList.add("pantalla"); setCompleta(true) });
    else { col.classList.add("pantalla"); setCompleta(true) }
  };
  const alternarRef = useRef(alternar);
  alternarRef.current = alternar;
  useEffect(() => {
    const f = () => { setCompleta(!!document.fullscreenElement); setTimeout(() => mapa.current?.invalidateSize(), 80) };
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  useEffect(() => { setTimeout(() => mapa.current?.invalidateSize(), 80) }, [completa]);

  return (
    <div className="tg-mapa-caja">
      <button type="button" className="tg-pantalla" onClick={alternar} aria-label={completa ? "Salir de pantalla completa" : "Ver el mapa en pantalla completa"} title={completa ? "Salir (Esc o doble clic)" : "Pantalla completa (o doble clic en el mapa)"}>
        <svg viewBox="0 0 24 24" aria-hidden="true">{completa
          ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
          : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}</svg>
      </button>
      <div ref={caja} className="tg-mapa" role="application" aria-label="Mapa de zonas y vehículos" />
      {!listo && !error && <p className="tg-mapa-msg">Cargando el mapa…</p>}
      {error && <p className="tg-mapa-msg mal" role="alert">{error}</p>}
    </div>
  );
}
