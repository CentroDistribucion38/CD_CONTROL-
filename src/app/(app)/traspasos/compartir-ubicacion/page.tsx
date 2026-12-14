import type { Metadata } from "next";
import "../traspasos.css";
import "./compartir.css";
import { Compartir } from "./Compartir";
import { createClient } from "@/lib/supabase/server";
import { placaDeUsuario } from "@/modulos/traspasos/gps/celular";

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
 * Para el conductor: abre esta pantalla en su celular y deja la pantalla encendida. Si su usuario es una placa (fsv898),
 * la placa sale sola y no se puede cambiar; si no, la escribe. Su posición
 * alimenta Tiempos GPS sin necesitar Traccar. Solo geocercas: no se amarra a los viajes de facturación.
 */
export default async function CompartirUbicacionPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return (
    <div className="tp">
      <Compartir placaFija={placaDeUsuario(user?.email)} />
    </div>
  );
}
