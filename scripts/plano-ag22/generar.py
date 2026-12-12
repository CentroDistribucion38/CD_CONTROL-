"""Genera el plano 3D de la AG22 · Bodega 38 desde la hoja «LAYOUT BAQ ACTUALIZADO» del Excel del layout.
Uso: python3 generar.py <excel.xlsx> <salida.json>
Cada celda con número (≤4) es una posición de estiba a piso; el número es su altura máxima.
Cada fila de un bloque toma el rótulo que tiene al lado (A1, D22, E JAULA, ALARP…) o el de encima/debajo de su
columna (P1, H4, ATANDEM, ALARTRASPASOS); los rótulos se traducen a la llave del maestro (calle + módulo)."""
import openpyxl, json, re, sys, itertools, collections, colorsys
from openpyxl.utils import get_column_letter
src, dst = sys.argv[1], sys.argv[2]
wb = openpyxl.load_workbook(src, data_only=True); ws = wb["LAYOUT BAQ ACTUALIZADO "]
TH = ["FFFFFF","000000","E7E6E6","44546A","4472C4","ED7D31","A5A5A5","FFC000","5B9BD5","70AD47"]
def tint(h, t):
    r, g, b = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    hh, l, s = colorsys.rgb_to_hls(r, g, b)
    l = l*(1+t) if t < 0 else l*(1-t)+t
    r, g, b = colorsys.hls_to_rgb(hh, l, s); return "%02X%02X%02X" % (round(r*255), round(g*255), round(b*255))
sf = ws.sheet_format; R, C = ws.max_row, ws.max_column
cw = [sf.defaultColWidth or 10.71]*(C+1); hid = [False]*(C+1)
for k, d in ws.column_dimensions.items():
    for c in range((d.min or 1), (d.max or d.min or 1)+1):
        if c <= C:
            if d.width: cw[c] = d.width
            if d.hidden: hid[c] = True
cpx = [0 if hid[c] else cw[c]*7+5 for c in range(1, C+1)]
rpx = []
for r in range(1, R+1):
    d = ws.row_dimensions.get(r); h = d.height if d and d.height else (sf.defaultRowHeight or 14.4)
    rpx.append(0 if (d and d.hidden) else h*4/3)
xs = [0]+list(itertools.accumulate(cpx)); zs = [0]+list(itertools.accumulate(rpx))
SX, SZ = 1.2/29, 1.0/20     # una celda de estiba ≈ 1,2 m × 1,0 m
val, fill, labs, textos, conTexto = {}, {}, {}, [], set()
# RÓTULOS DE MÓDULO. El layout los escribe al lado de cada fila del bloque (A1, D22, E JAULA, ALARP…) o encima/debajo
# de la columna (P1, H4, ATANDEM, ALARTRASPASOS). Cada rótulo se traduce a la llave del maestro: calle + módulo.
ESPECIAL = {"H": "H", "TUN": "TUNEL", "TUNEL": "TUNEL", "TANDEM": "TANDEM", "PASILLO": "PASILLO", "JAULA": "JAULA", "PALE": "PALE", "DEPA": "DEPA"}
def rotulo(t):
    t = re.sub(r"\s+", " ", t.strip().upper())
    m = re.match(r"^(ES|EST|[A-EP]|H)(\d+)([AB]?)$", t)
    if m:
        calle = {"ES": "EST"}.get(m.group(1), m.group(1)); pref = "ES" if calle == "EST" else calle
        return {"id": f"{pref}{int(m.group(2))}{m.group(3)}", "calle": calle, "num": int(m.group(2)), "suf": m.group(3)}
    m = re.match(r"^P(\d+-\d+)$", t)
    if m: return {"id": t, "calle": "P", "num": int(m.group(1).split("-")[0]), "suf": "", "mod": m.group(1)}
    m = re.match(r"^BAHIA (\d+)$", t)
    if m: return {"id": f"BAHIA{int(m.group(1))}", "calle": "BAHIA", "num": int(m.group(1)), "suf": ""}
    m = re.match(r"^(EST|[A-E]) ?(H|TUN|TUNEL|TANDEM|PASILLO|JAULA|PALE|DEPA)$", t)
    if m: mod = ESPECIAL[m.group(2)]; return {"id": f"{m.group(1)} {mod}", "calle": m.group(1), "num": 0, "suf": "", "mod": mod}
    m = re.match(r"^ALAR ?(P|PLAZOLETA|BAHIA ?\d|TRASPASOS?|[A-E])$", t)
    if m:
        mod = re.sub(r"^BAHIA ?", "BAHIA ", m.group(1)); mod = "TRASPASO" if mod.startswith("TRASPASO") else mod
        return {"id": f"ALAR {mod}", "calle": "ALAR", "num": 0, "suf": "", "mod": mod}
    return None
