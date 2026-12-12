/* =====================================================================
   LA ESCENA 3D DE LA BODEGA (Three.js), sin React.

   La pantalla (Bodega3D.tsx) le dice QUÉ pintar —en qué modo, qué módulo
   está escogido, qué se busca— y la escena se encarga del CÓMO: el piso del
   plano, las estibas apiladas sobre cada posición, los rótulos, la cámara.

   ES A PISO, NO ESTANTERÍA: cada posición del plano es un arrume de estibas
   de hasta su altura máxima (4, 3,5 en lata, 2 en PET). Lo contado se reparte
   sobre las posiciones del módulo en la proporción del maestro: si el maestro
   dice 176 y hay 88, se ve medio módulo lleno. Lo que pasa de la capacidad
   se ve arrumado en el pasillo, delante del módulo, que es donde de verdad queda.

   SE PINTA SOLO CUANDO ALGO CAMBIA (cámara, modo, selección): una escena
   quieta no gasta batería en el celular de quien está en la bodega.
   ===================================================================== */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Plano, ModuloPlano, DatoModulo, Celda, MaterialEnModulo } from "@/modulos/inventario/bodega3d/tipos";
import { llave, llaveDe } from "@/modulos/inventario/bodega3d/tipos";
import { COLOR_FRANJA, COLOR_SOBRE, colorConteo, colorMixeo, colorOcupacion, colorSku } from "./colores";

export type Modo = "ocupacion" | "producto" | "mixeo" | "fefo" | "conteo" | "novedades";
/** CÓMO ENCUADRAR LO ESCOGIDO (una calle, un SKU, un módulo): desde arriba, en tres cuartos, de frente o de lado. */
export type Encuadre = "arriba" | "tres4" | "frente" | "lado";
export type Vista = "aerea" | "plano" | "recorrido";

const OJOS = 1.65;               // la altura de la vista al caminar
const PASO = 4.2;                // metros por segundo caminando (el doble con Shift)
const GIRO = 1.7;                // radianes por segundo girando con las flechas

const ALTO_ESTIBA = 1.15;        // metros de una estiba cargada (base de madera + carga)
const ALTO_BASE = 0.14;          // la estiba de madera
const HUECO = 0.06;              // entre estibas apiladas
const MARGEN = 0.12;             // entre arrumes vecinos

/** Lo que la escena necesita saber de cada módulo del plano para pintarlo. */
export type Pintura = {
  modo: Modo;
  datos: Record<string, DatoModulo>;
  /** SKU buscado: lo demás se apaga. */
  sku: string | null;
  /** Módulos resaltados (búsqueda por módulo o «pasados»). */
  resaltar: Set<string> | null;
  /** Solo una calle (A, B, C, D, E, EST, P): lo demás se apaga. */
  calle?: string | null;
};

type Arrume = { mod: number; x: number; z: number; w: number; d: number; n: number; colores: string[]; sobra: boolean };

export class Escena {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private plano: Plano;
  private cont: HTMLElement;
  private movil: boolean;
  private quieto: boolean;
  private estibas: THREE.InstancedMesh | null = null;
  private bases: THREE.InstancedMesh | null = null;
  private golpes: THREE.InstancedMesh;           // una caja invisible por módulo, para tocarlo
  private marco: THREE.LineSegments;             // el contorno ámbar del módulo escogido
  private hover: THREE.LineSegments;
  private rotulos = new THREE.Group();
  private cajasMod: THREE.Box3[] = [];
  private altoMod: number[] = [];
  private pendiente = true;
  private raf = 0;
  private vuelo: { t0: number; dur: number; p0: THREE.Vector3; p1: THREE.Vector3; o0: THREE.Vector3; o1: THREE.Vector3 } | null = null;
  private crecer: { t0: number; dur: number; base: THREE.Matrix4[] ; alto: number[]; dist: number[] } | null = null;
  private centro = new THREE.Vector3();
  private radio = 100;
  private ray = new THREE.Raycaster();
  private ptr = new THREE.Vector2();
  private abajo: { x: number; y: number } | null = null;
  private obs: ResizeObserver;
  alTocar: (id: string | null) => void = () => {};
  alPasar: (id: string | null, x: number, y: number) => void = () => {};
  /** Dónde va quien camina (x, z en metros) y hacia dónde mira; lo usa el minimapa. */
  alPosicion: ((x: number, z: number, rumbo: number) => void) | null = null;

  /* ---- EL RECORRIDO (como Street View): a la altura de los ojos, se arrastra para mirar y se toca el piso para ir. */
  private paseo = false;
  private yaw = 0;
  private pitch = -0.06;
  private pos = new THREE.Vector3();
  private teclas = new Set<string>();
  private mandoUI = { av: 0, gi: 0, la: 0 };
  private andar: { t0: number; dur: number; p0: THREE.Vector3; p1: THREE.Vector3; y0?: number; y1?: number; c0?: number; c1?: number; salto: boolean } | null = null;
  private escogido = -1;
  /** Hasta cuántos metros delante de su frente llegan las estibas de más de cada módulo (para no pararse encima). */
  private sobraHasta = new Map<number, number>();
  private ultima: Pintura | null = null;
  /** LA VUELTA AUTOMÁTICA: la cámara gira sola alrededor de lo escogido, a la velocidad que se elija (vueltas por minuto). */
  private giro: { vpm: number } | null = null;
  alGiro: ((girando: boolean) => void) | null = null;
  private entrada: { t0: number; dur: number; p0: THREE.Vector3; q0: THREE.Quaternion } | null = null;
  private arrastre: { x: number; y: number; yaw: number; pitch: number } | null = null;
  private aro: THREE.Group;
  private tPrev = performance.now();
  private limite = new THREE.Box3();

