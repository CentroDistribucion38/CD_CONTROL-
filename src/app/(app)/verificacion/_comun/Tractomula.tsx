/**
 * LA TRACTOMULA DIBUJADA DE LADO, como se ve en el patio: cabina roja con parrilla, capó, dormitorio, tubo de escape
 * y tanque; el tráiler sider con su lona, correas, rieles y franja amarilla; y las ruedas en su sitio (eje delantero,
 * tándem del tracto y los tres ejes del tráiler). Adentro del tráiler va la cuadrícula de posiciones que le pase quien
 * la usa (la pantalla del verificador o la orden impresa). El lado ayudante se ve al revés: cabina a la derecha.
 * Va por piezas (cabina dibujada + tráiler en CSS) para que en el celular las estibas no se achiquen.
 */
import "./tractomula.css";
import type { ReactNode } from "react";

/* Rin de aluminio pulido con su llanta: el mismo para todas las ruedas. */
const RUEDA = (
  <svg viewBox="-25 -25 50 50" aria-hidden="true">
    <defs>
      <radialGradient id="tm-rin" cx=".4" cy=".35" r=".7"><stop offset="0" stopColor="#ffffff" /><stop offset=".55" stopColor="#c9cfd5" /><stop offset="1" stopColor="#7c858e" /></radialGradient>
    </defs>
    <circle r="24" fill="#151515" /><circle r="22.5" fill="none" stroke="#333" strokeWidth="1.5" strokeDasharray="2 2.2" />
    <circle r="15" fill="url(#tm-rin)" stroke="#6d757e" strokeWidth="1" />
    <g stroke="#9aa2aa" strokeWidth="1.1">{[0, 30, 60, 90, 120, 150].map((g) => <line key={g} x1="0" y1="-13.5" x2="0" y2="13.5" transform={`rotate(${g})`} />)}</g>
    <circle r="7.5" fill="#dfe3e7" stroke="#7c858e" strokeWidth="1" />
    <g fill="#5b636b">{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => <circle key={k} cx={5.4 * Math.cos((k * Math.PI) / 5)} cy={5.4 * Math.sin((k * Math.PI) / 5)} r=".95" />)}</g>
    <circle r="2.6" fill="#8b939b" />
  </svg>
);