for row in ws.iter_rows():
    for c in row:
        f = c.fill
        if f and f.fill_type == "solid":
            if f.fgColor.type == "rgb" and isinstance(f.fgColor.rgb, str) and f.fgColor.rgb not in ("00000000",): fill[(c.row, c.column)] = f.fgColor.rgb[2:].upper()
            elif f.fgColor.type == "theme": fill[(c.row, c.column)] = tint(TH[f.fgColor.theme], f.fgColor.tint or 0)
        v = c.value
        if isinstance(v, (int, float)): val[(c.row, c.column)] = v
        elif v is not None:
            t = str(v).strip(); ro = rotulo(t)
            if ro: labs[(c.row, c.column)] = ro
            elif len(t) >= 2 and t != "|": textos.append([round(xs[c.column-1]*SX, 2), round(zs[c.row-1]*SZ, 2), t])
            if not ro: conTexto.add((c.row, c.column))
# fuera los encabezados 1,2,3… de las columnas
excl = set(); byrow = collections.defaultdict(list)
for (r, c), v in val.items(): byrow[r].append((c, v))
for r, l in byrow.items():
    l.sort(); run = [l[0]]
    def flush(run):
        if len(run) >= 3 and run[0][1] == 1: excl.update((r, c) for c, _ in run)
    for a in l[1:]:
        if a[1] == run[-1][1]+1: run.append(a)
        else: flush(run); run = [a]
    flush(run)
pos = {k: v for k, v in val.items() if 0 < v <= 4 and k not in excl}
# Tramos: posiciones seguidas de una fila con la misma altura.
tramos = []
for r in sorted({p[0] for p in pos}):
    cs = sorted(c for (rr, c) in pos if rr == r); t0 = None
    for c in cs + [None]:
        if t0 and (c != t0[2]+1 or pos[(r, c)] != pos[(r, t0[2])]): tramos.append(tuple(t0)); t0 = None
        if c is None: break
        if t0 is None: t0 = [r, c, c]
        else: t0[2] = c
asig = {}   # tramo → id del rótulo
# 1) rótulo al lado, en la misma fila (sin otra posición en medio)
for tr in tramos:
    r, c0, c1 = tr; cand = []
    for paso, ini in ((-1, c0-1), (1, c1+1)):
        for d in (0, 1):
            p = (r, ini+paso*d)
            if p in pos: break
            if p in labs: cand.append((d, labs[p]["id"])); break
    if cand: asig[tr] = min(cand, key=lambda x: x[0])[1]
# 2) rótulo encima o debajo de la columna, pasando solo por posiciones que no tienen rótulo al lado
libres = {(r, c) for tr in tramos if tr not in asig for r, c in [(tr[0], cc) for cc in range(tr[1], tr[2]+1)]}
for tr in tramos:
    if tr in asig: continue
    r, c0, c1 = tr; cand = []
    for c in range(c0, c1+1):
        for paso in (-1, 1):
            rr = r+paso   # se pasa por posiciones sin rótulo y por filas vacías sueltas (P31-1 tiene una fila sí y otra no)
            while (rr, c) in libres or ((rr, c) not in pos and (rr, c) not in labs and ((rr+paso, c) in libres or (rr+paso, c) in labs)): rr += paso
            if (rr, c) in labs: cand.append((abs(rr-r), labs[(rr, c)]["id"]))
    if cand: asig[tr] = collections.Counter(x[1] for x in cand).most_common(1)[0][0]
# 3) lo que quede, del tramo vecino de la misma fila que sí tenga rótulo
for _ in range(3):
    porFila = collections.defaultdict(list)
    for tr in tramos: porFila[tr[0]].append(tr)
    for r, l in porFila.items():
        l.sort(key=lambda t: t[1])
        for a, b in zip(l, l[1:]):
            if b[1] == a[2]+1:
                if a in asig and b not in asig: asig[b] = asig[a]
                elif b in asig and a not in asig: asig[a] = asig[b]
