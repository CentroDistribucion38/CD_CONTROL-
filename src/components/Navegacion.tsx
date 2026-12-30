"use client";

import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { moduloPorRuta, ramaDeRuta, entradaDeRama } from "@/modulos/registro";

/* El cuadro del Modo FISCAL se baja solo cuando se abre: no pesa en ninguna otra pantalla. */
const ModoFiscal = dynamic(() => import("@/app/(app)/admin/fiscal/ModoFiscal").then((m) => m.ModoFiscal), { ssr: false });

/**
 * Riel lateral de módulos. Colapsado en 64px, se abre al pasar el mouse o
 * se ancla desde el botón de abajo. Solo aparece dentro de un módulo: en la
 * portada estorba, porque la portada YA es el selector de módulos.
 *
 * Con el riel cerrado cada ícono muestra su nombre en un globo al pasar el
 * mouse: un ícono suelto no le dice nada a quien entra por primera vez.
 */

const P = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;

const IconoQuiebra = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M10 2.5h4v3.2l2.1 2.6A3 3 0 0 1 16.8 10v9.5a2 2 0 0 1-2 2h-5.6a2 2 0 0 1-2-2V10a3 3 0 0 1 .7-1.7L10 5.7z" />
    <path d="M12.4 10.6l-1.9 3h3l-1.8 3.2" />
  </svg>
);
const IconoInventario = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M12 2.8l8.2 4.1v10.2L12 21.2 3.8 17.1V6.9z" />
    <path d="M3.8 6.9L12 11l8.2-4.1M12 11v10.2" />
  </svg>
);
const IconoTablero = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M8 16v-3.5M12 16V9M16 16v-5" />
  </svg>
);
const IconoImportar = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M12 14.5V3.5M8.5 7L12 3.5 15.5 7" />
    <path d="M4 14v4.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V14" />
  </svg>
);
const IconoLista = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M4 6h16M4 12h16M4 18h10" />
  </svg>
);
const IconoCaja = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M3.5 7.5l8.5-4 8.5 4v9l-8.5 4-8.5-4z" />
    <path d="M3.5 7.5L12 11.5l8.5-4" />
  </svg>
);
/* RECIBIR: una caja con una flecha que ENTRA. La de Contar es la misma
   caja sin flecha — lo que las distingue en el riel es el movimiento,
   que es justo lo que las distingue en la bodega. */
const IconoRecibir = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M3.5 11.5l8.5-4 8.5 4v9l-8.5 4-8.5-4z" />
    <path d="M12 2v5.5M9.5 5.5L12 8l2.5-2.5" />
  </svg>
);
const IconoBodega = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M3 10l9-6 9 6v10H3z" />
    <path d="M8 20v-6h8v6" />
  </svg>
);
const IconoMovimientos = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M4 8h13l-3-3M20 16H7l3 3" />
  </svg>
);
const IconoConteos = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <rect x="5" y="3.5" width="14" height="17" rx="2" />
    <path d="M9 9h6M9 13h6M9 17h3" />
  </svg>
);

const IconoDia = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
    <path d="M9 14.5h6" />
  </svg>
);

/* ROTURA DE LÍNEA: una botella partida. Se dibuja de cero y no se copia
   de ningún set: el cuello, el hombro y la grieta en diagonal. */
const IconoBotella = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M10 2.5h4v3.2c0 1 .4 1.6 1 2.3 1 1.2 1.5 2.3 1.5 3.8v7.7a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-7.7c0-1.5.5-2.6 1.5-3.8.6-.7 1-1.3 1-2.3V2.5Z" />
    <path d="M9.4 13.2l2.6 1.6-1.9 1.5 2.5 1.5" />
  </svg>
);

const IconoSider = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M2.5 7.5h11v9h-11z" />
    <path d="M13.5 10.5h4l3 3v3h-7z" />
    <circle cx="6.5" cy="18" r="1.6" />
    <circle cx="17" cy="18" r="1.6" />
  </svg>
);
const IconoUbicacion = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" />
    <circle cx="12" cy="10" r="2.6" />
  </svg>
);
const IconoSalida = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M10 4H5v16h5" />
    <path d="M9 12h11M16 8l4 4-4 4" />
  </svg>
);
const IconoRuta = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M6 20V9a3 3 0 0 1 3-3h6a3 3 0 0 0 3-3" />
    <circle cx="6" cy="20" r="1.8" />
    <circle cx="18" cy="4" r="1.8" />
  </svg>
);
const IconoLlave = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <circle cx="8" cy="8" r="4" />
    <path d="M11 11l8 8M16 16l-2 2M19 19l-2 2" />
  </svg>
);

