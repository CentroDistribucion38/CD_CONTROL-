import { PASOS, SQL_OCURRENCIAS, type Analisis, type Ocurrencia } from "@/modulos/ocurrencias/tipos";

/** Lo que se ve cuando todavía no se corrió el SQL (o la base falló). */
export function Falta({ ojo, falta, error }: { ojo: string; falta: boolean; error: string | null }) {
  return (
    <div className="fe oc">
      <section className="cabeza">
        <div>
          <p className="ojo">{ojo}</p>
          <h1>{falta ? "Falta crear Ocurrencias en Supabase" : "No se pudieron leer las ocurrencias"}</h1>
          <p className="sub">{falta ? <>Abre el editor de SQL y corre <b>{SQL_OCURRENCIAS}</b>. Se puede correr varias veces.</> : error}</p>
        </div>
      </section>
    </div>
  );
}

/** Dónde va el 5W: las cinco estaciones en pequeño. */
export function MiniRelevo({ o, a }: { o: Pick<Ocurrencia, "etapa" | "investigar">; a: Pick<Analisis, "paso"> | null }) {
  if (o.etapa === "anulada") return <span className="oc-tag gris">Anulada</span>;
  if (o.etapa === "abierta") return <span className="oc-tag amb">Visto bueno ABI</span>;
  if (!a) return <span className="oc-tag gris">{o.etapa === "cerrada" ? "Sin investigar" : "—"}</span>;
  const est = PASOS.find((x) => x.n === a.paso);
  return (
    <>
      <span className="oc-mini" aria-label={`5W: ${est?.quien}`}>
        {PASOS.map((x) => <i key={x.n} className={x.n < a.paso || a.paso === 5 ? "hecho" : x.n === a.paso ? "aqui" : ""} />)}
      </span>
      <small>{a.paso === 5 ? "5W cerrado" : `${est?.quien} · ${est?.que}`}</small>
    </>
  );
}

export function Estrellas({ n, alCambiar, tam }: { n: number | null; alCambiar?: (v: number) => void; tam?: "ver" }) {
  return (
    <span className={"oc-estrellas" + (tam ? " " + tam : "")} role={alCambiar ? "radiogroup" : undefined} aria-label={`Calificación ${n ?? 0} de 5`}>
      {[1, 2, 3, 4, 5].map((k) => (
        <button key={k} type="button" className={(n ?? 0) >= k ? "on" : ""} aria-label={`${k} estrella${k > 1 ? "s" : ""}`}
                disabled={!alCambiar} onClick={() => alCambiar?.(k)}>
          <svg viewBox="0 0 24 24" aria-hidden><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z" /></svg>
        </button>
      ))}
    </span>
  );
}
