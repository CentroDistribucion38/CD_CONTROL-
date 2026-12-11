"""Genera el plano 3D de la AG22 · Bodega 38 desde la hoja «LAYOUT BAQ ACTUALIZADO» del Excel del layout.
Uso: python3 generar.py <excel.xlsx> <salida.json>
Cada celda con número (≤4) es una posición de estiba a piso; el número es su altura máxima.
Los bloques se nombran con el rótulo de módulo más cercano (A1, B30, ES4, P23...)."""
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
val, fill, labs, textos = {}, {}, [], []
re_m = re.compile(r"^(ES|[A-EP])(\d+)([AB]?)$")
for row in ws.iter_rows():
    for c in row:
        f = c.fill
        if f and f.fill_type == "solid":
            if f.fgColor.type == "rgb" and isinstance(f.fgColor.rgb, str) and f.fgColor.rgb not in ("00000000",): fill[(c.row, c.column)] = f.fgColor.rgb[2:].upper()
            elif f.fgColor.type == "theme": fill[(c.row, c.column)] = tint(TH[f.fgColor.theme], f.fgColor.tint or 0)
        v = c.value
        if isinstance(v, (int, float)): val[(c.row, c.column)] = v
        elif v is not None:
            t = str(v).strip()
            if re_m.match(t.upper()): labs.append((c.row, c.column, t.upper()))
            elif len(t) >= 2 and t != "|": textos.append([round(xs[c.column-1]*SX, 2), round(zs[c.row-1]*SZ, 2), t])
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
seen, comps = set(), []
for k in pos:
    if k in seen: continue
    st, comp = [k], []; seen.add(k)
    while st:
        r, c = st.pop(); comp.append((r, c))
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                n = (r+dr, c+dc)
                if n in pos and n not in seen: seen.add(n); st.append(n)
    comps.append(comp)
bb = [(min(p[0] for p in c), max(p[0] for p in c), min(p[1] for p in c), max(p[1] for p in c)) for c in comps]
# bloques verticales con varios rótulos (ES): se parten por los rótulos
porComp = collections.defaultdict(list)
for li, (lr, lc, t) in enumerate(labs):
    best = None
    for ci, (r0, r1, c0, c1) in enumerate(bb):
        if (r1-r0) <= (c1-c0) or len(comps[ci]) < 8 or not (r0-1 <= lr <= r1+1): continue
        dc = max(c0-lc, 0, lc-c1)
        if dc <= 2 and (best is None or dc < best[0]): best = (dc, ci)
    if best: porComp[best[1]].append(li)
partidos = {ci for ci, ls in porComp.items() if len(ls) >= 2}
pairs = []
for li, (lr, lc, t) in enumerate(labs):
    for ci, (r0, r1, c0, c1) in enumerate(bb):
        if len(comps[ci]) < 4 or ci in partidos: continue
        dr = max(r0-lr, 0, lr-r1); dc = max(c0-lc, 0, lc-c1)
        if dc <= 6 and dr <= 4: pairs.append((dc+2*dr+0.3*abs(lr-r0), li, ci))
pairs.sort(); la, ca = {}, {}
for li in [li for ci in partidos for li in porComp[ci]]: la[li] = -1
for d, li, ci in pairs:
    if li in la or ci in ca: continue
    la[li] = ci; ca[ci] = li
mods, grupos = [], []
for ci, c in enumerate(comps):
    if ci in partidos:
        ls = sorted(porComp[ci], key=lambda i: labs[i][0]); rows = [labs[i][0] for i in ls]
        for j, li in enumerate(ls):
            lo = rows[j] if j > 0 else -1; hi = rows[j+1] if j+1 < len(rows) else 10**9
            seg = [p for p in c if lo <= p[0] < hi]
            if seg: mods.append((labs[li][2], seg))
    elif ci in ca: mods.append((labs[ca[ci]][2], c))
    else: grupos.append(c)
def corridas(cells):
    """Las posiciones de un bloque por filas: [fila, col_ini, col_fin, altura×2] (la altura 3,5 se guarda como 7)."""
    out = []
    for r, c in sorted(cells):
        h = int(round(val[(r, c)]*2))
        if out and out[-1][0] == r and out[-1][2] == c-1 and out[-1][3] == h: out[-1][2] = c
        else: out.append([r, c, c, h])
    return [x for o in out for x in o]
def color(cells): return collections.Counter(fill.get(p, "D9D9D9") for p in cells).most_common(1)[0][0]
om = []
for t, seg in mods:
    m = re_m.match(t)
    om.append({"id": t, "calle": {"ES": "EST"}.get(m.group(1), m.group(1)), "num": int(m.group(2)), "suf": m.group(3), "color": color(seg), "c": corridas(seg)})
og = [{"color": color(g), "c": corridas(g)} for g in grupos]

# ── AJUSTE AL MAESTRO (dic 2026) ────────────────────────────────────────────────────────────────────────────
# El dibujo trae 15 módulos por lado en A, B y D (hasta el 30/32) y 21 en EST; el maestro y el piso tienen 36 y 27.
# Se redibuja cada lado con los del maestro sobre las MISMAS filas y columnas del dibujo (respetando el túnel),
# numerando igual que hoy: lado 1 bajando, lado 2 subiendo. Quedan con "conf": 1 = posición por confirmar en piso.
MAESTRO = {"A": 36, "B": 36, "D": 36, "EST": 27}
def filas(c):
    d = collections.defaultdict(list)
    for i in range(0, len(c), 4): d[c[i]].append(c[i+1:i+4])
    return d