/* OPERARIOS: una persona. Se pensó en un teclado de PIN, pero un
   cuadrado con puntos al lado de «Operarios» se lee como calculadora;
   la pantalla es de personas y el PIN es cómo se las llama. */
/* AVERÍAS: una caja con el filo roto. No un triángulo de alerta —eso
   es cualquier problema— ni una papelera —esto no se bota, se aparta
   hasta que llegue el documento de baja—. */
/* DESACUERDOS: dos flechas que se cruzan. No un martillo de juez —esto
   no es un juicio— ni un signo de admiración —eso es cualquier
   alerta—: son dos partes que dicen cosas distintas. */
const IconoDesacuerdo = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M4 8h9m0 0-3-3m3 3-3 3" />
    <path d="M20 16h-9m0 0 3-3m-3 3 3 3" />
  </svg>
);

const IconoAveria = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M4 8.5 12 5l8 3.5v7L12 19l-8-3.5z" />
    <path d="M9 10.2l2.2 2.1-1.4 1.5 2.4 2" />
  </svg>
);

const IconoOperario = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <circle cx="12" cy="8" r="3.4" />
    <path d="M5.5 20c.6-3.4 3.3-5.2 6.5-5.2s5.9 1.8 6.5 5.2" />
  </svg>
);

const IconoAcciones = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M12 3.2l8 3.4v5.1c0 4.4-3.3 7.6-8 9.1-4.7-1.5-8-4.7-8-9.1V6.6z" />
    <path d="M8.8 12.2l2.3 2.3 4.1-4.6" />
  </svg>
);
const IconoMias = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <circle cx="12" cy="8" r="3.4" />
    <path d="M5 20.5c.6-3.5 3.5-5.5 7-5.5s6.4 2 7 5.5" />
  </svg>
);
/* 5S y PTL › Acciones: la bandeja donde llega el informe enviado, con su marca de visto. */
/* Tránsitos: el camión que viene en camino. */
const IconoCamion = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M3 6.5h11v10H3z" />
    <path d="M14 10h4l3 3.5v3h-7" />
    <circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" />
  </svg>
);
const IconoBandeja = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M3.5 13.5 6 5h12l2.5 8.5V19h-17z" />
    <path d="M3.5 13.5h5l1.2 2.2h4.6l1.2-2.2h5" />
    <path d="m9.3 9.4 1.8 1.8 3.6-3.6" />
  </svg>
);
const IconoVerificar = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M4 6.5h10M4 12h10M4 17.5h6" />
    <path d="M15.5 18l2 2 4-4.5" />
  </svg>
);
const IconoAnalisis = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M4 17.5l5-5.5 3.5 3L20 6.5" />
    <path d="M20 11V6.5h-4.5" />
  </svg>
);

const IconoRoturas = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M9 2.8h6l-.6 4.3 1.8 2.4a3 3 0 0 1 .6 1.8v8.9a1.8 1.8 0 0 1-1.8 1.8H8a1.8 1.8 0 0 1-1.8-1.8v-8.9a3 3 0 0 1 .6-1.8l1.8-2.4z" />
    <path d="M8.4 14.2l2.4 1.6-1.1 2.1" />
  </svg>
);
const IconoTolva = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M3.4 5h17.2l-5.1 8v5.4a1 1 0 0 1-.6.9l-3.4 1.5a1 1 0 0 1-1.4-.9V13z" />
  </svg>
);
const IconoSello = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <circle cx="12" cy="9" r="5" />
    <path d="M9 13.6L8 21.2l4-2 4 2-1-7.6" />
  </svg>
);

/* La rama en la que uno está: una bifurcación. Dice "aquí el módulo se
   parte en dos" sin necesidad de una palabra. */
const IconoRama = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M6 21V9a3 3 0 0 1 3-3h9M18 6l-3-3M18 6l-3 3" />
    <circle cx="6" cy="21" r="1.6" />
  </svg>
);

/* FACTURACIÓN: un recibo con el borde de abajo dentado y sus renglones. */
const IconoFactura = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21z" />
    <path d="M9 8h6M9 12h6M9 16h3" />
  </svg>
);