  constructor(cont: HTMLElement, plano: Plano, op: { movil: boolean; quieto: boolean }) {
    this.cont = cont; this.plano = plano; this.movil = op.movil; this.quieto = op.quieto;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.movil ? 1.75 : 2));
    this.renderer.setSize(cont.clientWidth, cont.clientHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = !this.movil;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    cont.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color("#eef1f4");
    this.camera = new THREE.PerspectiveCamera(38, cont.clientWidth / Math.max(1, cont.clientHeight), 0.5, 2500);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 900;
    this.controls.screenSpacePanning = false;
    this.controls.addEventListener("change", () => this.pedir());
    /* Si la persona toma la cámara (arrastra, rueda), la vuelta automática para. */
    this.controls.addEventListener("start", () => { if (this.giro) this.girar(null) });

    /* LOS LÍMITES DE LO QUE IMPORTA (módulos y patios), no del dibujo entero: el Excel tiene cosas sueltas lejos. */
    const caja = new THREE.Box3();
    for (const m of plano.modulos) for (const c of m.celdas) caja.expandByPoint(new THREE.Vector3(c[0], 0, c[1])).expandByPoint(new THREE.Vector3(c[0] + c[2], 0, c[1] + c[3]));
    for (const g of plano.grupos) for (const c of g.celdas) caja.expandByPoint(new THREE.Vector3(c[0], 0, c[1])).expandByPoint(new THREE.Vector3(c[0] + c[2], 0, c[1] + c[3]));
    caja.getCenter(this.centro);
    const tam = caja.getSize(new THREE.Vector3());
    this.radio = Math.max(tam.x, tam.z) / 2;
    this.scene.fog = new THREE.Fog("#eef1f4", this.radio * 3.2, this.radio * 7);

    this.luces(caja);
    this.piso();
    this.textos();
    for (const m of plano.modulos) {
      const b = new THREE.Box3();
      for (const c of m.celdas) b.expandByPoint(new THREE.Vector3(c[0], 0, c[1])).expandByPoint(new THREE.Vector3(c[0] + c[2], 0, c[1] + c[3]));
      this.cajasMod.push(b);
      this.altoMod.push(Math.max(...m.celdas.map((c) => Math.ceil(c[4]))));
    }
    /* Las cajas para tocar: invisibles, del tamaño del módulo y de su altura máxima. */
    this.golpes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }), plano.modulos.length);
    const mt = new THREE.Matrix4();
    plano.modulos.forEach((_, i) => {
      const b = this.cajasMod[i], s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
      const h = this.altoMod[i] * (ALTO_ESTIBA + HUECO);
      mt.compose(new THREE.Vector3(c.x, h / 2, c.z), new THREE.Quaternion(), new THREE.Vector3(s.x + 0.6, h, s.z + 0.6));
      this.golpes.setMatrixAt(i, mt);
    });
    this.scene.add(this.golpes);
    this.marco = this.contorno("#f2a900", 3);
    this.hover = this.contorno("#1f1f1f", 1);
    this.scene.add(this.marco, this.hover, this.rotulos);

    /* El aro del piso: dónde se va a parar quien camina si toca ahí (como el óvalo de Street View). */
    this.aro = new THREE.Group();
    const anillo = new THREE.Mesh(new THREE.RingGeometry(0.48, 0.62, 48), new THREE.MeshBasicMaterial({ color: "#f2a900", transparent: true, opacity: 0.95, depthWrite: false }));
    const centroAro = new THREE.Mesh(new THREE.CircleGeometry(0.48, 48), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.35, depthWrite: false }));
    for (const m of [anillo, centroAro]) { m.rotation.x = -Math.PI / 2; m.renderOrder = 6; this.aro.add(m) }
    this.aro.position.y = 0.05;
    this.aro.visible = false;
    this.scene.add(this.aro);
    this.limite.copy(caja).expandByScalar(6);

    this.vista("aerea", true);
    if (!this.quieto) {
      /* La entrada: la cámara baja desde arriba hasta la vista aérea. */
      const p1 = this.camera.position.clone(), o1 = this.controls.target.clone();
      this.camera.position.set(this.centro.x, this.radio * 3.4, this.centro.z + this.radio * 0.2);
      this.volar(p1, o1, 1500);
    }

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", this.onDown);
    el.addEventListener("pointerup", this.onUp);
    el.addEventListener("pointermove", this.onMove);
    el.addEventListener("pointerleave", this.onLeave);
    el.addEventListener("wheel", this.onWheel, { passive: false });
    this.obs = new ResizeObserver(() => this.medir());
    this.obs.observe(cont);
    this.loop();
  }

  /* ------------------------------------------------------------------ armado fijo */
  private luces(caja: THREE.Box3) {
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#8d9aa8", 1.7));
    const sol = new THREE.DirectionalLight("#fff6e8", 2.4);
    sol.position.set(this.centro.x - this.radio * 0.6, this.radio * 1.4, this.centro.z + this.radio * 0.9);
    sol.target.position.copy(this.centro);
    if (!this.movil) {
      sol.castShadow = true;
      sol.shadow.mapSize.set(4096, 4096);
      const s = caja.getSize(new THREE.Vector3());
      const r = Math.max(s.x, s.z) * 0.62;
      Object.assign(sol.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: this.radio * 5 });
      sol.shadow.bias = -0.0004;
      sol.shadow.normalBias = 0.6;
    }
    this.scene.add(sol, sol.target);
    const relleno = new THREE.DirectionalLight("#dfe8ff", 0.55);
    relleno.position.set(this.centro.x + this.radio, this.radio * 0.6, this.centro.z - this.radio);
    this.scene.add(relleno);
  }

  /** El piso pintado del plano, tal como está en el Excel (un poco suavizado). */
  private piso() {
    const suelo = new THREE.Mesh(new THREE.PlaneGeometry(this.radio * 14, this.radio * 14), new THREE.MeshStandardMaterial({ color: "#e3e7ec", roughness: 1 }));
    suelo.rotation.x = -Math.PI / 2;
    suelo.position.set(this.centro.x, -0.03, this.centro.z);
    suelo.receiveShadow = true;
    this.scene.add(suelo);
    const p = this.plano.piso;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 }), p.length);
    const m = new THREE.Matrix4(), c = new THREE.Color(), gris = new THREE.Color("#d5d9de");
    p.forEach(([x, z, w, d, col], i) => {
      const hex = col.toUpperCase();
      /* Lo rojo del plano (bahías, líneas) se levanta como un bordillo; el resto es pintura en el piso. */
      /* Solo lo delgado es bordillo (líneas, marcos de bahía); un bloque rojo grande es una zona pintada. */
      const linea = Math.min(w, d) < 1.6;
      const alto = linea && hex === "C00000" ? 0.32 : linea && hex === "FF0000" ? 0.12 : 0.02;
      m.compose(new THREE.Vector3(x + w / 2, alto / 2, z + d / 2), new THREE.Quaternion(), new THREE.Vector3(w, alto, d));
      mesh.setMatrixAt(i, m);
      c.set(`#${hex}`);
      if (hex === "FFFFFF") c.set("#f4f6f8");
      else if (hex === "D9D9D9" || hex === "BFBFBF" || hex === "A6A6A6" || hex === "F2F2F2") c.lerp(gris, 0.35);
      else if (!linea || (hex !== "C00000" && hex !== "FF0000")) c.lerp(new THREE.Color("#ffffff"), linea ? 0.28 : 0.5);
      mesh.setColorAt(i, c);
    });
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  /** Los textos del plano, pintados en el piso como en un plano de verdad. */
  private textos() {
    /* LOS NOMBRES CENTRADOS: si el texto cae dentro de un recuadro del plano (una bahía, un cuarto), va al centro del
       recuadro y del tamaño que le quepa; si no, centrado sobre su celda. Nunca montado en el borde. */
    const recuadros = this.plano.piso.filter(([, , w, d]) => w > 2 && d > 2 && w * d < 900);
    const lineas = this.plano.piso.filter(([, , w, d, c]) => Math.min(w, d) < 1.6 && /^(C00000|FF0000|FFC000|FFCC00)$/i.test(c));
    for (const [x, z, t] of this.plano.textos) {
      const s = this.letrero(t.toUpperCase(), { fondo: null, tinta: "#3d4651", alto: 64 });
      const px = x + 0.6, pz = z + 0.5;
      let caja: [number, number, number, number] | null = null;
      for (const [rx, rz, w, d] of recuadros)
        if (px >= rx && px <= rx + w && pz >= rz && pz <= rz + d && (!caja || w * d < caja[2] * caja[3])) caja = [rx, rz, w, d];
      /* Un marco hecho de líneas (como las bahías): se busca la línea más cercana a cada lado del texto. */
      if (!caja) {
        let iz = -Infinity, de = Infinity, ar = -Infinity, ab = Infinity;
        for (const [rx, rz, w, d] of lineas) {
          if (pz >= rz && pz <= rz + d) { if (rx + w <= px) iz = Math.max(iz, rx + w); if (rx >= px) de = Math.min(de, rx) }
          if (px >= rx && px <= rx + w) { if (rz + d <= pz) ar = Math.max(ar, rz + d); if (rz >= pz) ab = Math.min(ab, rz) }
        }
        if (de - iz < 40 && ab - ar < 25 && isFinite(iz + de + ar + ab)) caja = [iz, ar, de - iz, ab - ar];
      }
      const largo = s.w / 64;                                      // metros por cada metro de letra
      let alto = 1.5, cx = px + (largo * alto) / 2, cz = pz + 0.3;
      if (caja) {
        alto = Math.min(1.8, (caja[2] * 0.82) / largo, caja[3] * 0.55);
        cx = caja[0] + caja[2] / 2; cz = caja[1] + caja[3] / 2;
      }
      const k = alto / 64;
      const g = new THREE.Mesh(new THREE.PlaneGeometry(s.w * k, s.h * k), new THREE.MeshBasicMaterial({ map: s.tex, transparent: true, depthWrite: false }));
      g.rotation.x = -Math.PI / 2;
      g.position.set(cx, 0.06, cz);
      g.renderOrder = 1;
      this.scene.add(g);
    }
  }

  private letrero(texto: string, o: { fondo: string | null; tinta: string; alto: number; linea?: string }) {
    const cv = document.createElement("canvas");
    const ctx = cv.getContext("2d")!;
    const f = `800 ${o.alto}px Archivo, "Arial Narrow", Arial, sans-serif`;
    ctx.font = f;
    const pad = o.fondo ? o.alto * 0.35 : 4;
    const w = Math.ceil(ctx.measureText(texto).width + pad * 2), h = Math.ceil(o.alto * (o.fondo ? 1.45 : 1.2));
    cv.width = w; cv.height = h;
    ctx.font = f;
    if (o.fondo) { ctx.fillStyle = o.fondo; ctx.fillRect(0, 0, w, h) }
    if (o.linea) { ctx.fillStyle = o.linea; ctx.fillRect(0, h - Math.max(4, o.alto * 0.1), w, Math.max(4, o.alto * 0.1)) }
    ctx.fillStyle = o.tinta;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(texto, w / 2, h / 2 + (o.fondo ? -o.alto * 0.04 : 0));
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return { tex, w, h };
  }

  /** La tarjeta de un módulo destacado: blanca, con raya ámbar a la izquierda, el módulo en negrita,
      lo que hay en gris oscuro, sombra suave y una punta que señala el arrume. Se dibuja al doble para que se vea nítida. */
  private tarjeta(id: string, dato: string | null) {
    const k = 2, fId = `800 ${26 * k}px Archivo, "Arial Narrow", Arial, sans-serif`, fDato = `700 ${21 * k}px Archivo, "Arial Narrow", Arial, sans-serif`;
    const cv = document.createElement("canvas");
    const ctx = cv.getContext("2d")!;
    ctx.font = fId; const wId = ctx.measureText(id).width;
    ctx.font = fDato; const wDato = dato ? ctx.measureText(dato).width : 0;
    const somb = 8 * k, barra = 5 * k, padX = 11 * k, gap = 9 * k, alto = 38 * k, punta = 9 * k;
    const ancho = barra + padX + wId + (dato ? gap * 2 + 1 * k + wDato : 0) + padX;
    const w = Math.ceil(ancho + somb * 2), h = Math.ceil(alto + punta + somb * 2);
    cv.width = w; cv.height = h;
    const x0 = somb, y0 = somb;
    /* Tarjeta y punta con sombra. */
    ctx.save();
    ctx.shadowColor = "rgba(20,20,20,.28)"; ctx.shadowBlur = 7 * k; ctx.shadowOffsetY = 2 * k;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(x0, y0); ctx.lineTo(x0 + ancho, y0); ctx.lineTo(x0 + ancho, y0 + alto);
    ctx.lineTo(w / 2 + punta, y0 + alto); ctx.lineTo(w / 2, y0 + alto + punta); ctx.lineTo(w / 2 - punta, y0 + alto);
    ctx.lineTo(x0, y0 + alto); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#f2a900"; ctx.fillRect(x0, y0, barra, alto);
    ctx.textBaseline = "middle";
    let x = x0 + barra + padX;
    ctx.font = fId; ctx.fillStyle = "#141414"; ctx.fillText(id, x, y0 + alto / 2 + 1 * k);
    if (dato) {
      x += wId + gap;
      ctx.fillStyle = "#e3e5e8"; ctx.fillRect(x, y0 + alto * 0.26, 1 * k, alto * 0.48);
      x += 1 * k + gap;
      ctx.font = fDato; ctx.fillStyle = "#4a4f57"; ctx.fillText(dato, x, y0 + alto / 2 + 1 * k);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    /* La punta queda en el borde de abajo de la textura (menos la sombra): se corrige con center.y. */
    return { tex, w, h, base: somb / h };
  }

  private contorno(color: string, ancho: number) {
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color, linewidth: ancho, transparent: true, opacity: 0.95 }));
    l.visible = false;
    l.renderOrder = 5;
    return l;
  }

  /* ------------------------------------------------------------------ lo que cambia: las estibas */
  pintar(p: Pintura) {
    this.ultima = p;
    const arrumes: Arrume[] = [];
    this.plano.modulos.forEach((m, i) => arrumes.push(...this.arrumesDe(m, i, p)));
    const total = arrumes.reduce((s, a) => s + a.n, 0);
    for (const x of [this.estibas, this.bases]) if (x) { this.scene.remove(x); x.geometry.dispose(); (x.material as THREE.Material).dispose() }
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.58, metalness: 0.03 }), Math.max(1, total));
    const bases = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: "#9c7a4f", roughness: 0.9 }), Math.max(1, total));
    mesh.count = total; bases.count = total;
    mesh.castShadow = bases.castShadow = !this.movil;
    mesh.receiveShadow = !this.movil;
    const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    const base: THREE.Matrix4[] = [], alto: number[] = [], dist: number[] = [];
    const carga = ALTO_ESTIBA - ALTO_BASE;
    let k = 0;
    for (const a of arrumes) {
      for (let j = 0; j < a.n; j++) {
        const y0 = j * (ALTO_ESTIBA + HUECO) + 0.02;
        /* La carga un pelo más angosta que la estiba, como en el piso. */
        mt.compose(new THREE.Vector3(a.x, y0 + ALTO_BASE + carga / 2, a.z), q, new THREE.Vector3(a.w * 0.97, carga, a.d * 0.97));
        mesh.setMatrixAt(k, mt);
        if (this.crecerAhora) { base.push(mt.clone()); alto.push(y0 + ALTO_BASE + carga / 2); dist.push(Math.hypot(a.x - this.centro.x, a.z - this.centro.z)) }
        mt.compose(new THREE.Vector3(a.x, y0 + ALTO_BASE / 2, a.z), q, new THREE.Vector3(a.w, ALTO_BASE, a.d));
        bases.setMatrixAt(k, mt);
        if (this.crecerAhora) base.push(mt.clone());
        /* Un leve cambio de tono por estiba: una pared de cajas idénticas se ve de plástico. */
        c.set(a.colores[j] ?? a.colores[a.colores.length - 1] ?? "#adb5bd");
        const v = ((k * 2654435761) >>> 0) % 1000 / 1000;
        c.offsetHSL(0, 0, (v - 0.5) * 0.05);
        mesh.setColorAt(k, c);
        k++;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    bases.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.estibas = mesh; this.bases = bases;
    this.scene.add(mesh, bases);
    this.rotular(p);
    if (this.crecerAhora) { this.crecer = { t0: performance.now(), dur: 1400, base, alto, dist }; this.crecerAhora = false }
    this.pedir();
  }
  /** Solo la primera vez: las estibas suben desde el piso. */
  private crecerAhora = true;

  /** LOS DOS LADOS DE UN MÓDULO EN EL PISO. Parado en el pasillo de la calle mirando el módulo, la mitad de las
      filas a la mano derecha es el _DER y la otra el _IZQ. También dice en qué orden se llenan las posiciones:
      del fondo hacia el pasillo. Si la calle no tiene un pasillo claro (la P), se mira desde el frente de abajo. */
  private mitadesCache = new Map<number, { IZQ: Celda[]; DER: Celda[]; orden: (a: Celda, b: Celda) => number }>();
  private mitades(i: number) {
    const ya = this.mitadesCache.get(i);
    if (ya) return ya;
    const m = this.plano.modulos[i], b = this.cajasMod[i], c = b.getCenter(new THREE.Vector3());
    const px = this.pasilloX(m.calle);
    let IZQ: Celda[], DER: Celda[], orden: (a: Celda, b: Celda) => number;
    if (px != null) {
      /* Pasillo a lo largo (en z): las filas van en x; los lados se parten en z. */
      const izquierdaDelPasillo = c.x < px;
      const filas = [...new Set(m.celdas.map((x) => +(x[1] + x[3] / 2).toFixed(2)))].sort((a, b) => a - b);
      const corte = filas[Math.floor(filas.length / 2) - 1] ?? -Infinity;   // las de z ≤ corte son la mitad de z menor
      const zMenor = m.celdas.filter((x) => +(x[1] + x[3] / 2).toFixed(2) <= corte), zMayor = m.celdas.filter((x) => +(x[1] + x[3] / 2).toFixed(2) > corte);
      /* Mirando hacia −x (módulo a la izquierda del pasillo), la derecha es z menor; mirando hacia +x, z mayor. */
      if (izquierdaDelPasillo) { DER = zMenor; IZQ = zMayor } else { DER = zMayor; IZQ = zMenor }
      orden = izquierdaDelPasillo ? (a, b) => a[0] - b[0] || a[1] - b[1] : (a, b) => b[0] - a[0] || a[1] - b[1];
    } else {
      const cols = [...new Set(m.celdas.map((x) => +(x[0] + x[2] / 2).toFixed(2)))].sort((a, b) => a - b);
      const corte = cols[Math.floor(cols.length / 2) - 1] ?? -Infinity;
      IZQ = m.celdas.filter((x) => +(x[0] + x[2] / 2).toFixed(2) <= corte); DER = m.celdas.filter((x) => +(x[0] + x[2] / 2).toFixed(2) > corte);
      orden = (a, b) => a[1] - b[1] || a[0] - b[0];
    }
    const r = { IZQ, DER, orden };
    this.mitadesCache.set(i, r);
    return r;
  }
  /** La x del pasillo de una calle (el hueco entre sus dos columnas), o null si no tiene uno claro. */
  private pasillos = new Map<string, number | null>();
  private pasilloX(calle: string) {
    if (this.pasillos.has(calle)) return this.pasillos.get(calle)!;
    const iv = this.plano.modulos.map((m, i) => (m.calle === calle && !m.mod ? [this.cajasMod[i].min.x, this.cajasMod[i].max.x] : null)).filter((x): x is number[] => !!x).sort((a, b) => a[0] - b[0]);
    let r: number | null = null;
    if (iv.length >= 2) {
      let fin = iv[0][1], best: [number, number] | null = null;
      for (const [a, b] of iv.slice(1)) { if (a > fin + 0.3 && (!best || a - fin > best[1] - best[0])) best = [fin, a]; fin = Math.max(fin, b) }
      if (best && best[1] - best[0] >= 1.5 && best[1] - best[0] <= 25) r = (best[0] + best[1]) / 2;
    }
    this.pasillos.set(calle, r);
    return r;
  }

  /** De qué color va cada estiba de un grupo (el módulo entero o un lado): por material, en orden FEFO. */
  private coloresDe(mats: MaterialEnModulo[], tot: number, p: Pintura, ratio: number | null, d: DatoModulo | undefined) {
    const colores: string[] = [];
    const suma = mats.reduce((s, x) => s + Math.max(0, x.estibas), 0) || 1;
    const skus = mats.filter((x) => x.estibas > 0).length;
    for (const x of mats) {
      const cuantas = Math.max(0, Math.round((Math.max(0, x.estibas) / suma) * tot));
      let col = "#adb5bd";
      if (p.modo === "producto") col = colorSku(x.sku);
      else if (p.modo === "mixeo") col = colorMixeo(skus);
      else if (p.modo === "fefo") col = COLOR_FRANJA[x.franja] ?? "#adb5bd";
      else if (p.modo === "novedades") col = x.averia ? "#e03131" : x.pnc ? "#7048e8" : "#d0d5db";
      else if (p.modo === "ocupacion") col = colorOcupacion(ratio);
      else if (p.modo === "conteo") col = colorConteo(d?.dias ?? null);
      if (p.sku && x.sku !== p.sku) col = "#e2e5e9";
      for (let j = 0; j < cuantas; j++) colores.push(col);
    }
    while (colores.length < tot) colores.push(colores[colores.length - 1] ?? (p.modo === "ocupacion" ? colorOcupacion(ratio) : p.modo === "mixeo" ? colorMixeo(skus) : "#adb5bd"));
    return colores.slice(0, tot);
  }

  private arrumesDe(m: ModuloPlano, i: number, p: Pintura): Arrume[] {
    const k = llaveDe(m);
    const d = k ? p.datos[k] : undefined;
    /* FILTRO POR CALLE: lo de las otras calles no se pinta (queda el piso); dentro de la calle, lo que no es el SKU se apaga. */
    if (p.calle && m.calle !== p.calle) return [];
    const est = d?.estibas ?? 0;
    if (est <= 0) return [];
    const apagado = (p.sku != null && !(d?.materiales.some((x) => x.sku === p.sku))) || (p.resaltar != null && !p.resaltar.has(m.id));

    /* CADA LADO EN SU MITAD: lo del _DER en las filas de la derecha y lo del _IZQ en las de la izquierda, cada uno
       con lo suyo. Así se ve si un lado está puro (un solo SKU) y el otro mixeado. Sin lados en el maestro, el módulo entero. */
    const mi = this.mitades(i);
    const izq = d?.lados?.find((x) => x.lado === "IZQ"), der = d?.lados?.find((x) => x.lado === "DER");
    const capPlano = m.celdas.reduce((s, c) => s + c[4], 0);
    /* En una zona de sobreocupación cabe lo que dicen sus posiciones del plano, no una capacidad del maestro. */
    const capMod = m.sobre ? capPlano : d?.capacidad && d.capacidad > 0 ? d.capacidad : null;
    type Grupo = { celdas: Celda[]; est: number; cap: number; mats: MaterialEnModulo[]; ratio: number | null };
    const grupo = (celdas: Celda[], e: number, capLado: number | null, mats: MaterialEnModulo[]): Grupo => {
      const capP = celdas.reduce((s, c) => s + c[4], 0);
      /* Sin capacidad del lado en el maestro, la del módulo repartida por posiciones del plano. */
      const cap = capLado && capLado > 0 ? capLado : capMod ? (capMod * capP) / (capPlano || 1) : capP;
      return { celdas, est: e, cap, mats, ratio: capLado || capMod ? e / cap : null };
    };
    const grupos: Grupo[] = !m.sobre && izq && der && mi.IZQ.length && mi.DER.length && izq.estibas + der.estibas > 0
      ? [grupo(mi.IZQ, izq.estibas, izq.capacidad, izq.materiales), grupo(mi.DER, der.estibas, der.capacidad, der.materiales)]
      : [grupo(m.celdas, est, capMod, d?.materiales ?? [])];

    const out: Arrume[] = [];
    const sobraCols: string[] = [];
    for (const g of grupos) {
      if (g.est <= 0) continue;
      const capP = g.celdas.reduce((s, c) => s + c[4], 0);
      /* EN LA PROPORCIÓN DEL MAESTRO sobre las posiciones del plano. */
      let n = Math.round((Math.min(g.est, g.cap) / g.cap) * capP);
      if (n === 0) n = 1;
      const sobra = g.est > g.cap ? Math.max(1, Math.round(((g.est - g.cap) / g.cap) * capP)) : 0;
      const colores = this.coloresDe(g.mats, n + sobra, p, g.ratio, d);
      if (m.sobre && p.modo === "ocupacion") colores.fill(COLOR_SOBRE, 0, n);
      if (apagado) colores.fill("#e2e5e9");
      /* LAS POSICIONES, de la del fondo hacia el pasillo. */
      const celdas = [...g.celdas].sort(mi.orden);
      let quedan = n, ci = 0;
      for (let idx = 0; idx < celdas.length && quedan > 0; idx++) {
        const [x, z, w, dd, h] = celdas[idx];
        const max = h % 1 ? (idx % 2 ? Math.floor(h) : Math.ceil(h)) : h;
        const pone = Math.min(max, quedan);
        out.push({ mod: i, x: x + w / 2, z: z + dd / 2, w: w - MARGEN * 2, d: dd - MARGEN * 2, n: pone, colores: colores.slice(ci, ci + pone), sobra: false });
        ci += pone; quedan -= pone;
      }
      sobraCols.push(...colores.slice(n));
    }
    /* LO QUE PASA DE LA CAPACIDAD, arrumado en el pasillo delante del módulo (en rojo en Ocupación). */
    const sobra = sobraCols.length;
    this.sobraHasta.delete(i);
    if (sobra > 0) {
      const b = this.cajasMod[i];
      /* En el hueco de abajo del módulo (z mayor), no en el pasillo de la calle: ahí taparía el paso y la vista. */
      const fila = m.celdas.filter((c) => Math.abs(c[1] + c[3] - b.max.z) < 0.05);
      const alto = this.altoMod[i];
      let r = sobra, j = 0, ci = 0;
      while (r > 0 && fila.length) {
        const c = fila[j % fila.length];
        const capa = Math.floor(j / fila.length);
        const pone = Math.min(alto, r);
        const cols = sobraCols.slice(ci, ci + pone).map((x) => (p.modo === "ocupacion" ? "#e03131" : x));
        const x = c[0] + c[2] / 2, z = b.max.z + 0.35 + c[3] / 2 + capa * (c[3] + 0.2);
        out.push({ mod: i, x, z, w: c[2] - MARGEN * 2, d: c[3] - MARGEN * 2, n: pone, colores: cols, sobra: true });
        this.sobraHasta.set(i, Math.max(this.sobraHasta.get(i) ?? 0, 0.35 + c[3] * (capa + 1) + capa * 0.2));
        ci += pone; r -= pone; j++;
        if (j + 1 >= fila.length) break;
      }
    }
    return out;
  }

  private rotular(p: Pintura) {
    for (const s of [...this.rotulos.children]) { this.rotulos.remove(s); const sp = s as THREE.Sprite; sp.material.map?.dispose(); sp.material.dispose() }
    this.plano.modulos.forEach((m, i) => {
      const k = llaveDe(m);
      const d = k ? p.datos[k] : undefined;
      if (p.calle && m.calle !== p.calle) return;
      const apagado = (p.sku != null && !(d?.materiales.some((x) => x.sku === p.sku))) || (p.resaltar != null && !p.resaltar.has(m.id));
      /* CON UN FILTRO (SKU o resaltados), los módulos que sí cumplen llevan un letrero grande que se lee a
         cualquier distancia y por encima de los arrumes, con lo que hay del SKU: así se distingue A10 de A26. */
      const destaca = !apagado && (p.sku != null || p.resaltar != null);
      const est = p.sku != null ? (d?.materiales ?? []).filter((x) => x.sku === p.sku).reduce((t, x) => t + x.estibas, 0) : 0;
      const s = destaca
        ? this.tarjeta(m.id, p.sku != null ? `${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(est)} est.` : null)
        : this.letrero(m.id, { fondo: apagado ? "#f1f3f5" : "#ffffff", tinta: apagado ? "#adb5bd" : "#141414", alto: 56, linea: apagado ? undefined : "#f2a900" });
      /* toneMapped:false: si no, el blanco del letrero sale gris. */
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: s.tex, depthTest: !destaca, transparent: true, sizeAttenuation: !destaca, toneMapped: false }));
      /* Tamaño fijo en pantalla (≈ 24 px de alto) para los destacados, con la punta sobre el módulo; en metros para los demás. */
      const alto = destaca ? 0.036 : 1.05;
      sp.scale.set((s.w / s.h) * alto, alto, 1);
      if (destaca) { sp.center.set(0.5, (s as { base?: number }).base ?? 0); sp.userData.tarjeta = s.w / s.h }
      const b = this.cajasMod[i], c = b.getCenter(new THREE.Vector3());
      sp.position.set(c.x, this.altoMod[i] * (ALTO_ESTIBA + HUECO) + (destaca ? 0.4 : 1.6), c.z);
      sp.renderOrder = destaca ? 20 : 10;
      this.rotulos.add(sp);
    });
    this.escalarTarjetas();
  }

  /** Las tarjetas de tamaño fijo dependen del ángulo de la cámara: al caminar (lente más abierto) se agrandan
      para que se vean igual que desde arriba. */
  private escalarTarjetas() {
    const k = Math.tan((this.camera.fov * Math.PI) / 360) / Math.tan((38 * Math.PI) / 360);
    for (const o of this.rotulos.children) {
      const a = o.userData.tarjeta as number | undefined;
      if (a) o.scale.set(a * 0.036 * k, 0.036 * k, 1);
    }
  }

  /* ------------------------------------------------------------------ selección y cámara */
  escoger(id: string | null, volar = true) {
    const i = id ? this.plano.modulos.findIndex((m) => m.id === id) : -1;
    this.escogido = i;
    if (i < 0) { this.marco.visible = false; this.pedir(); return }
    this.ponerContorno(this.marco, i, 0.5);
    if (volar && this.paseo) { this.irAlFrente(i); this.pedir(); return }
    if (volar) {
      const b = this.cajasMod[i], c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
      const lejos = Math.max(18, Math.max(s.x, s.z) * 1.9);
      const dir = this.camera.position.clone().sub(this.controls.target).setY(0).normalize();
      if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
      const p1 = c.clone().add(dir.multiplyScalar(lejos)).setY(lejos * 0.75);
      this.volar(p1, c.clone().setY(1.5), 900);
    }
    this.pedir();
  }

  private ponerContorno(l: THREE.LineSegments, i: number, pad: number) {
    const b = this.cajasMod[i], c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    /* Caminando, el contorno va pintado en el piso: una caja de líneas alrededor tapa la vista de cerca. */
    const h = this.paseo ? 0.1 : this.altoMod[i] * (ALTO_ESTIBA + HUECO) + 0.3;
    l.position.set(c.x, this.paseo ? 0.06 : h / 2, c.z);
    l.scale.set(s.x + pad * 2, h, s.z + pad * 2);
    l.visible = true;
  }

  /** Llevar la cámara a una calle: desde arriba la encuadra; caminando, va al primer módulo de la calle. */
  enfocarCalle(calle: string) {
    const idx = this.plano.modulos.map((m, i) => ({ m, i })).filter((x) => x.m.calle === calle).sort((a, b) => (a.m.mod ? 1 : 0) - (b.m.mod ? 1 : 0) || a.m.num - b.m.num);
    if (!idx.length) return;
    if (this.paseo) {
      const e = this.ultima?.sku || this.ultima?.resaltar ? null : this.entradaDeCalle(calle);
      if (e) this.irA(e.x, e.z, e.yaw, e.pitch); else this.irAlFrente(this.puertaDeCalle(calle));
      return;
    }
    const b = new THREE.Box3();
    for (const { i } of idx) b.union(this.cajasMod[i]);
    const c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
    const r = Math.max(sz.x, sz.z, 30);
    this.volar(new THREE.Vector3(c.x + r * 0.35, r * 0.95, c.z + r * 0.95), c.clone(), 900);
  }

  /** ENCUADRAR LO ESCOGIDO: la caja de esos módulos, vista desde el ángulo pedido y a la distancia en que cabe
      entera en la pantalla. Sin módulos (o ninguno en el plano), toda la bodega. */
  encuadrar(ids: string[] | null, v: Encuadre) {
    if (this.paseo) this.salir();
    const b = new THREE.Box3();
    if (ids?.length) { const q = new Set(ids); this.plano.modulos.forEach((m, i) => { if (q.has(m.id)) b.union(this.cajasMod[i]) }) }
    if (b.isEmpty()) this.cajasMod.forEach((x) => b.union(x));
    const c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
    c.y = 0;
    const tv = Math.tan((this.camera.fov * Math.PI) / 360), asp = Math.max(0.3, this.camera.aspect), m = 1.18;
    let p: THREE.Vector3;
    if (v === "arriba") {
      /* Desde arriba: lo largo de la calle queda de arriba a abajo en la pantalla, como en el plano. */
      const d = Math.max((Math.max(sz.z, 8) / 2) * m / tv, (Math.max(sz.x, 8) / 2) * m / (tv * asp)) + 6;
      p = new THREE.Vector3(c.x, d, c.z + 0.01);
    } else {
      const dir = (v === "tres4" ? new THREE.Vector3(0.5, 0.78, 0.95) : v === "frente" ? new THREE.Vector3(0, 0.45, 1) : new THREE.Vector3(1, 0.5, 0.05)).normalize();
      /* A LA MEDIDA: se proyectan las 8 esquinas de la caja (con la altura de los arrumes) y se acerca o aleja
         la cámara hasta que la selección llena ~85 % de la pantalla, sin salirse. */
      const cam = this.camera.clone(), alto = 6.5;
      const esq: THREE.Vector3[] = [];
      for (const x of [b.min.x, b.max.x]) for (const y of [0, alto]) for (const z of [b.min.z, b.max.z]) esq.push(new THREE.Vector3(x, y, z));
      let d = Math.max(30, 0.5 * Math.hypot(sz.x, sz.z) / tv);
      for (let k = 0; k < 6; k++) {
        cam.position.copy(c).add(dir.clone().multiplyScalar(d)); cam.lookAt(c); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
        let mx = 0;
        for (const e of esq) { const q = e.clone().project(cam); mx = Math.max(mx, Math.abs(q.x), Math.abs(q.y)) }
        d *= Math.max(0.5, Math.min(2, mx / 0.85));
      }
      p = c.clone().add(dir.multiplyScalar(d));
    }
    this.volar(p, c, this.giro ? 600 : 1000);
  }

  /** LA VUELTA AUTOMÁTICA alrededor de lo que se está mirando: `vpm` = vueltas por minuto; null la para. */
  girar(vpm: number | null) {
    this.giro = vpm && !this.paseo ? { vpm } : null;
    this.alGiro?.(!!this.giro);
    this.pedir();
  }
  get girando() { return !!this.giro }

  vista(v: Vista, ya = false) {
    if (v === "recorrido") { if (this.giro) this.girar(null); this.entrar(); return }
    if (this.paseo) this.salir();
    const c = this.centro, r = this.radio;
    let p: THREE.Vector3, o: THREE.Vector3;
    if (v === "plano") { p = new THREE.Vector3(c.x, r * 2.35, c.z + 0.01); o = c.clone() }
    else { p = new THREE.Vector3(c.x + r * 0.55, r * 1.05, c.z + r * 1.35); o = c.clone().add(new THREE.Vector3(0, 0, r * 0.05)) }
    if (ya || this.quieto) { this.camera.position.copy(p); this.controls.target.copy(o); this.controls.update(); this.pedir() }
    else this.volar(p, o, 1000);
  }

  private volar(p1: THREE.Vector3, o1: THREE.Vector3, dur: number) {
    if (this.quieto) { this.camera.position.copy(p1); this.controls.target.copy(o1); this.controls.update(); this.pedir(); return }
    this.vuelo = { t0: performance.now(), dur, p0: this.camera.position.clone(), p1, o0: this.controls.target.clone(), o1 };
    this.pedir();
  }

  acercar(f: number) {
    if (this.paseo) { this.pasos(f < 1 ? 4 : -4); return }
    const o = this.controls.target, v = this.camera.position.clone().sub(o).multiplyScalar(f);
    this.volar(o.clone().add(v), o.clone(), 350);
  }

  /* ------------------------------------------------------------------ el recorrido */
  get caminando() { return this.paseo }
  get donde() { return { x: this.pos.x, z: this.pos.z, r: this.yaw } }

  /** ¿Se puede estar parado ahí? (no dentro de un arrume, ni fuera del plano). */
  private libre(x: number, z: number) {
    if (x < this.limite.min.x || x > this.limite.max.x || z < this.limite.min.z || z > this.limite.max.z) return false;
    for (const b of this.cajasMod) if (x > b.min.x - 0.45 && x < b.max.x + 0.45 && z > b.min.z - 0.45 && z < b.max.z + 0.45) return false;
    return true;
  }
  /** El sitio libre más cercano (en espiral), para no quedar dentro de un arrume. */
  private acomodar(x: number, z: number): [number, number] {
    if (this.libre(x, z)) return [x, z];
    for (let r = 0.75; r < 60; r += 0.75)
      for (let a = 0; a < 16; a++) {
        const xx = x + Math.cos((a / 16) * Math.PI * 2) * r, zz = z + Math.sin((a / 16) * Math.PI * 2) * r;
        if (this.libre(xx, zz)) return [xx, zz];
      }
    return [x, z];
  }
  private orientar() {
    this.camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
    this.camera.position.set(this.pos.x, this.pos.y, this.pos.z);
  }
  private avisarPosicion() { this.alPosicion?.(this.pos.x, this.pos.z, this.yaw) }

  /** LA ENTRADA DEL PASILLO DE UNA CALLE: las calles son dos columnas de módulos con el pasillo en medio.
      Se busca el hueco entre las dos columnas y se para uno en la punta de abajo del pasillo
      (la del lado de las bahías), mirando hacia adentro. Si la calle no tiene esa forma, null. */
  private entradaDeCalle(calle: string) {
    const bs = this.plano.modulos.map((m, i) => (m.calle === calle && !m.mod ? this.cajasMod[i] : null)).filter((b): b is THREE.Box3 => !!b);
    if (bs.length < 2) return null;
    const hueco = (iv: [number, number][]) => {
      iv.sort((a, b) => a[0] - b[0]);
      let fin = iv[0][1], best: [number, number] | null = null;
      for (const [a, b] of iv.slice(1)) {
        if (a > fin + 0.3 && (!best || a - fin > best[1] - best[0])) best = [fin, a];
        fin = Math.max(fin, b);
      }
      return best;
    };
    const hx = hueco(bs.map((b) => [b.min.x, b.max.x])), hz = hueco(bs.map((b) => [b.min.z, b.max.z]));
    const ancho = (h: [number, number] | null) => (h ? h[1] - h[0] : 0);
    const caja = new THREE.Box3(); for (const b of bs) caja.union(b);
    /* El pasillo de la calle va a lo largo (en z): se usa ese hueco si lo hay; el hueco en z suele ser el
       pasillo atravesado que comparten todas las calles, y solo se usa si la calle no tiene el otro. */
    const okX = !!hx && ancho(hx) >= 1.5 && ancho(hx) <= 25;
    if (okX && hx) {
      const [x, z] = this.acomodar((hx[0] + hx[1]) / 2, caja.max.z + 2.5);
      return { x, z, yaw: 0, pitch: -0.04 };
    }
    if (!hz || ancho(hz) < 1.5 || ancho(hz) > 25) return null;
    /* Pasillo atravesado: se entra por la punta más cercana al centro de la bodega. */
    const derecha = Math.abs(caja.max.x - this.centro.x) < Math.abs(caja.min.x - this.centro.x);
    const [x, z] = this.acomodar(derecha ? caja.max.x + 2.5 : caja.min.x - 2.5, (hz[0] + hz[1]) / 2);
    return { x, z, yaw: derecha ? Math.PI / 2 : -Math.PI / 2, pitch: -0.04 };
  }

  /** El módulo de la calle por donde se entra a caminar: el que más tiene del SKU buscado, o el primero
      resaltado, o el de número más bajo. */
  private puertaDeCalle(calle: string) {
    const p = this.ultima;
    const idx = this.plano.modulos.map((m, i) => ({ m, i })).filter((x) => x.m.calle === calle).sort((a, b) => (a.m.mod ? 1 : 0) - (b.m.mod ? 1 : 0) || a.m.num - b.m.num);
    if (p?.sku) {
      let best = -1, be = 0;
      for (const { m, i } of idx) {
        const d = p.datos[llaveDe(m) ?? ""];
        const e = (d?.materiales ?? []).filter((x) => x.sku === p.sku).reduce((t, x) => t + x.estibas, 0);
        if (e > be) { be = e; best = i }
      }
      if (best >= 0) return best;
    }
    if (p?.resaltar) { const r = idx.find((x) => p.resaltar!.has(x.m.id)); if (r) return r.i }
    return idx[0]?.i ?? -1;
  }

  /** Entrar a caminar: frente al módulo escogido, o en el pasillo central mirando hacia la bodega. */
  entrar(x?: number, z?: number) {
    /* Sin módulo escogido pero con una calle filtrada, se entra por el pasillo de esa calle. */
    const u = this.ultima;
    const entrada = !this.marco.visible && u?.calle && !u.sku && !u.resaltar ? this.entradaDeCalle(u.calle) : null;
    const i = this.marco.visible ? this.escogido : u?.calle && !entrada ? this.puertaDeCalle(u.calle) : -1;
    let px: number, pz: number, yaw: number, pitch = -0.06;
    if (x != null && z != null) { [px, pz] = this.acomodar(x, z); yaw = this.yaw }
    else if (entrada) { px = entrada.x; pz = entrada.z; yaw = entrada.yaw; pitch = entrada.pitch }
    else if (i >= 0) { const f = this.frente(i); px = f.x; pz = f.z; yaw = f.yaw; pitch = f.pitch }
    else { [px, pz] = this.acomodar(this.centro.x, this.centro.z + this.radio * 0.42); yaw = 0 }
    const p0 = this.camera.position.clone(), q0 = this.camera.quaternion.clone();
    this.paseo = true;
    this.controls.enabled = false;
    this.camera.fov = 68; this.camera.updateProjectionMatrix(); this.escalarTarjetas();
    this.scene.fog = new THREE.Fog("#eef1f4", 60, 190);
    this.hover.visible = false;
    this.pos.set(px, OJOS, pz); this.yaw = yaw; this.pitch = pitch;
    if (this.marco.visible && this.escogido >= 0) this.ponerContorno(this.marco, this.escogido, 0.5);
    if (this.quieto) this.orientar();
    else this.entrada = { t0: performance.now(), dur: 1300, p0, q0 };
    this.avisarPosicion();
    this.pedir();
  }

  salir() {
    if (!this.paseo) return;
    this.paseo = false; this.andar = null; this.entrada = null; this.teclas.clear(); this.mandoUI = { av: 0, gi: 0, la: 0 };
    this.aro.visible = false;
    this.camera.fov = 38; this.camera.updateProjectionMatrix(); this.escalarTarjetas();
    this.scene.fog = new THREE.Fog("#eef1f4", this.radio * 3.2, this.radio * 7);
    /* La órbita sigue donde iba mirando quien caminaba. */
    const dir = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.controls.target.copy(this.pos.clone().setY(0).add(dir.multiplyScalar(6)));
    this.controls.enabled = true;
    this.controls.update();
    if (this.marco.visible && this.escogido >= 0) this.ponerContorno(this.marco, this.escogido, 0.5);
    this.pedir();
  }

  /** DÓNDE PARARSE PARA VER UN MÓDULO: en el pasillo que tiene al lado, de frente y a una distancia en que
      se ve el arrume completo. De los cuatro lados escoge el que da a un pasillo de verdad (el más despejado);
      si el pasillo es angosto, se para lo más atrás que puede. Mira al centro del módulo, un poco hacia arriba si es alto. */
  private frente(i: number) {
    const b = this.cajasMod[i], c = b.getCenter(new THREE.Vector3());
    const alto = this.altoMod[i] * (ALTO_ESTIBA + HUECO);
    const ideal = Math.max(3.4, alto * 0.75 + 1.4);
    const desde = this.paseo ? this.pos : this.camera.position;
    const px = this.pasilloX(this.plano.modulos[i].calle);
    const alPasilloLado = (nx: number, nz: number) => (px != null ? nz === 0 && Math.sign(px - c.x) === nx : nx === 0 && nz === 1);
    const lados: [number, number, number, number][] = [[0, 1, c.x, b.max.z], [0, -1, c.x, b.min.z], [1, 0, b.max.x, c.z], [-1, 0, b.min.x, c.z]];
    let best: { x: number; z: number; fx: number; fz: number; pts: number } | null = null;
    for (const [nx, nz, fx, fz] of lados) {
      /* Lo despejado delante de esa cara (hasta 14 m). */
      let L = 0;
      for (let t = 0.5; t <= 14; t += 0.25) { if (!this.libre(fx + nx * t, fz + nz * t)) break; L = t }
      if (L < 0.5) continue;
      /* En un pasillo angosto se para lo más atrás que puede (contra el arrume de enfrente) para ver más. */
      /* Abajo del módulo pueden estar las estibas de más: uno se para detrás de ellas. */
      const sh = nx === 0 && nz === 1 ? (this.sobraHasta.get(i) ?? 0) : 0;
      const d = Math.min(Math.max(ideal, sh ? sh + 2.2 : 0), L);
      const x = fx + nx * d, z = fz + nz * d;
      /* La cara que da al pasillo de su calle es el frente de verdad (por ahí se sacan las estibas): va primero. */
      const alPasillo = px != null && alPasilloLado(nx, nz) ? 40 : 0;
      const pts = alPasillo + Math.min(L, 9) * 3 + (d >= ideal - 0.01 ? 4 : 0) - Math.hypot(x - desde.x, z - desde.z) * 0.03;
      if (!best || pts > best.pts) best = { x, z, fx, fz, pts };
    }
    if (!best) { const [x, z] = this.acomodar(c.x, b.max.z + ideal); best = { x, z, fx: c.x, fz: b.max.z, pts: 0 } }
    const dist = Math.max(0.5, Math.hypot(best.fx - best.x, best.fz - best.z));
    const pitch = Math.max(-0.1, Math.min(0.42, Math.atan2(alto * 0.5 - OJOS, dist)));
    return { x: best.x, z: best.z, yaw: Math.atan2(-(c.x - best.x), -(c.z - best.z)), pitch };
  }
  private irAlFrente(i: number) {
    const f = this.frente(i);
    this.irA(f.x, f.z, f.yaw, f.pitch);
  }

  /** Caminar hasta un punto (tocar el piso o el minimapa). Si hay arrumes en medio, se salta por encima. */
  irA(x: number, z: number, yaw?: number, pitch?: number) {
    if (!this.paseo) { this.entrar(x, z); return }
    const [tx, tz] = this.acomodar(x, z);
    const d = Math.hypot(tx - this.pos.x, tz - this.pos.z);
    let tapado = false;
    for (let k = 1, n = Math.ceil(d / 0.6); k < n; k++) {
      const u = k / n;
      if (!this.libre(this.pos.x + (tx - this.pos.x) * u, this.pos.z + (tz - this.pos.z) * u)) { tapado = true; break }
    }
    const dur = this.quieto ? 0 : Math.min(1800, Math.max(350, d * (tapado ? 22 : 60)));
    this.andar = { t0: performance.now(), dur, p0: this.pos.clone(), p1: new THREE.Vector3(tx, OJOS, tz), y0: this.yaw, y1: yaw, c0: this.pitch, c1: pitch, salto: tapado };
    this.pedir();
  }

  /** Avanzar o retroceder unos metros mirando al frente (la rueda del ratón y los botones + / −). */
  pasos(m: number) {
    const dir = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    let x = this.pos.x, z = this.pos.z;
    for (let k = 0; k < Math.abs(m) / 0.25; k++) {
      const nx = x + dir.x * 0.25 * Math.sign(m), nz = z + dir.z * 0.25 * Math.sign(m);
      if (!this.libre(nx, nz)) break;
      x = nx; z = nz;
    }
    this.irA(x, z);
  }

  /** Los botones en pantalla: adelante/atrás (av), girar (gi), de lado (la). Mientras se mantienen. */
  mando(m: { av?: number; gi?: number; la?: number } | null) {
    this.mandoUI = m ? { av: m.av ?? 0, gi: m.gi ?? 0, la: m.la ?? 0 } : { av: 0, gi: 0, la: 0 };
    this.pedir();
  }
  /** El teclado: flechas / WASD, Q y E de lado, Shift para correr. */
  tecla(code: string, abajo: boolean) {
    if (abajo) this.teclas.add(code); else this.teclas.delete(code);
    this.pedir();
  }

  private moverPaseo(dt: number) {
    const k = this.teclas, m = this.mandoUI;
    const av = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0) + m.av;
    const gi = (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0) - (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) + m.gi;
    const la = (k.has("KeyE") ? 1 : 0) - (k.has("KeyQ") ? 1 : 0) + m.la;
    if (!av && !gi && !la) return false;
    this.andar = null;
    const v = PASO * (k.has("ShiftLeft") || k.has("ShiftRight") ? 2 : 1) * dt;
    this.yaw += gi * GIRO * dt;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const dx = (fx * av + -fz * la) * v, dz = (fz * av + fx * la) * v;
    /* Se resbala contra el arrume en vez de frenar en seco. */
    if (this.libre(this.pos.x + dx, this.pos.z + dz)) { this.pos.x += dx; this.pos.z += dz }
    else if (this.libre(this.pos.x + dx, this.pos.z)) this.pos.x += dx;
    else if (this.libre(this.pos.x, this.pos.z + dz)) this.pos.z += dz;
    return true;
  }

  private sobrePiso(ev: PointerEvent): THREE.Vector3 | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ptr.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ptr, this.camera);
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : null;
  }

  /** Una foto de lo que se ve (PNG), para compartir. */
  foto(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  /* ------------------------------------------------------------------ eventos */
  private tocarEn(ev: PointerEvent): string | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ptr.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ptr, this.camera);
    const hit = this.ray.intersectObject(this.golpes, false)[0];
    return hit?.instanceId != null ? this.plano.modulos[hit.instanceId]?.id ?? null : null;
  }
  private onDown = (ev: PointerEvent) => {
    this.abajo = { x: ev.clientX, y: ev.clientY };
    if (this.paseo) {
      this.arrastre = { x: ev.clientX, y: ev.clientY, yaw: this.yaw, pitch: this.pitch };
      this.renderer.domElement.setPointerCapture?.(ev.pointerId);
    }
  };
  private onUp = (ev: PointerEvent) => {
    this.arrastre = null;
    if (!this.abajo) return;
    const mov = Math.hypot(ev.clientX - this.abajo.x, ev.clientY - this.abajo.y);
    this.abajo = null;
    if (mov > 6) return;
    if (this.paseo) {
      /* TOCAR: un módulo → ir a su frente y abrir su ficha; el piso → caminar hasta ahí. */
      const id = this.tocarEn(ev);
      const hit = this.ray.intersectObject(this.golpes, false)[0];
      const piso = this.sobrePiso(ev);
      if (id && hit && (!piso || hit.distance < piso.distanceTo(this.camera.position) + 0.5)) { this.alTocar(id); return }
      if (piso && piso.distanceTo(this.camera.position) < 180) this.irA(piso.x, piso.z);
      return;
    }
    this.alTocar(this.tocarEn(ev));
  };
  private onWheel = (ev: WheelEvent) => {
    if (!this.paseo) return;
    ev.preventDefault();
    this.pasos(ev.deltaY < 0 ? 3 : -3);
  };
  private ultimoMove = 0;
  private onMove = (ev: PointerEvent) => {
    if (this.paseo && this.arrastre) {
      /* ARRASTRAR PARA MIRAR: la bodega sigue al dedo, como en Street View. */
      const a = this.arrastre, k = ev.pointerType === "mouse" ? 0.0042 : 0.006;
      this.yaw = a.yaw + (ev.clientX - a.x) * k;
      this.pitch = Math.max(-1.15, Math.min(0.95, a.pitch + (ev.clientY - a.y) * k));
      this.andar = null;
      this.aro.visible = false;
      this.avisarPosicion();
      this.pedir();
      return;
    }
    if (ev.pointerType !== "mouse" || ev.buttons) return;
    const t = performance.now();
    if (t - this.ultimoMove < 40) return;
    this.ultimoMove = t;
    const id = this.tocarEn(ev);
    const i = id ? this.plano.modulos.findIndex((m) => m.id === id) : -1;
    if (this.paseo) {
      /* El aro sigue al ratón por el piso; sobre un arrume se resalta el módulo. */
      const p = i < 0 ? this.sobrePiso(ev) : null;
      this.aro.visible = !!p && this.libre(p.x, p.z) && p.distanceTo(this.camera.position) < 180;
      if (p) this.aro.position.set(p.x, 0.05, p.z);
    }
    if (i >= 0) this.ponerContorno(this.hover, i, 0.25); else this.hover.visible = false;
    this.renderer.domElement.style.cursor = i >= 0 ? "pointer" : this.paseo ? (this.aro.visible ? "pointer" : "grab") : "";
    const r = this.renderer.domElement.getBoundingClientRect();
    this.alPasar(id, ev.clientX - r.left, ev.clientY - r.top);
    this.pedir();
  };
  private onLeave = () => { this.hover.visible = false; this.aro.visible = false; this.alPasar(null, 0, 0); this.pedir() };

  private medir() {
    const w = this.cont.clientWidth, h = this.cont.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pedir();
  }

  private pedir() { this.pendiente = true }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const t = performance.now();
    const dt = Math.min(0.05, (t - this.tPrev) / 1000);
    this.tPrev = t;
    if (this.paseo) {
      let cambio = false;
      if (this.entrada) {
        const g = this.entrada, k = Math.min(1, (t - g.t0) / g.dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        const q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, "YXZ"));
        this.camera.position.lerpVectors(g.p0, this.pos, e);
        this.camera.quaternion.slerpQuaternions(g.q0, q1, e);
        if (k >= 1) { this.entrada = null; this.orientar() }
        this.pendiente = true;
      } else {
        if (this.moverPaseo(dt)) cambio = true;
        if (this.andar) {
          const a = this.andar, k = a.dur ? Math.min(1, (t - a.t0) / a.dur) : 1, e = 1 - Math.pow(1 - k, 3);
          this.pos.lerpVectors(a.p0, a.p1, e);
          /* Si hay arrumes en medio, se pasa por encima con un saltico. */
          if (a.salto) this.pos.y = OJOS + Math.sin(Math.PI * k) * 7.5;
          if (a.y1 != null && a.y0 != null) {
            let dy = a.y1 - a.y0;
            dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            this.yaw = a.y0 + dy * e;
          }
          if (a.c1 != null && a.c0 != null) this.pitch = a.c0 + (a.c1 - a.c0) * e;
          if (k >= 1) { this.andar = null; this.pos.y = OJOS }
          cambio = true;
        }
        this.orientar();
        if (cambio) { this.pendiente = true; this.avisarPosicion() }
      }
    }
    if (this.vuelo) {
      const v = this.vuelo, k = Math.min(1, (t - v.t0) / v.dur), e = 1 - Math.pow(1 - k, 3);
      this.camera.position.lerpVectors(v.p0, v.p1, e);
      this.controls.target.lerpVectors(v.o0, v.o1, e);
      if (k >= 1) this.vuelo = null;
      this.pendiente = true;
    }
    if (this.crecer && this.estibas && this.bases) {
      const g = this.crecer, k = (t - g.t0) / g.dur;
      const m = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      let listo = true;
      for (let i = 0; i < g.alto.length; i++) {
        /* Desde el centro hacia afuera, y cada estiba un poco después que la de abajo. */
        const ret = (g.dist[i] / (this.radio * 1.4)) * 0.45 + (g.alto[i] / 6) * 0.08;
        const u = Math.max(0, Math.min(1, (k - ret) / 0.4));
        if (u < 1) listo = false;
        const e = 1 - Math.pow(1 - u, 3);
        for (const [mesh, mat] of [[this.estibas, g.base[2 * i]], [this.bases, g.base[2 * i + 1]]] as const) {
          mat.decompose(pos, q, s);
          m.compose(new THREE.Vector3(pos.x, pos.y * e, pos.z), q, new THREE.Vector3(s.x, s.y * Math.max(0.001, e), s.z));
          mesh.setMatrixAt(i, m);
        }
      }
      if (listo) {
        for (let i = 0; i < g.alto.length; i++) { this.estibas.setMatrixAt(i, g.base[2 * i]); this.bases.setMatrixAt(i, g.base[2 * i + 1]) }
        this.crecer = null;
      }
      this.estibas.instanceMatrix.needsUpdate = true;
      this.bases.instanceMatrix.needsUpdate = true;
      this.pendiente = true;
    }
    if (this.giro && !this.paseo && !this.vuelo) {
      /* Gira la cámara alrededor del punto que mira, sin cambiar la altura ni la distancia. */
      const a = (this.giro.vpm * 2 * Math.PI / 60) * dt, o = this.controls.target;
      const x = this.camera.position.x - o.x, z = this.camera.position.z - o.z;
      if (Math.hypot(x, z) < 0.5) this.camera.position.z += 0.5;    // desde arriba exacto no hay alrededor: se corre un pelo
      const ca = Math.cos(a), sa = Math.sin(a);
      this.camera.position.x = o.x + x * ca - z * sa;
      this.camera.position.z = o.z + x * sa + z * ca;
      this.camera.lookAt(o);
      this.pendiente = true;
    }
    if (!this.paseo && this.controls.update()) this.pendiente = true;
    if (!this.pendiente) return;
    this.pendiente = false;
    this.renderer.render(this.scene, this.camera);
  };

  destruir() {
    cancelAnimationFrame(this.raf);
    this.obs.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener("pointerdown", this.onDown);
    el.removeEventListener("pointerup", this.onUp);
    el.removeEventListener("pointermove", this.onMove);
    el.removeEventListener("pointerleave", this.onLeave);
    el.removeEventListener("wheel", this.onWheel);
    this.controls.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const x of mats) { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose() }
    });
    this.renderer.dispose();
    el.remove();
  }
}
