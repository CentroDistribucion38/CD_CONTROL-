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
import type { Plano, ModuloPlano, DatoModulo } from "@/modulos/inventario/bodega3d/tipos";
import { llave } from "@/modulos/inventario/bodega3d/tipos";
import { COLOR_FRANJA, colorConteo, colorOcupacion, colorSku } from "./colores";

export type Modo = "ocupacion" | "producto" | "fefo" | "conteo" | "novedades";
export type Vista = "aerea" | "plano" | "piso";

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
    for (const [x, z, t] of this.plano.textos) {
      const s = this.letrero(t.toUpperCase(), { fondo: null, tinta: "#3d4651", alto: 64 });
      const k = 1.5 / 64;      // 1,5 m de letra
      const g = new THREE.Mesh(new THREE.PlaneGeometry(s.w * k, s.h * k), new THREE.MeshBasicMaterial({ map: s.tex, transparent: true, depthWrite: false }));
      g.rotation.x = -Math.PI / 2;
      g.position.set(x + (s.w * k) / 2, 0.06, z + 0.6);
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
    ctx.fillText(texto, pad, h / 2 + (o.fondo ? -o.alto * 0.04 : 0));
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return { tex, w, h };
  }

  private contorno(color: string, ancho: number) {
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color, linewidth: ancho, transparent: true, opacity: 0.95 }));
    l.visible = false;
    l.renderOrder = 5;
    return l;
  }

  /* ------------------------------------------------------------------ lo que cambia: las estibas */
  pintar(p: Pintura) {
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

  private arrumesDe(m: ModuloPlano, i: number, p: Pintura): Arrume[] {
    const k = llave(m.calle, `${m.num}${m.suf}`);
    const d = k ? p.datos[k] : undefined;
    const capPlano = m.celdas.reduce((s, c) => s + c[4], 0);
    const est = d?.estibas ?? 0;
    if (est <= 0) return [];
    const cap = d?.capacidad && d.capacidad > 0 ? d.capacidad : capPlano;
    /* EN LA PROPORCIÓN DEL MAESTRO sobre las posiciones del plano. */
    let n = Math.round((Math.min(est, cap) / cap) * capPlano);
    if (n === 0) n = 1;
    const sobra = est > cap ? Math.max(1, Math.round(((est - cap) / cap) * capPlano)) : 0;
    const apagado = (p.sku != null && !(d?.materiales.some((x) => x.sku === p.sku))) || (p.resaltar != null && !p.resaltar.has(m.id));

    /* QUÉ COLOR LLEVA CADA ESTIBA: por material en orden FEFO, en proporción a sus estibas. */
    const tot = n + sobra;
    const colores: string[] = [];
    const ratio = d?.capacidad ? est / d.capacidad : null;
    const mats = d?.materiales ?? [];
    const suma = mats.reduce((s, x) => s + Math.max(0, x.estibas), 0) || 1;
    for (const x of mats) {
      const cuantas = Math.max(0, Math.round((Math.max(0, x.estibas) / suma) * tot));
      let col = "#adb5bd";
      if (p.modo === "producto") col = colorSku(x.sku);
      else if (p.modo === "fefo") col = COLOR_FRANJA[x.franja] ?? "#adb5bd";
      else if (p.modo === "novedades") col = x.averia ? "#e03131" : x.pnc ? "#7048e8" : "#d0d5db";
      else if (p.modo === "ocupacion") col = colorOcupacion(ratio);
      else if (p.modo === "conteo") col = colorConteo(d?.dias ?? null);
      if (p.sku && x.sku !== p.sku) col = "#e2e5e9";
      for (let j = 0; j < cuantas; j++) colores.push(col);
    }
    while (colores.length < tot) colores.push(colores[colores.length - 1] ?? (p.modo === "ocupacion" ? colorOcupacion(ratio) : "#adb5bd"));
    if (apagado) colores.fill("#e2e5e9");

    /* LAS POSICIONES, de la del fondo hacia el pasillo, columna por columna. */
    const celdas = [...m.celdas].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const out: Arrume[] = [];
    let quedan = n, ci = 0;
    for (let idx = 0; idx < celdas.length && quedan > 0; idx++) {
      const [x, z, w, dd, h] = celdas[idx];
      const max = h % 1 ? (idx % 2 ? Math.floor(h) : Math.ceil(h)) : h;
      const pone = Math.min(max, quedan);
      out.push({ mod: i, x: x + w / 2, z: z + dd / 2, w: w - MARGEN * 2, d: dd - MARGEN * 2, n: pone, colores: colores.slice(ci, ci + pone), sobra: false });
      ci += pone; quedan -= pone;
    }
    /* LO QUE PASA DE LA CAPACIDAD, arrumado en el pasillo delante del módulo (en rojo en Ocupación). */
    if (sobra > 0) {
      const b = this.cajasMod[i];
      const fila = celdas.filter((c) => Math.abs(c[1] + c[3] - b.max.z) < 0.05);
      const alto = this.altoMod[i];
      let r = sobra, j = 0;
      while (r > 0 && fila.length) {
        const c = fila[j % fila.length];
        const capa = Math.floor(j / fila.length);
        const pone = Math.min(alto, r);
        const z = b.max.z + 0.35 + c[3] / 2 + capa * (c[3] + 0.2);
        const cols = colores.slice(ci, ci + pone).map((x) => (p.modo === "ocupacion" ? "#e03131" : x));
        out.push({ mod: i, x: c[0] + c[2] / 2, z, w: c[2] - MARGEN * 2, d: c[3] - MARGEN * 2, n: pone, colores: cols, sobra: true });
        ci += pone; r -= pone; j++;
        if (capa >= 0 && j + 1 >= fila.length) break;
      }
    }
    return out;
  }

  private rotular(p: Pintura) {
    for (const s of [...this.rotulos.children]) { this.rotulos.remove(s); const sp = s as THREE.Sprite; sp.material.map?.dispose(); sp.material.dispose() }
    this.plano.modulos.forEach((m, i) => {
      const k = llave(m.calle, `${m.num}${m.suf}`);
      const d = k ? p.datos[k] : undefined;
      const apagado = (p.sku != null && !(d?.materiales.some((x) => x.sku === p.sku))) || (p.resaltar != null && !p.resaltar.has(m.id));
      const s = this.letrero(m.id, { fondo: apagado ? "#f1f3f5" : "#ffffff", tinta: apagado ? "#adb5bd" : "#141414", alto: 56, linea: apagado ? undefined : "#f2a900" });
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: s.tex, depthTest: true, transparent: true }));
      const alto = 1.05;
      sp.scale.set((s.w / s.h) * alto, alto, 1);
      const b = this.cajasMod[i], c = b.getCenter(new THREE.Vector3());
      sp.position.set(c.x, this.altoMod[i] * (ALTO_ESTIBA + HUECO) + 1.6, c.z);
      sp.renderOrder = 10;
      this.rotulos.add(sp);
    });
  }

  /* ------------------------------------------------------------------ selección y cámara */
  escoger(id: string | null, volar = true) {
    const i = id ? this.plano.modulos.findIndex((m) => m.id === id) : -1;
    if (i < 0) { this.marco.visible = false; this.pedir(); return }
    this.ponerContorno(this.marco, i, 0.5);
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
    const h = this.altoMod[i] * (ALTO_ESTIBA + HUECO) + 0.3;
    l.position.set(c.x, h / 2, c.z);
    l.scale.set(s.x + pad * 2, h, s.z + pad * 2);
    l.visible = true;
  }

  vista(v: Vista, ya = false) {
    const c = this.centro, r = this.radio;
    let p: THREE.Vector3, o: THREE.Vector3;
    if (v === "plano") { p = new THREE.Vector3(c.x, r * 2.35, c.z + 0.01); o = c.clone() }
    else if (v === "piso") {
      const t = this.marco.visible ? this.marco.position.clone().setY(1.6) : c.clone().setY(1.6);
      p = t.clone().add(new THREE.Vector3(-9, 1.2, 26)); o = t;
    } else { p = new THREE.Vector3(c.x + r * 0.55, r * 1.05, c.z + r * 1.35); o = c.clone().add(new THREE.Vector3(0, 0, r * 0.05)) }
    if (ya || this.quieto) { this.camera.position.copy(p); this.controls.target.copy(o); this.controls.update(); this.pedir() }
    else this.volar(p, o, 1000);
  }

  private volar(p1: THREE.Vector3, o1: THREE.Vector3, dur: number) {
    if (this.quieto) { this.camera.position.copy(p1); this.controls.target.copy(o1); this.controls.update(); this.pedir(); return }
    this.vuelo = { t0: performance.now(), dur, p0: this.camera.position.clone(), p1, o0: this.controls.target.clone(), o1 };
    this.pedir();
  }

  acercar(f: number) {
    const o = this.controls.target, v = this.camera.position.clone().sub(o).multiplyScalar(f);
    this.volar(o.clone().add(v), o.clone(), 350);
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
  private onDown = (ev: PointerEvent) => { this.abajo = { x: ev.clientX, y: ev.clientY } };
  private onUp = (ev: PointerEvent) => {
    if (!this.abajo) return;
    const mov = Math.hypot(ev.clientX - this.abajo.x, ev.clientY - this.abajo.y);
    this.abajo = null;
    if (mov > 6) return;
    this.alTocar(this.tocarEn(ev));
  };
  private ultimoMove = 0;
  private onMove = (ev: PointerEvent) => {
    if (ev.pointerType !== "mouse" || ev.buttons) return;
    const t = performance.now();
    if (t - this.ultimoMove < 40) return;
    this.ultimoMove = t;
    const id = this.tocarEn(ev);
    const i = id ? this.plano.modulos.findIndex((m) => m.id === id) : -1;
    if (i >= 0) this.ponerContorno(this.hover, i, 0.25); else this.hover.visible = false;
    this.renderer.domElement.style.cursor = i >= 0 ? "pointer" : "";
    const r = this.renderer.domElement.getBoundingClientRect();
    this.alPasar(id, ev.clientX - r.left, ev.clientY - r.top);
    this.pedir();
  };
  private onLeave = () => { this.hover.visible = false; this.alPasar(null, 0, 0); this.pedir() };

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
    if (this.controls.update()) this.pendiente = true;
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