/* BORRAR DATOS: la papelera, con su tapa y dos rayas. */
/* EL HALLAZGO: una lupa. Es lo que hace una auditoría —ir a mirar— y
   se distingue del icono de acciones, que es el escudo de lo que hay
   que corregir. Dos secciones con el mismo dibujo en el riel obligan a
   leer el rótulo, que es justo lo que el riel existe para evitar. */
const IconoHallazgo = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
       strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="6" /><path d="M15.5 15.5 21 21" />
  </svg>
);

const IconoPapelera = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    <path d="M10 11v6M14 11v6" />
  </svg>
);

/* LAS CUATRO DE SIDER QUE CAÍAN AL ICONO POR DEFECTO. Revisión AI,
   Informe AI, Seguimiento y Novedades salían con el mismo dibujo
   —las barritas— y en el riel había que leer el rótulo para saber cuál
   era cuál. Cada una lleva ahora el suyo: la tablilla con el visto bueno
   (la revisión que se hace), la hoja con sus barras (el informe que
   sale), la línea que sube (el seguimiento) y el triángulo con la
   admiración (la novedad). */
const IconoRevision = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <rect x="5" y="4.5" width="14" height="16.5" rx="2" />
    <path d="M9 4.5V3.2h6v1.3" />
    <path d="M8.6 13l2.4 2.4 4.4-4.9" />
  </svg>
);
const IconoInforme = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M6 3h8.5L19 7.5V21H6z" />
    <path d="M14 3v5h5" />
    <path d="M9.5 17v-2.6M12.5 17v-4.6M15.5 17v-3.2" />
  </svg>
);
/* BALANCE: la balanza (dos platos), lo que cruza el conteo contra el casco. */
const IconoBalanza = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M12 4v16M8 20h8M5 7h14" />
    <path d="M5 7l-2.5 6h5z M19 7l-2.5 6h5z" />
  </svg>
);
/* CUADRE SAP: dos flechas que se cruzan (el 311 entre AG18 y AG22) sobre la raya del cuadre. */
const IconoCuadreSap = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M4 8h13l-3-3M20 16H7l3 3" />
  </svg>
);
/* PASIVOS (la rama): el candado — el EER que está bloqueado. */
const IconoCandado = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <rect x="5" y="10.5" width="14" height="10" rx="1.5" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2.5" />
  </svg>
);
/* PASIVOS · BASE: la pila de datos (la hoja DATA). */
const IconoBaseDatos = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <ellipse cx="12" cy="6" rx="7" ry="2.6" />
    <path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6" />
    <path d="M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6" />
  </svg>
);
const IconoNovedad = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M12 3.6l9.2 16H2.8z" />
    <path d="M12 10v4.4M12 17.2v.1" />
  </svg>
);

/* TRASPASOS Y ADMINISTRACIÓN TAMBIÉN CAÍAN AL ICONO POR DEFECTO: sus
   pantallas salían todas con el mismo tablerito. Un dibujo por pantalla,
   que se distinga sin leer el rótulo. */
const IconoPlan = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <rect x="4" y="5.5" width="16" height="15" rx="2" />
    <path d="M4 10h16M8.5 3.5v3.5M15.5 3.5v3.5M8 14h2.5M13.5 14H16M8 17.2h2.5" />
  </svg>
);
const IconoRegistrar = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M4 20l1-4.2L16.6 4.2a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.2 19z" />
    <path d="M14.5 6.3l3.2 3.2" />
  </svg>
);
const IconoControl = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12z" />
    <circle cx="12" cy="12" r="2.8" />
  </svg>
);
const IconoInicio = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M3.5 11L12 3.8 20.5 11" />
    <path d="M5.8 9.6V20h12.4V9.6M10 20v-5.6h4V20" />
  </svg>
);
const IconoRoles = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <rect x="3.5" y="5" width="17" height="14" rx="2" />
    <circle cx="9" cy="11" r="2.1" />
    <path d="M5.8 16c.5-1.7 1.8-2.4 3.2-2.4s2.7.7 3.2 2.4M14.5 10h3.8M14.5 13.5h3.8" />
  </svg>
);
const IconoUsuarios = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <circle cx="9" cy="8.5" r="3" />
    <path d="M3 19.5c.5-3.3 3-5 6-5s5.5 1.7 6 5" />
    <path d="M15.5 5.7a3 3 0 0 1 0 5.6M17.6 14.9c1.7.6 2.9 2 3.4 4.6" />
  </svg>
);
const IconoBase = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <ellipse cx="12" cy="6" rx="7.5" ry="2.8" />
    <path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" />
  </svg>
);

