"use client";

import { useEffect, useRef, useState } from "react";
import { sonarAlAbrir } from "@/lib/bienvenida";
import { anioQueEntra, esAnoNuevo, esNavidad } from "@/lib/temporada";
import { ANO_NUEVO_TERMINA, ANO_NUEVO_VUELA, segundosDesdeInicio } from "@/lib/ano-nuevo";
import { GloboNavidad } from "./GloboNavidad";
import { AnoNuevo } from "./AnoNuevo";
import "./entrada.css";

/**
 * LA ENTRADA DE LA APP — la B de Bavaria con movimiento, una vez por sesión.
 *
 * Coreografía (≈4,5 s): barrido diagonal rojo, dorado y blanco · la B entra girando en 3D y rebota · dos ondas
 * (dorada y roja) cuando aterriza · dos arcos que se trazan en sentidos contrarios · chispas doradas · un brillo
 * que recorre la B · «C D 38» pequeño · y al final la pantalla de debajo se abre en un círculo desde el centro
 * mientras la B vuela a su sitio (el logo de la entrada o el de la barra de arriba, el que esté a la vista).
 *
 * VA EN EL HTML DEL SERVIDOR para que se pinte antes que la página (sin parpadeo). Si en esta sesión ya salió,
 * el script del <head> marca <html data-sin-entrada> y el CSS la esconde antes del primer cuadro.
 * EL SONIDO suena solo al abrir donde el navegador lo permite (Android instalado, Chrome/Edge en computador); en
 * iPhone, con el primer toque en cualquier parte. Una vez por sesión (ver sonarAlAbrir en lib/bienvenida.ts).
 * Tocar la pantalla no salta la entrada. Con «reducir movimiento» solo hace un fundido.
 *
 * EN NAVIDAD (lib/temporada.ts) la entrada es otra: la B con gorro dentro de un globo de nieve que cae, se sacude
 * y la nieve sube y baja (GloboNavidad.tsx), con «We Wish You a Merry Christmas» de fondo (solo
 * música, sin voz). Dura un poco más y al final la B
 * (sin gorro) sale del globo y vuela a su sitio igual que siempre.
 *
 * EN AÑO NUEVO (desde las 12 de la noche: 1 – 6 ene) la entrada es de noche: fuegos artificiales, la B que aparece con el estallido
 * grande, el año en números dorados y «Feliz año nuevo» (AnoNuevo.tsx), con el sonido de los fuegos al compás
 * (el guion es uno solo: lib/ano-nuevo.ts). Al final la B sale y vuela a su sitio igual que en Navidad.
 */
export const CLAVE_ENTRADA = "cd38-entrada";
const VUELA_EN = 3700, TERMINA_EN = 4600;
const VUELA_NAVIDAD = 4200, TERMINA_NAVIDAD = 5100;

