"use client";

import { useEffect, useRef, useState } from "react";

/* ===================================================================
   DÓNDE ESTÁ — la dirección y un punto de referencia de cada placa

   Con las coordenadas solas nadie sabe dónde va el carro. Aquí se traducen a:
     · la dirección colombiana (Calle 30 # 47-30 · Abajo, Barranquilla)
     · el sitio donde está (si hay uno a 40 m o menos) o el punto de referencia más reconocible cerca
       (a 160 m del Monumento a las Mariposas Amarillas).
   Se usa el buscador mundial de Esri (el mismo de las imágenes del mapa): da la dirección con el formato de aquí y los
   sitios con su tipo, y se puede pedir desde el navegador sin llave. Si Esri no responde, la dirección sale de
   OpenStreetMap (Nominatim) y la referencia queda vacía. Nada se guarda en la base: es solo para mostrar.
   =================================================================== */

export type Lugar = {
  /** «Calle 30 # 47-30» */
  direccion: string | null;
  /** «Abajo, Barranquilla» */
  barrio: string | null;
  /** El sitio donde está (40 m o menos) o el más reconocible cerca. */
  referencia: { nombre: string; metros: number; adentro: boolean } | null;
};

const ESRI = "https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer";
/** Hasta dónde se busca un punto de referencia (metros). */
const RADIO_REF_M = 450;
/** A esta distancia o menos se dice «está en …» y no «cerca de …». */
const ADENTRO_M = 40;

/* Qué tan reconocible es un sitio para ubicar un carro: un monumento, un centro comercial o una bomba los conoce
   cualquiera; un consultorio o una tienda de barrio casi nadie. El puntaje es metros ÷ peso: gana el más bajo. */
const PESO_ALTO = /\b(tourist attraction|landmark|monument|shopping center|mall|gas station|petrol station|hospital|stadium|arena|park|bridge|airport|bus station|train station|port|marina|ferry|university|college|church|cathedral|plaza|square|supermarket|hypermarket|department store|convention center|cemetery|zoo|museum|government office|city hall|police station|fire station|military base|terminal|toll|truck stop)\b/i;
const PESO_MEDIO = /\b(bank|atm|school|pharmacy|drugstore|restaurant|fast food|hotel|motel|hardware store|home improvement store|grocery|automotive dealer|auto parts|car wash|parking|clinic|medical clinic|cinema|movie theater|theater|gym|sports center|bakery|coffee shop|bar or pub|library|post office|market)\b/i;
const peso = (tipo: string) => (PESO_ALTO.test(tipo) ? 6 : PESO_MEDIO.test(tipo) ? 2.5 : 1);

/** «Calle 30 47 30» (como lo entrega Esri para Colombia) → «Calle 30 # 47-30». */
function direccionColombiana(a: string | undefined | null): string | null {
  const t = (a ?? "").trim().replace(/\s+/g, " ");
  if (!t) return null;
  const m = t.match(/^(.*\S)\s+(\d+[A-Za-z]?(?:\s?Bis)?)\s+(\d+[A-Za-z]?)$/);
  if (m && /^(calle|carrera|diagonal|transversal|avenida|autopista|v[ií]a|circular|kil[oó]metro|troncal)\b/i.test(m[1]) && /\d/.test(m[1])) return `${m[1]} # ${m[2]}-${m[3]}`;
  return t;
}

async function json<T>(url: string, ms = 8000): Promise<T | null> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { Accept: "application/json" } });
    if (!r.ok) return null;
    const j = (await r.json()) as T & { error?: unknown };
    return j && !(j as { error?: unknown }).error ? j : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

type EsriDir = { address?: { Address?: string; ShortLabel?: string; Addr_type?: string; Neighborhood?: string; City?: string; District?: string } };
type EsriCand = { candidates?: { address?: string; attributes?: { PlaceName?: string; Type?: string; Distance?: number } }[] };
type Nomi = { address?: { road?: string; house_number?: string; neighbourhood?: string; suburb?: string; quarter?: string; city?: string; town?: string; village?: string; county?: string } };