/* CASCO DE VIDRIO: Registrar (entra la baja o el movimiento), Control (las cuatro tablas por almacén) y
   Tablero. Los tres caían al icono por defecto y se veían iguales. */
const IconoEntrada = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M12 3.5v10M8 9.8l4 4 4-4" />
    <path d="M4.5 14.5V19a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-4.5" />
  </svg>
);
/* VERTER: la gota que cae al piso (lo que el operario vierte en BTS). */
const IconoVerter = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M12 3c2.9 3.6 4.8 6.2 4.8 8.6a4.8 4.8 0 0 1-9.6 0C7.2 9.2 9.1 6.6 12 3Z" />
    <path d="M4.5 20.5h15M8 17.6h8" />
  </svg>
);
/* COMPARATIVO: dos columnas de distinta altura con una flecha entre ellas (A contra B). */
const IconoComparar = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M4.5 20.5v-7M9.5 20.5V8.5" />
    <path d="M14.5 6.5h6M17.5 3.5l3 3-3 3" />
    <path d="M20.5 17.5h-6M17.5 14.5l-3 3 3 3" />
  </svg>
);
const IconoCuatroTablas = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.4" />
    <rect x="13" y="3.5" width="7.5" height="7.5" rx="1.4" />
    <rect x="3.5" y="13" width="7.5" height="7.5" rx="1.4" />
    <rect x="13" y="13" width="7.5" height="7.5" rx="1.4" />
  </svg>
);

/* 5S: cada pantalla con su dibujo (antes todas caían al de tablero y había que leer el rótulo).
   El módulo es la escoba (orden y aseo); Cronograma, las barras del Gantt; Inspeccionar, la tabla de
   checklist con su chulo; Plan de acción, el ciclo que se cierra; Historial, el reloj hacia atrás. */
const IconoEscoba = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M19.5 3.5l-7 7" />
    <path d="M12.5 10.5c-2.6-1.3-5.3-.3-6.4 2l-2.6 6 3.1.9 1.1-2.3.1 2.9 3.1.9 1.1-2.4.4 2.4 2.4.6c1.5-3 1.5-6.4-2.3-9z" />
  </svg>
);
/* CORTE DE INVENTARIO: la hora del conteo. */
const IconoReloj = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
/* PET: barras de colores (formatos) en una base. */
const IconoFormatos = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M3.5 20.5h17" />
    <path d="M6.5 17V11M10.5 17V6.5M14.5 17v-8M18.5 17v-4.5" strokeWidth="2.6" />
  </svg>
);
const IconoGantt = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M3.5 3.5v17h17" />
    <path d="M7 7.5h6M10 12h7.5M8.5 16.5h5" strokeWidth="2.6" />
  </svg>
);
const IconoInspeccion = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M9 4.5H6.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-13a2 2 0 0 0-2-2H15" />
    <rect x="9" y="3" width="6" height="3.2" rx="1" />
    <path d="M8.5 13.2l2.4 2.4 4.6-5" />
  </svg>
);
const IconoCiclo = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M20 12a8 8 0 1 1-2.6-5.9" />
    <path d="M20.2 3.8v4.5h-4.5" />
    <path d="M8.6 12.3l2.4 2.4 4.4-4.8" />
  </svg>
);
const IconoHistorial = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M3.8 12a8.2 8.2 0 1 0 2.4-5.8" />
    <path d="M3.5 3.8v4.6h4.6" />
    <path d="M12 7.8V12l3 2" />
  </svg>
);

const ICONO_MODULO: Record<string, () => React.ReactElement> = {
  /* Roturas ya no es un módulo: se mudó dentro de Quiebra. Su dibujo
     sigue vivo como icono de las ramas «En sitio» y «Salida» y de sus
     pantallas, más abajo. */
  quiebra: IconoQuiebra,
  sider: IconoSider,
  verificacion: IconoCamion,
  inventario: IconoInventario,
  acciones: IconoAcciones,
  gestion: IconoTablero,
  "cinco-s": IconoEscoba,
};
/* EL ICONO DE UNA RAMA VA POR SU ID Y NO POR SU RUTA.
   La rama «Envase» entra por /quiebra/tablero, que como SECCIÓN es el
   tablero y lleva el dibujo del tablero. Buscando por ruta, la rama
   heredaría ese mismo dibujo y en el riel quedarían dos cosas distintas
   con la misma cara. Son dos papeles distintos sobre la misma
   dirección, así que se nombran aparte. */