/* La cabina: tracto moderno aerodinámico, rojo Bavaria, con el logo actual de Bavaria en la puerta y la franja dorada. */
function Cabina({ espejo }: { espejo: boolean }) {
  return (
    <svg className="tm-cab" viewBox="0 0 300 222" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
      <defs>
        <linearGradient id="tm-cromo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset=".4" stopColor="#c3c9cf" /><stop offset=".55" stopColor="#7f8891" /><stop offset=".8" stopColor="#d7dce1" /><stop offset="1" stopColor="#f2f4f6" /></linearGradient>
        <linearGradient id="tm-cromoh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#8a929a" /><stop offset=".35" stopColor="#ffffff" /><stop offset=".7" stopColor="#b9c0c7" /><stop offset="1" stopColor="#7a838c" /></linearGradient>
        <linearGradient id="tm-rojo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e3232f" /><stop offset=".6" stopColor="#c4111f" /><stop offset="1" stopColor="#8e0b16" /></linearGradient>
        <linearGradient id="tm-vidrio" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5d6f80" /><stop offset=".5" stopColor="#1e2a35" /><stop offset="1" stopColor="#3b4a58" /></linearGradient>
        <linearGradient id="tm-oro" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#b8860b" /><stop offset=".5" stopColor="#ffd34d" /><stop offset="1" stopColor="#c99a1c" /></linearGradient>
      </defs>
      {/* chasis */}
      <rect x="18" y="204" width="282" height="9" fill="#1d2124" />
      {/* dormitorio con deflector de techo */}
      <path d="M196 214 V58 Q196 40 212 30 Q240 12 300 8 V214 Z" fill="url(#tm-rojo)" stroke="#5e0912" strokeWidth="1.6" />
      <rect x="246" y="64" width="18" height="34" rx="3" fill="url(#tm-vidrio)" stroke="#2b2f33" strokeWidth="1" />
      <path d="M200 172 H300 V200 H200 Z" fill="url(#tm-cromo)" stroke="#6d757e" strokeWidth="1" />
      <g stroke="#7f8891" strokeWidth="1"><line x1="204" y1="180" x2="296" y2="180" /><line x1="204" y1="190" x2="296" y2="190" /></g>
      {/* cabina y capó aerodinámico */}
      <path d="M8 120 Q10 104 30 100 L118 88 L148 40 Q152 34 160 34 H200 V200 H8 Z" fill="url(#tm-rojo)" stroke="#5e0912" strokeWidth="1.6" />
      <path d="M124 90 L151 46 Q154 42 160 42 H170 V92 Z" fill="url(#tm-vidrio)" stroke="#20262b" strokeWidth="1.2" />
      <path d="M176 44 H194 V92 H176 Z" fill="url(#tm-vidrio)" stroke="#20262b" strokeWidth="1.2" />
      <path d="M150 34 Q174 26 200 30 L200 36 H150 Z" fill="#3a3f44" />
      <g fill="#ffae1a"><circle cx="160" cy="32" r="2" /><circle cx="170" cy="30" r="2" /><circle cx="180" cy="29.5" r="2" /><circle cx="190" cy="30" r="2" /></g>
      <rect x="140" y="56" width="5" height="34" rx="2" fill="#20262b" /><line x1="145" y1="70" x2="158" y2="70" stroke="#20262b" strokeWidth="2.4" />
      {/* puerta con el logo de Bavaria */}
      <path d="M152 96 H198 V178 H152 Z" fill="none" stroke="#7a0a15" strokeWidth="1.3" />
      <rect x="188" y="126" width="8" height="3" rx="1" fill="url(#tm-cromoh)" />
      <circle cx="174" cy="132" r="19" fill="#ffffff" stroke="#d9b64a" strokeWidth="1.5" />
      {/* En el lado ayudante la cabina se dibuja al revés: el logo se vuelve a voltear para que se lea derecho. */}
      <image href="/marca/logo-b-hd.png" x="156" y="114" width="36" height="36" preserveAspectRatio="xMidYMid meet" transform={espejo ? "translate(348 0) scale(-1 1)" : undefined} />
      {/* franja dorada */}
      <path d="M30 186 Q120 176 196 150 L300 112 L300 120 L198 158 Q122 186 34 194 Z" fill="url(#tm-oro)" />
      <path d="M34 196 Q124 190 200 164 L300 128 L300 131 L201 167 Q126 193 36 199 Z" fill="#ffffff" opacity=".85" />
      {/* parrilla, farola y bómper */}
      <path d="M4 108 Q6 104 12 104 H26 V178 H4 Z" fill="url(#tm-cromoh)" stroke="#5b636b" strokeWidth="1" />
      <g stroke="#6d757e" strokeWidth="1">{[112, 120, 128, 136, 144, 152, 160, 168].map((y) => <line key={y} x1="6" y1={y} x2="24" y2={y} />)}</g>
      <path d="M26 150 L58 146 Q62 146 60 152 L30 158 Z" fill="#f4f8ff" stroke="#5b636b" strokeWidth="1" />
      <path d="M0 180 H54 Q60 180 60 186 V196 H0 Z" fill="url(#tm-cromo)" stroke="#5b636b" strokeWidth="1" />
      {/* guardabarros delantero */}
      <path d="M44 204 Q48 168 78 166 Q108 168 112 204" fill="#1d2124" />
      {/* tanque cromado con sus abrazaderas */}
      <rect x="120" y="176" width="74" height="26" rx="12" fill="url(#tm-cromo)" stroke="#6d757e" strokeWidth="1" />
      <rect x="132" y="175" width="5" height="28" fill="#4a5158" /><rect x="176" y="175" width="5" height="28" fill="#4a5158" />
      {/* tubos de escape dobles */}
      <rect x="198" y="0" width="8" height="160" fill="url(#tm-cromoh)" stroke="#6d757e" strokeWidth=".8" />
      <rect x="208" y="4" width="7" height="156" fill="url(#tm-cromoh)" stroke="#6d757e" strokeWidth=".8" />
    </svg>
  );
}

export function Tractomula({ ayudante = false, children }: { ayudante?: boolean; children: ReactNode }) {
  /* Las ruedas se miden desde la cabina: en el lado ayudante, desde la derecha. */
  const en = (x: number) => (ayudante ? { right: `${x}%`, transform: "translateX(50%)" } : { left: `${x}%` });
  return (
    <div className={"tm" + (ayudante ? " inv" : "")}>
      <div className="tm-fila">
        <Cabina espejo={ayudante} />
        <div className="tm-remolque"><i className="tm-luces" /><i className="tm-cinta" />{children}</div>
      </div>
      <div className="tm-piso" aria-hidden="true">
        <div className="tm-piso-cab"><span className="tm-r" style={en(26)}>{RUEDA}</span></div>
        <div className="tm-piso-rem">
          <i className="tm-chasis" /><i className="tm-pata" /><i className="tm-guarda" /><i className="tm-flap a" /><i className="tm-flap b" />
          {[2.5, 8].map((x) => <span key={"t" + x} className="tm-r" style={en(x)}>{RUEDA}</span>)}
          {[83, 88.5, 94].map((x) => <span key={"r" + x} className="tm-r" style={en(x)}>{RUEDA}</span>)}
        </div>
      </div>
    </div>
  );
}