/** Pide la dirección y el punto de referencia de un sitio. Nunca lanza: lo que no se consiga queda en null. */
export async function buscarLugar(lat: number, lng: number): Promise<Lugar> {
  const g = 0.0042; // ≈ 460 m alrededor
  const [dir, cand] = await Promise.all([
    json<EsriDir>(`${ESRI}/reverseGeocode?f=json&langCode=es&featureTypes=StreetAddress&location=${lng},${lat}`),
    json<EsriCand>(`${ESRI}/findAddressCandidates?f=json&langCode=es&category=POI&maxLocations=50&outFields=PlaceName,Type,Distance` +
      `&location=${lng},${lat}&searchExtent=${lng - g},${lat - g},${lng + g},${lat + g}`),
  ]);

  let direccion: string | null = null, barrio: string | null = null;
  const a = dir?.address;
  if (a) {
    direccion = direccionColombiana(a.Addr_type === "StreetAddress" ? a.Address : a.ShortLabel ?? a.Address);
    const ciudad = a.City || a.District || "";
    barrio = [a.Neighborhood, ciudad].filter((x, i, l) => x && l.indexOf(x) === i).join(", ") || null;
  } else {
    const n = await json<Nomi>(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=es&lat=${lat}&lon=${lng}`);
    const d = n?.address;
    if (d) {
      direccion = d.road && !/^\d+$/.test(d.road) ? `${d.road}${d.house_number ? ` # ${d.house_number}` : ""}` : null;
      const ciudad = d.city || d.town || d.village || d.county || "";
      barrio = [d.neighbourhood || d.suburb || d.quarter, ciudad].filter(Boolean).join(", ") || null;
    }
  }

  let referencia: Lugar["referencia"] = null;
  const lista = (cand?.candidates ?? [])
    .map((c) => ({ nombre: (c.attributes?.PlaceName || c.address || "").trim(), tipo: c.attributes?.Type ?? "", metros: Number(c.attributes?.Distance) }))
    .filter((c) => c.nombre && Number.isFinite(c.metros) && c.metros <= RADIO_REF_M);
  if (lista.length) {
    /* Si está encima de un sitio con peso (bomba, patio, centro comercial), ese es «el lugar»; si no, el más reconocible. */
    const encima = lista.filter((c) => c.metros <= ADENTRO_M && peso(c.tipo) > 1).sort((x, y) => x.metros - y.metros)[0];
    const mejor = encima ?? [...lista].sort((x, y) => x.metros / peso(x.tipo) - y.metros / peso(y.tipo))[0];
    referencia = { nombre: mejor.nombre, metros: Math.round(mejor.metros), adentro: !!encima };
  }
  return { direccion, barrio, referencia };
}

/* Caché por sitio (≈ 11 m): un carro parado no vuelve a preguntar, y dos placas en el mismo patio comparten. */
const cache = new Map<string, Lugar>();
const llave = (lat: number, lng: number) => `${lat.toFixed(4)},${lng.toFixed(4)}`;

/** Distancia en metros entre dos puntos (suficiente para «se movió o no»). */
function metros(a: [number, number], b: [number, number]) {
  const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos(((a[0] + b[0]) / 2) * r), y = (b[0] - a[0]) * r;
  return Math.sqrt(x * x + y * y) * 6371000;
}

/** Vuelve a preguntar solo si el carro se movió más de esto o pasó este tiempo. */
const MOVIO_M = 60, CADA_MS = 20_000;

/**
 * El lugar de cada placa, por id. Se pregunta de a una placa a la vez (en fila) y solo cuando se movió, para no
 * saturar el buscador: con el carro andando se actualiza cada ~20 s; parado, una sola vez.
 */
export function useLugares(puntos: { id: string; lat: number; lng: number }[], activo = true) {
  const [lugares, setLugares] = useState<Map<string, Lugar>>(new Map());
  const ultimo = useRef(new Map<string, { p: [number, number]; en: number }>());
  const ocupado = useRef(false);
  const montado = useRef(true);
  useEffect(() => { montado.current = true; return () => { montado.current = false } }, []);
  const firma = puntos.map((p) => `${p.id}:${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join("|");

  useEffect(() => {
    if (!activo || ocupado.current) return;
    const ahora = Date.now();
    const pendientes = puntos.filter((p) => {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || (p.lat === 0 && p.lng === 0)) return false;
      const u = ultimo.current.get(p.id);
      return !u || (metros(u.p, [p.lat, p.lng]) > MOVIO_M && ahora - u.en > CADA_MS) || (!lugares.has(p.id) && ahora - u.en > CADA_MS);
    });
    if (!pendientes.length) return;
    ocupado.current = true;
    (async () => {
      for (const p of pendientes) {
        const k = llave(p.lat, p.lng);
        let l = cache.get(k);
        if (!l) {
          l = await buscarLugar(p.lat, p.lng);
          if (l.direccion || l.referencia) { cache.set(k, l); if (cache.size > 400) cache.delete(cache.keys().next().value as string) }
        }
        ultimo.current.set(p.id, { p: [p.lat, p.lng], en: Date.now() });
        if (!montado.current) break;
        const listo = l;
        setLugares((m) => new Map(m).set(p.id, listo));
      }
    })().finally(() => { ocupado.current = false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firma, activo]);

  return lugares;
}

/** Línea corta del punto de referencia: «En Terpel La 30» o «A 160 m de Monumento a las Mariposas Amarillas». */
export function textoReferencia(l: Lugar | undefined | null): string | null {
  const r = l?.referencia;
  if (!r) return null;
  return r.adentro ? `En ${r.nombre}` : `A ${r.metros} m de ${r.nombre}`;
}
/** Línea de la dirección: «Calle 30 # 47-30 · Abajo, Barranquilla». */
export function textoDireccion(l: Lugar | undefined | null): string | null {
  if (!l) return null;
  return [l.direccion, l.barrio].filter(Boolean).join(" · ") || null;
}