const ICONO_RAMA: Record<string, () => React.ReactElement> = {
  envase: IconoBotella,
  "plan-envase": IconoBotella,
  "en-sitio": IconoRoturas,
  salida: IconoTolva,
  balance: IconoBalanza,
  transitos: IconoCamion,
  recibo: IconoRecibir,
  despacho: IconoSalida,
};

/* EL ICONO DE UN SUBGRUPO del menú (Seccion.grupo): Pasivos es el candado, el EER bloqueado. */
/* Cierre de la semana: barras (lo de la semana contra lo real). */
const IconoBarras = () => (
  <svg viewBox="0 0 24 24" {...P}>
    <path d="M4 20.5h16" />
    <rect x="5.5" y="11" width="3" height="7" /><rect x="10.5" y="7" width="3" height="11" /><rect x="15.5" y="4" width="3" height="14" />
  </svg>
);

const ICONO_GRUPO: Record<string, () => React.ReactElement> = {
  Pasivos: IconoCandado,
  Fiscal: IconoUsuarios,
  /* Plan vs notificado, por el momento del trabajo. */
  Antes: IconoEntrada,
  "Cada día": IconoVerificar,
  "Cada semana": IconoBarras,
  /* Gestión: el mapa de procesos agrupa el mapa, el flujo y el árbol de KPI. */
  "Mapa de procesos": IconoPlan,
};