export function Entrada() {
  const [viva, setViva] = useState(true);
  const capa = useRef<HTMLDivElement>(null);
  const logo = useRef<HTMLDivElement>(null);
  const bGlobo = useRef<HTMLDivElement>(null);
  const vuela = useRef<HTMLDivElement>(null);
  /* Misma fecha (de Colombia) en el servidor y en el celular: el HTML del servidor ya sale con el globo. */
  const [navidad] = useState(() => esNavidad());
  const [anoNuevo] = useState(() => esAnoNuevo());
  const [anio] = useState(() => anioQueEntra());
  const copia = navidad || anoNuevo; // en temporada vuela una copia de la B que está dentro de la escena

  useEffect(() => {
    let ya = false;
    try { ya = sessionStorage.getItem(CLAVE_ENTRADA) === "1" } catch {}
    if (ya || document.documentElement.hasAttribute("data-sin-entrada")) { setViva(false); return }
    try { sessionStorage.setItem(CLAVE_ENTRADA, "1") } catch {}
    sonarAlAbrir();
    const reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    /* El vuelo: la B grande va a ponerse encima del logo de la página (el primero que se vea). */
    const destinoLogo = () => [...document.querySelectorAll<HTMLElement>("[data-logo-entrada]")]
      .map((x) => x.getBoundingClientRect()).find((r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight);
    /* En Navidad la B sale del globo: una copia se pone justo encima de la del globo y esa es la que vuela. */
    const volarNavidad = () => {
      const b = bGlobo.current, v = vuela.current;
      if (b && v) {
        const r = b.getBoundingClientRect(), destino = destinoLogo();
        Object.assign(v.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, display: "block" });
        b.classList.add("oculta");
        if (destino) {
          v.style.setProperty("--tx", `${destino.left + destino.width / 2 - (r.left + r.width / 2)}px`);
          v.style.setProperty("--ty", `${destino.top + destino.height / 2 - (r.top + r.height / 2)}px`);
          v.style.setProperty("--ts", String(destino.width / r.width));
        }
        void v.offsetWidth; // que el navegador pinte la copia en su sitio antes de moverla
        v.classList.add(destino ? "va" : "se-va");
      }
      capa.current?.classList.add("abre");
    };
    const volar = () => {
      if (copia) { volarNavidad(); return }
      const el = logo.current;
      if (!el) return;
      const destino = destinoLogo();
      const r = el.getBoundingClientRect();
      if (destino) {
        el.style.setProperty("--tx", `${destino.left + destino.width / 2 - (r.left + r.width / 2)}px`);
        el.style.setProperty("--ty", `${destino.top + destino.height / 2 - (r.top + r.height / 2)}px`);
        el.style.setProperty("--ts", String(destino.width / r.width));
        el.classList.add("vuela");
      } else el.classList.add("se-va");
      capa.current?.classList.add("abre");
    };
    /* Año Nuevo: lo que ya corrió la escena antes de que cargara la app (AnoNuevo marca el inicio en su efecto,
       que corre antes que este). */
    const va = anoNuevo ? Math.min(3000, segundosDesdeInicio() * 1000) : 0;
    const t1 = window.setTimeout(volar, reducir ? 400 : anoNuevo ? ANO_NUEVO_VUELA - va : navidad ? VUELA_NAVIDAD : VUELA_EN);
    const t2 = window.setTimeout(() => setViva(false), reducir ? 900 : anoNuevo ? ANO_NUEVO_TERMINA - va : navidad ? TERMINA_NAVIDAD : TERMINA_EN);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2) };
  }, [navidad, anoNuevo, copia]);

  if (!viva) return null;
  if (anoNuevo) return (
    <div className="ent" aria-hidden>
      <div className="ent-capa an-capa" ref={capa}>
        <AnoNuevo anio={anio} bRef={bGlobo} />
      </div>
      <div className="gn-vuela" ref={vuela} style={{ display: "none" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/marca/logo-b-hd.png" alt="" />
      </div>
    </div>
  );
  if (navidad) return (
    <div className="ent" aria-hidden>
      <div className="ent-capa" ref={capa}>
        <GloboNavidad bRef={bGlobo} />
      </div>
      <div className="gn-vuela" ref={vuela} style={{ display: "none" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/marca/logo-b-hd.png" alt="" />
      </div>
    </div>
  );
  return (
    <div className="ent" aria-hidden>
      <div className="ent-capa" ref={capa}>
        <div className="ent-glow" />
        <div className="ent-onda" /><div className="ent-onda d" />
        <svg className="ent-arco a" viewBox="-150 -150 300 300"><defs><linearGradient id="ent-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FFE7A0" /><stop offset=".5" stopColor="#E0A92E" /><stop offset="1" stopColor="#C8102E" /></linearGradient></defs><circle r="130" fill="none" stroke="url(#ent-g)" strokeWidth="3" strokeLinecap="round" transform="rotate(-90)" /></svg>
        <svg className="ent-arco b" viewBox="-150 -150 300 300"><circle r="118" fill="none" stroke="#C8102E" strokeWidth="2.5" strokeLinecap="round" transform="rotate(90)" /></svg>
        <div className="ent-chispas">{Array.from({ length: 16 }, (_, k) => <i key={k} style={{ ["--a" as string]: `${k * 22.5}deg`, ["--d" as string]: `${90 + (k % 3) * 22}px`, animationDelay: `${1.1 + (k % 4) * 0.02}s` }} />)}</div>
        <div className="ent-cd">CD38</div>
        <div className="ent-barrido"><i className="r" /><i className="o" /><i className="w" /></div>
      </div>
      <div className="ent-logo" ref={logo}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/marca/logo-b-hd.png" alt="" />
        <div className="ent-brillo" />
      </div>
    </div>
  );
}