info = {ro["id"]: ro for ro in labs.values()}
celda = {(tr[0], c): i for tr, i in asig.items() for c in range(tr[1], tr[2]+1)}
# 4) los H (H1, H3, H4) van rotulados debajo de su columna, metida al final de una calle: esa columna es del H
for (r, c), ro in labs.items():
    if ro["calle"] != "H": continue
    for paso in (-1, 1):
        rr = r+paso
        while (rr, c) in pos and abs(rr-r) <= 4: celda[(rr, c)] = ro["id"]; rr += paso
porId = collections.defaultdict(list)
for p, i in celda.items(): porId[i].append(p)
# SOBREOCUPACIÓN: en el layout van en rosado (FF8181) las posiciones que solo se usan cuando la bodega está llena
# (túneles, TANDEM, H, pasillos, ALAR…). Un módulo todo en rosado es de sobreocupación (no suma capacidad); si solo
# una parte es rosada (P43, P44, A H), esa parte es el desborde del módulo y no se dibuja como posición suya (el piso
# la sigue mostrando en rosado).
ROSADO = "FF8181"
deSobre, recortados = set(), []
for i, cells in list(porId.items()):
    rosa = [p for p in cells if fill.get(p) == ROSADO]
    if rosa and len(rosa) == len(cells): deSobre.add(i)
    elif rosa: porId[i] = [p for p in cells if fill.get(p) != ROSADO]; recortados.append(i)
print("sobreocupación:", ", ".join(sorted(deSobre)))
if recortados: print("con parte en rosado (esa parte no se dibuja como posición):", ", ".join(sorted(recortados)))
# 5) RÓTULO REPETIDO: si el mismo número está en dos bloques sueltos de su calle y al lado falta justo un número
#    (A34 dos veces y no hay A33; P35 dos veces y no hay P34), el bloque que queda hacia ese número faltante es el que falta.
def partes(cells):
    cs, seen, out = set(cells), set(), []
    for k in cells:
        if k in seen: continue
        st, comp = [k], []; seen.add(k)
        while st:
            r, c = st.pop(); comp.append((r, c))
            for n in ((r+1, c), (r-1, c), (r, c+1), (r, c-1)):
                if n in cs and n not in seen: seen.add(n); st.append(n)
        out.append(comp)
    return out
centro = lambda cells: (sum(p[0] for p in cells)/len(cells), sum(p[1] for p in cells)/len(cells))
corregidos = []
for i in list(porId):
    ro = info[i]
    if ro.get("mod") or ro["suf"] or i in deSobre: continue
    ps = partes(porId[i])
    if len(ps) != 2: continue
    pref = re.match(r"^\D+", i).group(0); hay = lambda n: f"{pref}{n}" in porId
    falta = [n for n in (ro["num"]-1, ro["num"]+1) if n > 0 and not hay(n)]
    if len(falta) != 1: continue
    m = falta[0]; vecino = f"{pref}{2*m-ro['num']}"
    if vecino not in porId: continue
    vc = centro(porId[vecino]); d = lambda cells: (centro(cells)[0]-vc[0])**2 + (centro(cells)[1]-vc[1])**2
    ps.sort(key=d); nuevo = f"{pref}{m}"
    info[nuevo] = dict(ro, id=nuevo, num=m); porId[nuevo] = ps[0]; porId[i] = ps[1]
    corregidos.append(f"{i}→{nuevo}")
if corregidos: print("rótulos repetidos corregidos por la secuencia:", ", ".join(corregidos))
# Lo que no tiene rótulo queda como bloque gris (grupo).
sueltas = {(tr[0], c) for tr in tramos for c in range(tr[1], tr[2]+1)} - set(celda)
grupos, seen = [], set()
for k in sueltas:
    if k in seen: continue
    st, comp = [k], []; seen.add(k)
    while st:
        r, c = st.pop(); comp.append((r, c))
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                n = (r+dr, c+dc)
                if n in sueltas and n not in seen: seen.add(n); st.append(n)
    grupos.append(comp)
def corridas(cells):
    """Las posiciones de un bloque por filas: [fila, col_ini, col_fin, altura×2] (la altura 3,5 se guarda como 7)."""
    out = []
    for r, c in sorted(cells):
        h = int(round(val[(r, c)]*2))
        if out and out[-1][0] == r and out[-1][2] == c-1 and out[-1][3] == h: out[-1][2] = c
        else: out.append([r, c, c, h])
    return [x for o in out for x in o]