const ICONO_RUTA: Record<string, () => React.ReactElement> = {
  "/verificacion/recibo/llegadas": IconoRecibir,
  "/verificacion/recibo": IconoVerificar,
  "/verificacion/recibo/maestro": IconoLlave,
  "/verificacion/despacho": IconoVerificar,
  "/verificacion/despacho/factura": IconoFactura,
  "/verificacion/despacho/maestro": IconoLlave,
  "/sider": IconoLista,
  "/sider/certificar": IconoUbicacion,
  "/sider/salida": IconoSalida,
  "/sider/transito": IconoRuta,
  "/sider/maestro": IconoLlave,
  "/sider/sorting": IconoRevision,
  "/sider/seguimiento/ai": IconoInforme,
  "/sider/seguimiento": IconoAnalisis,
  "/sider/novedades": IconoNovedad,
  "/traspasos/plan": IconoPlan,
  "/traspasos": IconoRegistrar,
  "/traspasos/control": IconoControl,
  "/traspasos/cruce": IconoImportar,
  "/traspasos/maestro": IconoLlave,
  "/admin/inicio": IconoInicio,
  "/admin/roles": IconoRoles,
  "/admin/usuarios": IconoUsuarios,
  "/inventario/base": IconoBase,
  "/traspasos/facturacion": IconoFactura,
  "/admin/datos": IconoPapelera,
  /* LAS TRES RAMAS DE QUIEBRA, con dibujo propio. Sin estas líneas las
     tres caerían al icono por defecto y habría que leer el rótulo para
     distinguirlas — que es justo lo que el riel existe para evitar. La
     de envase usa la botella; en sitio, el vidrio roto; la salida, la
     tolva. */
  "/quiebra/tablero": IconoTablero,
  "/quiebra/diario": IconoDia,
  "/quiebra/rotura": IconoBotella,
  "/quiebra/rotura/tablero": IconoTablero,
  "/quiebra/rotura/maestro": IconoLlave,
  "/quiebra/importar": IconoImportar,
  /* Las tres de Inventario con su icono propio. Sin esta línea las dos
     de abajo caían al icono por defecto, y tres secciones con el mismo
     dibujo en el riel obligan a leer el rótulo para distinguirlas — que
     es justo lo que el riel existe para evitar. */
  "/inventario/tablero": IconoTablero,
  "/inventario/despacho": IconoPlan,
  "/inventario/averias": IconoAveria,
  "/inventario/averias/acciones": IconoAcciones,
  "/gestion": IconoTablero,
  "/gestion/arbol": IconoRama,
  "/gestion/flujos": IconoRuta,
  "/gestion/reaccion": IconoAcciones,
  "/gestion/procesos": IconoPlan,
  "/gestion/resultados": IconoRegistrar,
  "/gestion/disparadores": IconoNovedad,
  "/gestion/maestro": IconoLlave,
  "/gestion/importar": IconoImportar,
  "/inventario/averias/tablero": IconoTablero,
  "/inventario/averias/analisis": IconoAnalisis,
  "/inventario/averias/maestro": IconoLlave,
  "/inventario/maestro": IconoLlave,
  "/inventario/recibir": IconoRecibir,
  "/inventario/corte": IconoAnalisis,
  "/inventario/fiscal": IconoUsuarios,
  "/inventario/conteo": IconoCaja,
  "/inventario/control-fiscal": IconoVerificar,
  "/inventario/historial-fiscal": IconoLista,
  "/traspasos/tiempos-gps": IconoRuta,
  "/traspasos/pet": IconoFormatos,
  "/traspasos/compartir-ubicacion": IconoUbicacion,
  "/inventario/casco/registrar": IconoEntrada,
  "/inventario/vertimiento/cargar": IconoEntrada,
  "/inventario/vertimiento": IconoVerter,
  "/inventario/vertimiento/control": IconoControl,
  "/inventario/vertimiento/tablero": IconoTablero,
  "/inventario/transitos/cargar": IconoImportar,
  "/inventario/transitos/datos": IconoBaseDatos,
  "/inventario/transitos": IconoCamion,
  "/inventario/transitos/resumen": IconoTablero,
  "/inventario/transitos/zexi": IconoComparar,
  "/inventario/transitos/maestro": IconoLista,
  "/inventario/envase/cargar": IconoEntrada,
  "/inventario/envase/plan": IconoPlan,
  "/inventario/envase": IconoVerificar,
  "/inventario/envase/cruce": IconoComparar,
  "/inventario/envase/corte": IconoReloj,
  "/inventario/envase/cierre": IconoBarras,
  "/inventario/casco": IconoCuatroTablas,
  "/inventario/casco/tablero": IconoTablero,
  "/inventario/casco/comparativo": IconoComparar,
  "/inventario/balance": IconoBalanza,
  "/inventario/balance/alertas": IconoNovedad,
  "/inventario/balance/validacion": IconoVerificar,
  "/inventario/balance/existencias": IconoVerificar,
  "/inventario/balance/cuadre": IconoCuadreSap,
  "/inventario/balance/pasivos": IconoBaseDatos,
  "/inventario/balance/pasivos/informe": IconoInforme,
  "/inventario/balance/pasivos/maestro": IconoLlave,
  "/acciones/todas": IconoLista,
  "/acciones/abi": IconoHallazgo,
  "/acciones/abi/hallazgos": IconoLista,
  "/acciones/abi/informe": IconoAnalisis,
  "/acciones/abi/maestro": IconoLlave,
  "/acciones/mias": IconoMias,
  "/acciones/verificar": IconoVerificar,
  "/acciones/tablero": IconoTablero,
  "/acciones/analisis": IconoAnalisis,
  "/acciones/maestro": IconoLlave,
  "/roturas/en-sitio": IconoRoturas,
  "/roturas/en-sitio/visto-bueno": IconoSello,
  "/roturas/en-sitio/desacuerdos": IconoDesacuerdo,
  "/roturas/en-sitio/tablero": IconoTablero,
  "/roturas/en-sitio/analisis": IconoAnalisis,
  "/roturas/en-sitio/maestro": IconoLlave,
  "/roturas/en-sitio/operarios": IconoOperario,
  "/roturas/salida": IconoTolva,
  "/roturas/salida/verificacion": IconoVerificar,
  "/roturas/salida/validacion": IconoSello,
  "/roturas/salida/analisis": IconoAnalisis,
  "/roturas/salida/tolvas": IconoCaja,
  "/5s/cronograma": IconoGantt,
  "/5s": IconoInspeccion,
  "/5s/plan": IconoCiclo,
  "/5s/acciones": IconoBandeja,
  "/5s/historial": IconoHistorial,
  "/5s/tablero": IconoTablero,
  "/5s/maestro": IconoLlave,
};

