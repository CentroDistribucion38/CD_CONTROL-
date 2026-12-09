import type { Metadata } from "next";
import { misPermisos } from "@/lib/permisos";
import "../traspasos.css";
import "./compartir.css";
import { Compartir } from "./Compartir";

export const dynamic = "force-dynamic";

/* En iPhone: «Agregar a inicio» desde aquí deja el ícono «CONTROL Conductor» que abre esta pantalla a pantalla completa. */
export const metadata: Metadata = {
  title: "CONTROL Conductor",
  manifest: "/conductor/manifest",
  appleWebApp: { capable: true, title: "CONTROL Conductor", statusBarStyle: "black" },
};

/**
 * TRASPASOS · COMPARTIR UBICACIÓN.
 *
 * Para el conductor: abre esta pantalla en su celular, escribe la placa y deja la pantalla encendida. Su posición
 * alimenta Tiempos GPS sin necesitar Traccar. Con la parte 2 (en prueba, solo superadmin) ve también los viajes
 * de su placa que facturación ya dejó salir, marca el que va a hacer y se cierra solo al entrar a la geocerca destino.
 */
export default async function CompartirUbicacionPage() {
  const permisos = await misPermisos();
  return (
    <div className="tp">
      <Compartir conViajes={permisos.manda || permisos.puedeVer("/traspasos/compartir-ubicacion")} />
    </div>
  );
}