def color(cells): return collections.Counter(fill.get(p, "D9D9D9") for p in cells).most_common(1)[0][0]
# PUESTOS POR LÓGICA (no están en el layout pero sí en el maestro con conteo): el TÚNEL de B y D en el mismo hueco
# del pasillo atravesado donde el layout pone A TUNEL, y el H de C y E en la misma fila donde pone A H, del lado del
# módulo 1 de su calle y sin tapar rótulos. Son de sobreocupación como sus modelos y quedan marcados ("aprox").
POR_LOGICA = [("B", "TUNEL", "A TUNEL"), ("D", "TUNEL", "A TUNEL"), ("C", "H", "A H"), ("E", "H", "A H")]
porLogica = set()
for calle, mod, modelo in POR_LOGICA:
    i, uno = f"{calle} {mod}", f"{'ES' if calle == 'EST' else calle}1"
    if i in porId or modelo not in porId or uno not in porId: continue
    filas_ = sorted({r for r, _ in porId[modelo]} | ({r for r, _ in celda if celda[(r, _)] == modelo}))
    c0, c1 = min(c for _, c in porId[uno]), max(c for _, c in porId[uno])
    libres_ = [r for r in filas_ if not any((r, c) in pos or (r, c) in labs or (r, c) in conTexto for c in range(c0, c1+1))]
    if not libres_: continue
    cells = [(r, c) for r in libres_ for c in range(c0, c1+1)]
    for p in cells: val[p] = 2
    info[i] = {"id": i, "calle": calle, "num": 0, "suf": "", "mod": mod}; porId[i] = cells; deSobre.add(i); porLogica.add(i)
if porLogica: print("puestos por lógica:", ", ".join(sorted(porLogica)))
om = [dict(info[i], color=color(cells), c=corridas(cells), **({"sobre": 1} if i in deSobre else {}), **({"aprox": 1} if i in porLogica else {})) for i, cells in porId.items()]
og = [{"color": color(g), "c": corridas(g)} for g in grupos]
sinBloque = sorted(set(info) - set(porId))
if sinBloque: print("rótulos sin posiciones:", ", ".join(sinBloque))
# el piso: rectángulos de un mismo color [col_ini, col_fin, fila_ini, fila_fin, color]
colores = sorted(set(fill.values())); ci = {c: i for i, c in enumerate(colores)}
rows = collections.defaultdict(list)
for (r, c), col in fill.items(): rows[r].append((c, col))
runs = []
for r, l in rows.items():
    l.sort(); s_ = None
    for c, col in l+[(10**6, None)]:
        if s_ and (c != s_[1]+1 or col != s_[2]): runs.append([s_[0], s_[1], r, r, ci[s_[2]]]); s_ = None
        if col is None: break
        if s_ is None: s_ = [c, c, col]
        else: s_[1] = c
runs.sort(key=lambda p: (p[0], p[1], p[4], p[2])); piso = []
for p in runs:
    q = piso[-1] if piso else None
    if q and q[0] == p[0] and q[1] == p[1] and q[4] == p[4] and q[3] == p[2]-1: q[3] = p[3]
    else: piso.append(list(p))
X1 = xs[max(p[1] for p in piso)]*SX; Z1 = zs[max(p[3] for p in piso)]*SZ
plano = {"version": 2, "fuente": "PROPUESTA_LAYOUT_2026_CD_38 · LAYOUT BAQ ACTUALIZADO (dic 2026)", "ancho": round(X1, 1), "fondo": round(Z1, 1),
         "xs": [round(x*SX, 2) for x in xs], "zs": [round(z*SZ, 2) for z in zs], "colores": colores,
         "modulos": om, "grupos": og, "piso": [x for p in piso for x in p], "textos": textos}
# Un módulo, grupo o texto por línea: así los cambios del layout se leen en el historial (git) módulo por módulo.
j = lambda x: json.dumps(x, separators=(",", ":"), ensure_ascii=False)
lineas = ["{" + ",".join(f'"{k}":{j(v)}' for k, v in plano.items() if k not in ("modulos", "grupos", "textos", "piso"))]
for k in ("modulos", "grupos", "textos"): lineas.append(f',"{k}":[\n' + ",\n".join(j(x) for x in plano[k]) + "\n]")
lineas.append(f',"piso":{j(plano["piso"])}}}')
open(dst, "w").write("\n".join(lineas) + "\n")
print(len(om), "módulos,", len(og), "grupos,", len(piso), "piso", X1, Z1)