export function Navegacion({ permitidas, anclado, alternar }: {
  /** Las rutas que esta persona puede ver. Vienen del layout ya resueltas. */
  permitidas: string[];
  anclado: boolean;
  alternar: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const actual = moduloPorRuta(pathname);
  const deja = useMemo(() => new Set(permitidas), [permitidas]);

  /* ADELANTAR LA PANTALLA ANTES DE QUE LA TOQUEN.
     Al pasar el mouse por encima —o al APOYAR el dedo, que en celular
     pasa un buen rato antes de que el toque termine— se le pide a Next
     que vaya trayendo esa sección. Cuando el toque se completa, muchas
     veces ya llegó y el cambio es instantáneo.

     Se adelanta al pasar por encima y no todas de una: todas serían seis
     consultas a Supabase cada vez que alguien abre el menú, para cinco
     pantallas que no va a mirar. Y una sola vez por sección: el mouse
     entra y sale diez veces mientras uno decide. */
  const pedidas = useRef(new Set<string>());
  const adelantar = (ruta: string) => {
    if (pedidas.current.has(ruta)) return;
    pedidas.current.add(ruta);
    router.prefetch(ruta);
  };

  /* MODO FISCAL ESCONDIDO: en Administración, cinco toques seguidos (en menos de 3 s) en «ESTÁS EN» abren el cuadro que pide el PIN.
     No hay botón ni entrada de menú a propósito. La base y el servidor vuelven a comprobar quién es y el PIN. */
  const [fiscal, setFiscal] = useState(false);
  const toques = useRef<number[]>([]);
  const toqueFiscal = () => {
    const ahora = Date.now();
    toques.current = [...toques.current.filter((t) => ahora - t < 3000), ahora];
    if (toques.current.length >= 5) { toques.current = []; setFiscal(true) }
  };

  if (!actual) return null;

  /* Solo lo que el rol puede ver. Un enlace a una pantalla cerrada no es
     una pista de que existe: es una puerta que no abre, y quien la toca
     cree que la app está rota. */
  const visibles = actual.secciones.filter((s) => !s.oculto && deja.has(s.ruta));
  const IconoActual = ICONO_MODULO[actual.id] ?? IconoLista;

  /* EN UN MÓDULO CON RAMAS SE MUESTRA UNA SOLA RAMA.
     Roturas mide dos cosas que no se suman —unidades en sitio y kilos a
     la salida—, y un riel con las siete pantallas seguidas las presenta
     como una sola lista, que es justo el error que el módulo existe para
     evitar. Estando dentro de una rama se ven sus pantallas; parado en
     la portada del módulo se ven las ramas, no sus pantallas. */
  const rama = ramaDeRuta(actual, pathname);
  const secciones = actual.ramas?.length
    ? (rama ? visibles.filter((s) => s.rama === rama.id) : [])
    : visibles;

  const masCerca = secciones.filter((x) => pathname === x.ruta || pathname.startsWith(x.ruta + "/")).sort((a, b) => b.ruta.length - a.ruta.length)[0];

  /* Las ramas que esta persona puede abrir. Una rama sin ninguna
     pantalla abierta no se ofrece: sería una puerta a un pasillo vacío. */
  const ramas = rama || !actual.ramas?.length ? [] : actual.ramas.filter((r) =>
    visibles.some((s) => s.rama === r.id));

  return (
    <nav className="sh-lado" aria-label="Navegación de módulos">
      <div className="riel">
        <Link href="/inicio" className="volver">
          <svg viewBox="0 0 24 24" {...P}>
            <path d="M4 6h6M4 12h6M4 18h6M14 12h6M17 9l3 3-3 3" />
          </svg>
          <span className="texto">Todos los módulos</span>
          <span className="globo">Todos los módulos</span>
        </Link>

        <div className="grupo texto" onClick={actual.id === "admin" ? toqueFiscal : undefined}>ESTÁS EN</div>

        <Link href={actual.ruta} className={"modulo" + (rama ? "" : " on")}>
          <IconoActual />
          <span className="texto">{actual.nombre}</span>
          <span className="globo">{actual.nombre}</span>
        </Link>

        {/* La rama, debajo del módulo y marcada como el sitio actual: es
            la que manda sobre lo que se ve abajo, y tocarla devuelve a su
            primera pantalla. El enlace de arriba sigue siendo la salida
            hacia la otra rama. */}
        {rama && (
          <Link href={entradaDeRama(actual, rama, (x) => deja.has(x))} className="hijo on">
            <IconoRama />
            <span className="texto">{rama.nombre}</span>
            <span className="globo">{actual.nombre} · {rama.nombre}</span>
          </Link>
        )}

        {ramas.map((r) => {
          const Icono = ICONO_RAMA[r.id] ?? ICONO_RUTA[r.ruta] ?? IconoLista;
          const entra = entradaDeRama(actual, r, (x) => deja.has(x));
          return (
            <Link key={r.id} href={entra} className="hijo"
                  prefetch={false}
                  onMouseEnter={() => adelantar(entra)}
                  onPointerDown={() => adelantar(entra)}
                  onFocus={() => adelantar(entra)}>
              <Icono />
              <span className="texto">{r.nombre}</span>
              <span className="globo">{r.nombre} · {r.eyebrow.toLowerCase()}</span>
            </Link>
          );
        })}

        {secciones.map((s, i) => {
          /* EL SUBGRUPO (Pasivos dentro de Balance): la primera pantalla del grupo pinta antes la
             entrada del grupo; sus pantallas solo se ven, sangradas, cuando uno está en alguna. */
          const delGrupo = s.grupo ? secciones.filter((x) => x.grupo === s.grupo) : [];
          /* «Dentro» = la pantalla donde uno está es de este grupo. Se toma la sección MÁS ESPECÍFICA que calce con la ruta:
             Validación es /inventario/envase y todas las demás de Plan vs notificado empiezan por ahí, así que «empieza por»
             solo habría abierto «Cada día» en todas. */
          const dentro = !!masCerca && delGrupo.includes(masCerca);
          const primeraDelGrupo = !!s.grupo && secciones.findIndex((x) => x.grupo === s.grupo) === i;
          const IconoG = s.grupo ? ICONO_GRUPO[s.grupo] ?? IconoLista : IconoLista;
          const cabeza = primeraDelGrupo && (
            <Link key={`grupo-${s.grupo}`} href={s.ruta} prefetch={false}
                  className={"hijo sub" + (dentro ? " abierto" : "")}
                  onMouseEnter={() => adelantar(s.ruta)} onPointerDown={() => adelantar(s.ruta)} onFocus={() => adelantar(s.ruta)}>
              <IconoG />
              <span className="texto">{s.grupo}</span>
              <svg className="flecha" viewBox="0 0 24 24" {...P} aria-hidden="true"><path d={dentro ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6"} /></svg>
              <span className="globo">{s.grupo}</span>
            </Link>
          );
          if (s.grupo && !dentro) return cabeza || null;
          const Icono = ICONO_RUTA[s.ruta] ?? IconoTablero;
          const aqui = pathname === s.ruta;
          return [cabeza, (
            <Link
              key={s.ruta}
              href={s.ruta}
              className={"hijo" + (s.grupo ? " nieto" : "") + (aqui ? " on" : "")}
              aria-current={aqui ? "page" : undefined}
              /* prefetch={false} apaga el automático, que dispara al
                 aparecer el enlace en pantalla: con el menú anclado eso
                 es traerlas TODAS al entrar. Aquí se trae la que la
                 persona está mirando, no las seis. */
              prefetch={false}
              onMouseEnter={() => adelantar(s.ruta)}
              onPointerDown={() => adelantar(s.ruta)}
              onFocus={() => adelantar(s.ruta)}
            >
              <Icono />
              <span className="texto">{s.nombre}</span>
              {/* Solo el superadmin ve estas pantallas (en prueba): la marca le recuerda que nadie más las tiene. */}
              {s.soloManda && <span className="texto solo-sa" title="Solo el superadministrador la ve (en prueba)">SA</span>}
              <span className="globo">{s.grupo ? `${s.grupo} · ${s.nombre}` : s.nombre}{s.soloManda ? " · solo superadmin" : ""}</span>
            </Link>
          )];
        })}

        <div className="pie-riel">
          <div className="vertical">CD38 · AG01</div>
          <div className="sello">
            <div className="tajo" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/marca/logo-b.png" alt="" />
            <div className="texto letras">
              <b>CD38</b>
              <span>Ag01 · Barranquilla</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          className="anclar"
          onClick={alternar}
          aria-pressed={anclado}
          title={anclado ? "Soltar el menú" : "Dejar el menú abierto"}
        >
          <svg viewBox="0 0 24 24" {...P}>
            <path d="M14 6l6 6-6 6M20 12H8M4 5v14" />
          </svg>
          <span className="texto">{anclado ? "Soltar menú" : "Anclar menú"}</span>
        </button>
      </div>
      {fiscal && createPortal(<ModoFiscal cerrar={() => setFiscal(false)} />, document.body)}
    </nav>
  );
}