def aplanar(d): return [x for r in sorted(d) for run in d[r] for x in [r]+run]
def redibujar(calle, total):
    ms = [m for m in om if m["calle"] == calle and not m["suf"]]
    if not ms: return
    pref = re_m.match(ms[0]["id"]).group(1)
    cen = lambda m: (lambda d: sum((run[0]+run[1])/2 for r in d for run in d[r]) / sum(len(d[r]) for r in d))(filas(m["c"]))
    cs = sorted(cen(m) for m in ms); corte = max(zip(cs, cs[1:]), key=lambda p: p[1]-p[0]); corte = (corte[0]+corte[1])/2
    lados = [[m for m in ms if cen(m) > corte], [m for m in ms if cen(m) <= corte]]   # lado 1 = el del módulo 1
    if not any(m["num"] == 1 for m in lados[0]): lados.reverse()
    n1 = (total+1)//2; nuevos = []
    for li, lado in enumerate(lados):
        tpl = {}
        for m in lado:
            for r, runs in filas(m["c"]).items(): tpl[r] = (runs, m["color"])
        rs = sorted(tpl); segs = [[rs[0], rs[0]]]
        for r in rs[1:]:
            if r - segs[-1][1] <= 4: segs[-1][1] = r
            else: segs.append([r, r])
        n = n1 if li == 0 else total-n1; L = [b-a+1 for a, b in segs]
        cuota = [n*l/sum(L) for l in L]; k = [int(q) for q in cuota]
        for i in sorted(range(len(L)), key=lambda i: cuota[i]-k[i], reverse=True)[:n-sum(k)]: k[i] += 1
        bloques = []
        for (a, b), nk, l in zip(segs, k, L):
            p = l/max(nk, 1)
            for j in range(nk):
                r0 = a+round(j*p); r1 = a+round((j+1)*p)-1
                if p >= 3.5 and r1 > r0: r1 -= 1
                bloques.append((r0, r1))
        bloques.sort(reverse=(li == 1))
        for j, (r0, r1) in enumerate(bloques):
            num = j+1 if li == 0 else n1+j+1; d = {}; cols = collections.Counter()
            for r in range(r0, r1+1):
                near = min(rs, key=lambda x: (abs(x-r), x)); d[r] = [list(x) for x in tpl[near][0]]; cols[tpl[near][1]] += 1
            nuevos.append({"id": f"{pref}{num}", "calle": calle, "num": num, "suf": "", "color": cols.most_common(1)[0][0], "c": aplanar(d), "conf": 1})
    om[:] = [m for m in om if m not in ms] + nuevos
for calle, total in MAESTRO.items(): redibujar(calle, total)
# P1–P13: los 13 bloques sin rótulo del muro de arriba, a la izquierda de P14 (en «Propuesta 3» llevan esa numeración).
arriba = sorted([g for g in og if g["color"] == "00B0F0" and g["c"][0] <= 10], key=lambda g: g["c"][1])
if len(arriba) == 13:
    for j, g in enumerate(arriba): om.append({"id": f"P{j+1}", "calle": "P", "num": j+1, "suf": "", "color": g["color"], "c": g["c"]})
    og = [g for g in og if g not in arriba]
# BAHÍA 1–5 del maestro = «BAHIA T1 1–5» del dibujo (las cajas rojas): se llenan por dentro a piso.
for lr, lc, t in [(c.row, c.column, str(c.value).strip().upper()) for row in ws.iter_rows() for c in row if isinstance(c.value, str)]:
    mb = re.match(r"^BAHIA T1 (\d)$", t)
    if not mb: continue
    roja = [(r, c) for (r, c), col in fill.items() if abs(r-lr) <= 5 and abs(c-lc) <= 25 and col in ("FF0000", "C00000")]
    if not roja: continue
    rset = set(roja); st = [min(roja, key=lambda p: abs(p[0]-lr)+abs(p[1]-lc))]; near = {st[0]}   # la caja roja de ese rótulo
    while st:
        r, c = st.pop()
        for q in ((r+1, c), (r-1, c), (r, c+1), (r, c-1)):
            if q in rset and q not in near: near.add(q); st.append(q)
    r0, r1 = min(p[0] for p in near), max(p[0] for p in near); c0, c1 = min(p[1] for p in near), max(p[1] for p in near)
    if r1-r0 < 2 or c1-c0 < 2: continue
    n = int(mb.group(1))
    om.append({"id": f"BAHIA{n}", "calle": "BAHIA", "num": n, "suf": "", "color": "D9D9D9", "c": [x for r in range(r0+1, r1) for x in (r, c0+1, c1-1, 4)], "conf": 1})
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
plano = {"version": 2, "fuente": "PROPUESTA_LAYOUT_2026_CD_38 · LAYOUT BAQ ACTUALIZADO · ajustado al maestro", "ancho": round(X1, 1), "fondo": round(Z1, 1),
         "xs": [round(x*SX, 2) for x in xs], "zs": [round(z*SZ, 2) for z in zs], "colores": colores,
         "modulos": om, "grupos": og, "piso": [x for p in piso for x in p], "textos": textos}
open(dst, "w").write(json.dumps(plano, separators=(",", ":"), ensure_ascii=False))
print(len(om), "módulos,", len(og), "grupos,", len(piso), "piso", X1, Z1)
