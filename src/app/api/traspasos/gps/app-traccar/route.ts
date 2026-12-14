/** La dirección que se pone en la app Traccar Client (con la clave). Solo para quien puede ver Compartir ubicación o Tiempos GPS. */
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { misPermisos } from "@/lib/permisos";
import { clienteDeServicio } from "@/lib/supabase/servicio";
import { claveTraccar } from "@/modulos/traspasos/gps/clave-app";
import { limpiarPlaca, placaDeUsuario, placaValida } from "@/modulos/traspasos/gps/celular";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sin sesión." }, { status: 401 });
  const p = await misPermisos();
  if (!p.manda && !p.puedeVer("/traspasos/compartir-ubicacion") && !p.puedeVer("/traspasos/tiempos-gps")) return NextResponse.json({ error: "Sin permiso." }, { status: 403 });
  const db = clienteDeServicio();
  if (!db) return NextResponse.json({ ok: false, falta: "Falta SUPABASE_SERVICE_ROLE_KEY en Vercel." });
  const k = await claveTraccar(db);
  if (!k) return NextResponse.json({ ok: false, falta: "Falta correr 2026-11-config-servidor.sql en Supabase." });
  /* QUIÉN LA MANDA: la app manda sus posiciones sin sesión (con la clave), así que aquí —que sí tiene la sesión de quien
     abre la app— se anota el usuario de la placa. Antes «Lo manda» se quedaba con el último que mandó por el navegador. */
  const fija = placaDeUsuario(user.email);
  const placa = fija ?? limpiarPlaca(new URL(req.url).searchParams.get("placa") ?? "");
  if (placaValida(placa)) await db.from("gps_vehiculos").update({ ultimo_usuario: user.email ?? user.id }).eq("placa", placa);
  const base = new URL(req.url).origin;
  /* Un conductor (usuario = placa): la URL lleva su placa y el servidor la usa siempre, aunque el celular mande otra. */
  return NextResponse.json({ ok: true, url: `${base}/api/traspasos/gps/traccar?clave=${encodeURIComponent(k)}${fija ? `&placa=${fija}` : ""}` });
}
