/**
 * TIEMPOS GPS — la posición que manda el celular del conductor.
 *   POST /api/traspasos/gps/celular  {placa, lat, lng, precision?, velocidad?, rumbo?}
 *
 * Exige sesión y permiso en «Compartir ubicación». Lo que escribe lo hace con la llave de servicio (el
 * conductor no necesita permiso sobre las tablas del GPS), pero SOLO después de comprobar la sesión y el
 * permiso aquí mismo, y solo puede reportar posiciones: no lee ni cambia nada más.
 */
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { clienteDeServicio } from "@/lib/supabase/servicio";
import { limpiarPlaca, placaDeUsuario, placaValida } from "@/modulos/traspasos/gps/celular";
import { procesarPosicion } from "@/modulos/traspasos/gps/entrada";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const PANTALLA = "/traspasos/compartir-ubicacion";
/* Una lectura con más error que esto no sirve para decir en qué zona está: se descarta. Los celulares con GPS dan 5-20 m; un computador o un celular sin GPS (por Wi-Fi o por la antena) da 100 m a varios km. */
const PRECISION_MAX_M = 50;

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sin sesión." }, { status: 401 });
  const { data: nivel } = await supabase.rpc("mi_nivel", { p_seccion: PANTALLA });
  if (!nivel || nivel === "ninguno") return NextResponse.json({ error: "No tienes permiso para compartir ubicación." }, { status: 403 });

  let c: { placa?: unknown; lat?: unknown; lng?: unknown; precision?: unknown; velocidad?: unknown; rumbo?: unknown } = {};
  try { c = await req.json() } catch { return NextResponse.json({ error: "Datos ilegibles." }, { status: 400 }) }
  /* Un conductor (usuario = placa) manda SIEMPRE como su placa, aunque el celular traiga otra guardada. */
  const placa = placaDeUsuario(user.email) ?? limpiarPlaca(String(c.placa ?? ""));
  const lat = Number(c.lat), lng = Number(c.lng);
  if (!placaValida(placa)) return NextResponse.json({ error: "Escribe la placa del vehículo (ej. ABC123)." }, { status: 400 });
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return NextResponse.json({ error: "Ubicación inválida." }, { status: 400 });
  const precision = Number(c.precision);
  if (!Number.isFinite(precision) || precision > PRECISION_MAX_M) return NextResponse.json({ ok: false, debil: true, error: `La ubicación tiene ±${Math.round(precision)} m de error y no sirve para marcar zonas. Usa el celular con el GPS encendido (no un computador) y sal a un sitio abierto.` });

  const db = clienteDeServicio();
  if (!db) return NextResponse.json({ error: "Falta SUPABASE_SERVICE_ROLE_KEY en Vercel." }, { status: 503 });
  const vel = Number(c.velocidad), rum = Number(c.rumbo);
  const fix = {
    lat, lng, en: new Date().toISOString(), precision,
    velocidad: Number.isFinite(vel) && vel >= 0 ? vel : null, rumbo: Number.isFinite(rum) && rum >= 0 ? rum : null,
  };
  /* registrar · el viaje arranca solo al salir de su origen · se guarda con su viaje y se cierra al llegar · avisos */
  const r = await procesarPosicion(db, placa, fix);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.estado });
  /* quién la manda: así se sabe de quién es una placa que sale en el mapa */
  await db.from("gps_vehiculos").update({ ultimo_usuario: user.email ?? user.id, ultimo_envio: fix.en }).eq("placa", placa);
  return NextResponse.json({ ok: true, zona: r.zona, entradas: r.entradas, salidas: r.salidas, recorrido: r.recorrido, arranco: r.arranco });
}
