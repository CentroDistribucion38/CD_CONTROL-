/**
 * LA TRACTOMULA DIBUJADA DE LADO, como se ve en el patio: cabina roja con parrilla, capó, dormitorio, tubo de escape
 * y tanque; el tráiler sider con su lona, correas, rieles y franja amarilla; y las ruedas en su sitio (eje delantero,
 * tándem del tracto y los tres ejes del tráiler). Adentro del tráiler va la cuadrícula de posiciones que le pase quien
 * la usa (la pantalla del verificador o la orden impresa). El lado ayudante se ve al revés: cabina a la derecha.
 * Va por piezas (cabina dibujada + tráiler en CSS) para que en el celular las estibas no se achiquen.
 */
import "./tractomula.css";
import type { ReactNode } from "react";

const RUEDA = (
  <svg viewBox="-24 -24 48 48" aria-hidden="true">
    <circle r="23" fill="#1b1b1b" /><circle r="21.5" fill="none" stroke="#3a3a3a" strokeWidth="2" />
    <circle r="13" fill="#b4bbc2" stroke="#5c646d" strokeWidth="1.2" /><circle r="9" fill="none" stroke="#8b939b" strokeWidth="1" />
    <circle r="4.5" fill="#5c646d" />
    <g fill="#3d4349"><circle cx="0" cy="-7" r="1.3" /><circle cx="6.7" cy="-2.2" r="1.3" /><circle cx="4.1" cy="5.7" r="1.3" /><circle cx="-4.1" cy="5.7" r="1.3" /><circle cx="-6.7" cy="-2.2" r="1.3" /></g>
  </svg>
);

function Cabina() {
  return (
    <svg className="tm-cab" viewBox="0 0 232 212" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
      <defs>
        <linearGradient id="tm-cromo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f4f6f8" /><stop offset=".45" stopColor="#b9c0c8" /><stop offset=".55" stopColor="#8d959e" /><stop offset="1" stopColor="#e3e7eb" /></linearGradient>
        <linearGradient id="tm-pintura" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d81f2f" /><stop offset="1" stopColor="#9c0e1c" /></linearGradient>
        <linearGradient id="tm-vidrio" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#cfe3f3" /><stop offset="1" stopColor="#6f8fa8" /></linearGradient>
      </defs>
      <rect x="10" y="200" width="222" height="10" fill="#1f2326" />
      {/* dormitorio */}
      <path d="M150 34 Q150 22 162 22 H226 Q232 22 232 30 V200 H150 Z" fill="url(#tm-pintura)" stroke="#5e0912" strokeWidth="2" />
      <rect x="160" y="60" width="62" height="70" fill="none" stroke="#7a0a15" strokeWidth="1.5" rx="2" />
      <rect x="196" y="140" width="22" height="6" fill="url(#tm-cromo)" rx="2" />
      {/* cabina */}
      <path d="M98 70 L112 42 Q116 36 124 36 H156 V200 H98 Z" fill="url(#tm-pintura)" stroke="#5e0912" strokeWidth="2" />
      <path d="M106 74 L118 48 Q120 45 126 45 H148 V96 H106 Z" fill="url(#tm-vidrio)" stroke="#2b2f33" strokeWidth="1.5" />
      <rect x="110" y="104" width="40" height="80" fill="none" stroke="#7a0a15" strokeWidth="1.5" />
      <rect x="140" y="132" width="8" height="3" fill="url(#tm-cromo)" />
      <rect x="88" y="52" width="5" height="34" fill="#2b2f33" rx="2" /><line x1="93" y1="60" x2="106" y2="60" stroke="#2b2f33" strokeWidth="2" />
      {/* capó y parrilla */}
      <path d="M14 112 Q16 98 32 96 L98 92 V200 H14 Z" fill="url(#tm-pintura)" stroke="#5e0912" strokeWidth="2" />
      <line x1="30" y1="104" x2="96" y2="100" stroke="#ff6672" strokeWidth="2" opacity=".6" />
      <rect x="4" y="110" width="14" height="72" fill="url(#tm-cromo)" stroke="#555" strokeWidth="1" />
      <g stroke="#777" strokeWidth="1"><line x1="7" y1="114" x2="7" y2="178" /><line x1="11" y1="114" x2="11" y2="178" /><line x1="15" y1="114" x2="15" y2="178" /></g>
      <rect x="18" y="140" width="14" height="10" fill="#fff6c2" stroke="#555" strokeWidth="1" rx="2" />
      <rect x="0" y="182" width="26" height="16" fill="url(#tm-cromo)" stroke="#555" strokeWidth="1" rx="2" />
      {/* tubo de escape y tanque */}
      <rect x="152" y="2" width="7" height="150" fill="url(#tm-cromo)" stroke="#666" strokeWidth=".8" />
      <rect x="104" y="184" width="44" height="22" fill="url(#tm-cromo)" stroke="#666" strokeWidth="1" rx="10" />
      <path d="M30 210 Q60 188 92 210" fill="none" stroke="#2b2f33" strokeWidth="5" />
    </svg>
  );
}

export function Tractomula({ ayudante = false, children }: { ayudante?: boolean; children: ReactNode }) {
  /* Las ruedas se miden desde la cabina: en el lado ayudante, desde la derecha. */
  const en = (x: number) => (ayudante ? { right: `${x}%`, transform: "translateX(50%)" } : { left: `${x}%` });
  return (
    <div className={"tm" + (ayudante ? " inv" : "")}>
      <div className="tm-fila">
        <Cabina />
        <div className="tm-remolque">{children}</div>
      </div>
      <div className="tm-piso" aria-hidden="true">
        <div className="tm-piso-cab"><span className="tm-r" style={en(26)}>{RUEDA}</span></div>
        <div className="tm-piso-rem">
          <i className="tm-chasis" /><i className="tm-pata" /><i className="tm-guarda" />
          {[2.5, 8].map((x) => <span key={"t" + x} className="tm-r" style={en(x)}>{RUEDA}</span>)}
          {[83, 88.5, 94].map((x) => <span key={"r" + x} className="tm-r" style={en(x)}>{RUEDA}</span>)}
        </div>
      </div>
    </div>
  );
}
