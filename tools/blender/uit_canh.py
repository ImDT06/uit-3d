# Boi canh cho web: luoi mat dat (co / loi di / duong / toa), cay - bui - hoa trong truong,
# va canh ngoai truong (nha, duong, ho nuoc, cay) tu OpenStreetMap + anh ve tinh.
#
#   blender -b --factory-startup -P tools/blender/uit_canh.py -- <glb> <gis_cache> <out_dir> [debug_dir]
#
# Dau vao: mo hinh web (uit_myuit_nuong.glb), anh ve tinh Esri z18 (gis_cache/esri_18_*.jpg),
#          OSM quanh truong (gis_cache/osm/xung_quanh.json, tai bang Overpass, xem README).
# Dau ra (toa do three: x, y len, z = -y Blender):
#   canh.json       luoi + cay/bui/hoa trong truong (trang chu cung dung)
#   canh_luoi.png   luoi 0,5 m: R = loai o (+ co), G/B = do cao mat dat (cm + 500, 16 bit)
#   canh_ngoai.json canh ngoai truong (chi che do kham pha tai)
# Chay lai duoc; ket qua co dinh (seed co dinh).
import bpy, math, os, sys, json, glob, struct, zlib
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
GLB, GIS, OUT = ARGS[0], ARGS[1], ARGS[2]
DBG = ARGS[3] if len(ARGS) > 3 else None
os.makedirs(OUT, exist_ok=True)
if DBG:
    os.makedirs(DBG, exist_ok=True)

def log(*a):
    print("[CANH]", *a, flush=True)

# ---------------------------------------------------------------- toa do dia ly (giong uit_cleanup.py)
CENTER_LAT, CENTER_LON = 10.8700, 106.8030
M_LAT = 110574.0
M_LON = 111320.0 * math.cos(math.radians(CENTER_LAT))
def to_xy(lat, lon):
    return ((lon - CENTER_LON) * M_LON, (lat - CENTER_LAT) * M_LAT)

# ---------------------------------------------------------------- loai o luoi
VOID, GRASS, PATH, ROAD, COURT, BLD, PODIUM, OBST = 0, 1, 2, 3, 4, 5, 6, 7
COVER, OLDTREE = 8, 16          # co: duoi mai che loi di, duoi tan cay co san cua MyUIT
COURT_MATS = {"UIT_azure", "J05_Violet_Prism", "B03_Apricot_Glow", "UIT_main_blue", "UIT_suporting_blue"}
ROAD_MATS = {"M06_Steel_Smoke"}
CELL = 0.5

rng = np.random.default_rng(20261217)

# ---------------------------------------------------------------- mo hinh -> BVH
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
verts, polys, pinfo = [], [], []
base_pts = []
marks = {}
for o in bpy.data.objects:
    if o.name.startswith("MARK_"):
        marks[o.name] = (o.matrix_world.translation.x, o.matrix_world.translation.y)
    if o.type != "MESH" or o.name.startswith(("COL_", "ZONE_")):
        continue
    n = o.name
    kind = "base" if n.startswith("GND_Base") else "bld" if n.startswith("BLD_") else \
        "podium" if n.startswith("PODIUM") else "roof" if n.startswith("ROOF") else "map"
    me, mw = o.data, o.matrix_world
    off = len(verts)
    wv = [mw @ v.co for v in me.vertices]
    verts.extend(wv)
    if kind == "base":
        base_pts.extend((v.x, v.y) for v in wv)
    mats = [m.name.split(".")[0] if m else "" for m in me.materials]
    for p in me.polygons:
        polys.append([off + i for i in p.vertices])
        pinfo.append((kind, mats[p.material_index] if mats else ""))
bvh = BVHTree.FromPolygons(verts, polys, all_triangles=False)
log("BVH", len(polys), "mat")

def hull(pts):
    pts = sorted(set((round(x, 2), round(y, 2)) for x, y in pts))
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0:
            up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]

EDGE = hull(base_pts)   # bien khuon vien (Blender xy, nguoc chieu kim dong ho)

def inside_poly(x, y, poly):
    """x, y: mang numpy. Chan-le (even-odd)."""
    res = np.zeros(np.shape(x), bool)
    n = len(poly)
    for k in range(n):
        x1, y1 = poly[k]
        x2, y2 = poly[(k + 1) % n]
        cond = (y1 > y) != (y2 > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            xi = (x2 - x1) * (y - y1) / (y2 - y1 + 1e-12) + x1
        res ^= cond & (x < xi)
    return res

def dist_edge(x, y, poly):
    """khoang cach tu diem toi canh da giac (m)"""
    d = np.full(np.shape(x), np.inf)
    n = len(poly)
    for k in range(n):
        ax, ay = poly[k]
        bx, by = poly[(k + 1) % n]
        dx, dy = bx - ax, by - ay
        t = np.clip(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1)
        d = np.minimum(d, np.hypot(x - ax - t * dx, y - ay - t * dy))
    return d

# ---------------------------------------------------------------- do mat dat bang tia chieu tu tren xuong
bx = [p[0] for p in EDGE]; by = [p[1] for p in EDGE]
X0, X1 = math.floor(min(bx)) - 1, math.ceil(max(bx)) + 1
Y0, Y1 = math.floor(min(by)) - 1, math.ceil(max(by)) + 1
W, H = int((X1 - X0) / CELL), int((Y1 - Y0) / CELL)
cls = np.zeros((H, W), np.uint8)
flg = np.zeros((H, W), np.uint8)
hgt = np.full((H, W), -1.0, np.float32)
down = Vector((0, 0, -1))
for j in range(H):
    y = Y1 - (j + 0.5) * CELL           # hang j: tu bac xuong nam (three z tang dan)
    for i in range(W):
        x = X0 + (i + 0.5) * CELL
        z = 90.0
        c, f, gz = VOID, 0, -1.0
        for _ in range(10):
            loc, nor, idx, _d = bvh.ray_cast(Vector((x, y, z)), down, 200.0)
            if loc is None:
                break
            kind, mat = pinfo[idx]
            flat = abs(nor.z) > 0.8
            if kind == "base":
                gz = loc.z; break
            if kind == "bld":
                c, gz = BLD, loc.z; break
            if kind == "roof":
                f |= COVER; z = loc.z - 0.02; continue
            if kind == "podium":
                c, gz = PODIUM, loc.z; break
            if mat == "Color_C08" or (mat == "Color_E08" and (not flat or loc.z > 3.2)):
                f |= OLDTREE; z = loc.z - 0.02; continue
            gz = loc.z
            if not flat:
                c = OBST
            elif mat == "Color_E08":
                c = GRASS
            elif mat in ROAD_MATS:
                c = ROAD
            elif mat in COURT_MATS:
                c = COURT
            else:
                c = PATH
            break
        cls[j, i], flg[j, i], hgt[j, i] = c, f, gz
    if j % 200 == 0:
        log("luoi", j, "/", H)

# o cao bat thuong so voi xung quanh (mat ghe, nap den...) -> vat can
def box_mean(a, r):
    """trung binh trong o vuong (2r+1)^2 bang tong tich luy"""
    p = np.pad(a, r + 1, mode="edge").astype(np.float64)
    s = p.cumsum(0).cumsum(1)
    k = 2 * r + 1
    out = s[k:, k:] - s[:-k, k:] - s[k:, :-k] + s[:-k, :-k]
    return (out / (k * k))[: a.shape[0], : a.shape[1]]
ground = np.isin(cls, (GRASS, PATH, ROAD, COURT))
med = box_mean(np.where(ground, hgt, 0), 4) / np.maximum(box_mean(ground.astype(np.float32), 4), 1e-3)
spike = ground & (hgt > med + 0.6)
cls[spike] = OBST
log("loai o", {k: int((cls == k).sum()) for k in range(8)})

# ---------------------------------------------------------------- anh ve tinh -> xac suat co tan cay
N = 2 ** 18
tiles = sorted(glob.glob(os.path.join(GIS, "esri_18_*.jpg")))
txs = sorted({int(os.path.basename(t).split("_")[2]) for t in tiles})
tys = sorted({int(os.path.basename(t).split("_")[3].split(".")[0]) for t in tiles})
TX0, TY0 = txs[0], tys[0]
MW, MH = len(txs) * 256, len(tys) * 256
mosaic = np.zeros((MH, MW, 3), np.float32)
for t in tiles:
    _, _, tx, ty = os.path.splitext(os.path.basename(t))[0].split("_")
    img = bpy.data.images.load(t)
    px = np.array(img.pixels[:], np.float32).reshape(256, 256, 4)[::-1, :, :3]  # dong tren cung truoc
    oy, ox = (int(ty) - TY0) * 256, (int(tx) - TX0) * 256
    mosaic[oy:oy + 256, ox:ox + 256] = px
    bpy.data.images.remove(img)
r_, g_, b_ = mosaic[..., 0], mosaic[..., 1], mosaic[..., 2]
lum = (r_ + g_ + b_) / 3
exg = 2 * g_ - r_ - b_
# do gon (cay co vom, bong -> sang toi xen ke; co/san bang phang)
lstd = np.sqrt(np.maximum(box_mean(lum ** 2, 2) - box_mean(lum, 2) ** 2, 0))
treepx = (exg > 0.035) & (lum < 0.36) & ((lstd > 0.035) | (lum < 0.24))
treeprob = box_mean(treepx.astype(np.float32), 3)         # ~4 m
treewide = box_mean(treepx.astype(np.float32), 14)        # ~17 m: mat do vung (bu sai lech mo hinh / ve tinh)

def sat_uv(x, y):
    lon = x / M_LON + CENTER_LON
    lat = np.radians(y / M_LAT + CENTER_LAT)
    u = ((lon + 180) / 360 * N - TX0) * 256
    v = ((1 - np.arcsinh(np.tan(lat)) / math.pi) / 2 * N - TY0) * 256
    return u, v

def sample(arr, x, y):
    u, v = sat_uv(x, y)
    iu = np.clip(u.astype(int), 0, MW - 1)
    iv = np.clip(v.astype(int), 0, MH - 1)
    return arr[iv, iu]

# ---------------------------------------------------------------- nhieu gia tri (value noise) cho cum cay
def vnoise(x, y, scale, seed):
    r = np.random.default_rng(seed)
    lat = r.random((256, 256)).astype(np.float32)
    fx, fy = x / scale + 1000, y / scale + 1000
    ix, iy = np.floor(fx).astype(int), np.floor(fy).astype(int)
    tx, ty = fx - ix, fy - iy
    tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
    a = lat[iy % 256, ix % 256]; b = lat[iy % 256, (ix + 1) % 256]
    c = lat[(iy + 1) % 256, ix % 256]; d = lat[(iy + 1) % 256, (ix + 1) % 256]
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty

def fbm(x, y, scale, seed):
    return (vnoise(x, y, scale, seed) * 0.6 + vnoise(x, y, scale / 2.3, seed + 1) * 0.3 + vnoise(x, y, scale / 5.1, seed + 2) * 0.1)

# ---------------------------------------------------------------- truong khoang cach tren luoi
def dist_to(mask, maxm):
    k = int(maxm / CELL)
    d = np.full(mask.shape, maxm + 1, np.float32)
    d[mask] = 0
    cur = mask.copy()
    for s in range(1, k + 1):
        nb = cur.copy()
        nb[1:, :] |= cur[:-1, :]; nb[:-1, :] |= cur[1:, :]
        nb[:, 1:] |= cur[:, :-1]; nb[:, :-1] |= cur[:, 1:]
        if s % 2 == 0:  # xen ke 4/8 lang gieng -> khoang cach gan tron (bat giac)
            nb[1:, 1:] |= cur[:-1, :-1]; nb[:-1, :-1] |= cur[1:, 1:]
            nb[1:, :-1] |= cur[:-1, 1:]; nb[:-1, 1:] |= cur[1:, :-1]
        d[nb & ~cur] = s * CELL
        cur = nb
    return d

gx = X0 + (np.arange(W) + 0.5) * CELL
gy = Y1 - (np.arange(H) + 0.5) * CELL
GX, GY = np.meshgrid(gx, gy)
grass = (cls == GRASS) & ((flg & COVER) == 0)
d_non = dist_to(~grass, 14)
d_bld = dist_to(np.isin(cls, (BLD, PODIUM)), 14)
d_road = dist_to(cls == ROAD, 8)
d_path = dist_to(np.isin(cls, (PATH, COURT)), 8)
d_old = dist_to((flg & OLDTREE) > 0, 6)
d_edge = dist_edge(GX, GY, EDGE)

# ---------------------------------------------------------------- rai diem (Poisson dia, nem phi tieu)
class Spacing:
    def __init__(self, bucket):
        self.b, self.g = bucket, {}
    def ok(self, x, y, r):
        bx, by = int(x // self.b), int(y // self.b)
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for (px, py, pr) in self.g.get((bx + i, by + j), ()):
                    if (px - x) ** 2 + (py - y) ** 2 < max(r, pr) ** 2:
                        return False
        return True
    def add(self, x, y, r):
        self.g.setdefault((int(x // self.b), int(y // self.b)), []).append((x, y, r))

def jitter(n):
    return (rng.random(n) - 0.5) * CELL

TRON, CAO, PHUONG, CAU, BUI, HOA = 0, 1, 2, 3, 4, 5
trees = []      # (loai, x, y(Blender), z mat dat, ti le, goc, mau)
sp_big = Spacing(16)

def ground_at(i, j):
    return float(hgt[j, i])

# 1) hang cay doc duong nhua
cand = np.argwhere(grass & (d_road >= 2.5) & (d_road <= 3.5) & (d_bld >= 4.5) & (d_non >= 1.2) & (d_old >= 3) & (d_edge >= 2))
rng.shuffle(cand)
row_species = fbm(GX, GY, 60, 7)
for j, i in cand:
    x, y = gx[i] + rng.uniform(-0.2, 0.2), gy[j] + rng.uniform(-0.2, 0.2)
    if not sp_big.ok(x, y, 8.5):
        continue
    sp_big.add(x, y, 8.5)
    sp = CAO if row_species[j, i] > 0.5 else TRON
    trees.append((sp, x, y, ground_at(i, j), float(rng.uniform(0.85, 1.08)), float(rng.uniform(0, 360)), int(rng.integers(0, 4))))
n_row = len(trees)

# 2) cay rai theo mat do tan cay tren anh ve tinh (lam mo ~17 m) + nhieu tao cum
sat = sample(treewide, GX, GY)
noise = fbm(GX, GY, 38, 11)
dens = np.clip(0.12 + 1.25 * sat, 0, 1) * np.clip(0.35 + 1.1 * noise, 0, 1.2)
dens = np.clip(dens, 0, 1)
cand = np.argwhere(grass & (d_non >= 1.6) & (d_bld >= 5) & (d_old >= 3.2) & (d_edge >= 2.5))
cand = cand[rng.random(len(cand)) < 0.25]       # bot diem thu (luoi 0,5 m qua day)
rng.shuffle(cand)
mix_noise = fbm(GX, GY, 45, 23)
for j, i in cand:
    dn = dens[j, i]
    if rng.random() > dn ** 0.8:
        continue
    r = 15 - 9.5 * dn
    x, y = gx[i] + rng.uniform(-0.25, 0.25), gy[j] + rng.uniform(-0.25, 0.25)
    if not sp_big.ok(x, y, r * 0.5 + 2.6):
        continue
    sp_big.add(x, y, r * 0.5 + 2.6)
    u = rng.random()
    m = mix_noise[j, i]
    near_path = d_path[j, i] < 5
    if near_path and u < 0.12:
        sp = CAU
    elif u < 0.12 + 0.1 * (1 - dn):
        sp = PHUONG
    elif m > 0.55:
        sp = CAO if u < 0.75 else TRON
    else:
        sp = TRON if u < 0.75 else CAO
    s = float(rng.uniform(0.85, 1.15) + 0.25 * dn)
    trees.append((sp, x, y, ground_at(i, j), s, float(rng.uniform(0, 360)), int(rng.integers(0, 4))))
log("cay trong truong", len(trees), "( hang cay", n_row, ")")

# 3) bui cay doc mep loi di / chan toa, thanh tung doan (nhieu cat doan)
small = []
sp_small = Spacing(4)
hedge = fbm(GX, GY, 22, 31)
cand = np.argwhere(grass & (d_non >= 0.4) & (d_non <= 1.1) & ((d_path <= 1.6) | (d_bld <= 1.8)) & (hedge > 0.5) & (d_old >= 1.2))
rng.shuffle(cand)
for j, i in cand:
    x, y = gx[i] + jitter(1)[0], gy[j] + jitter(1)[0]
    if not sp_small.ok(x, y, 1.35):
        continue
    sp_small.add(x, y, 1.35)
    small.append((BUI, x, y, ground_at(i, j), float(rng.uniform(0.7, 1.2)), float(rng.uniform(0, 360)), int(rng.integers(0, 4))))
# bui le trong bai co (quanh goc cay, mep rung)
cand = np.argwhere(grass & (d_non >= 1.5) & (dens > 0.45) & (d_edge >= 2))
cand = cand[rng.random(len(cand)) < 0.02]
for j, i in cand:
    x, y = gx[i], gy[j]
    if not sp_small.ok(x, y, 2.5) or not sp_big.ok(x, y, 1.8):
        continue
    sp_small.add(x, y, 2.5)
    small.append((BUI, x, y, ground_at(i, j), float(rng.uniform(0.8, 1.5)), float(rng.uniform(0, 360)), int(rng.integers(0, 4))))
# 4) hoa thanh tung luong canh loi di
flowerbed = fbm(GX, GY, 18, 41)
cand = np.argwhere(grass & (d_path >= 0.4) & (d_path <= 1.4) & (flowerbed > 0.62) & (d_old >= 1))
rng.shuffle(cand)
bed_color = (fbm(GX, GY, 9, 47) * 5).astype(int) % 5
for j, i in cand:
    x, y = gx[i] + jitter(1)[0], gy[j] + jitter(1)[0]
    if not sp_small.ok(x, y, 0.7):
        continue
    sp_small.add(x, y, 0.7)
    small.append((HOA, x, y, ground_at(i, j), float(rng.uniform(0.8, 1.2)), float(rng.uniform(0, 360)), int(bed_color[j, i])))
log("bui + hoa", len(small))

# ---------------------------------------------------------------- xuat luoi PNG (khong nen mat du lieu)
def write_png(path, arr):
    h, w, _ = arr.shape
    raw = b"".join(b"\x00" + arr[y].tobytes() for y in range(h))
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    with open(path, "wb") as fh:
        fh.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
                 + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))

hcm = np.clip(np.round((hgt + 5) * 100), 0, 65535).astype(np.uint32)
png = np.zeros((H, W, 3), np.uint8)
png[..., 0] = cls | flg
png[..., 1] = hcm >> 8
png[..., 2] = hcm & 255
write_png(os.path.join(OUT, "canh_luoi.png"), png)

def pack(items):
    out = []
    for sp, x, y, z, s, a, c in items:
        out += [sp, round(x, 2), round(z, 2), round(-y, 2), round(s, 2), int(a), c]
    return out

edge3 = [[round(x, 2), round(-y, 2)] for x, y in EDGE]
canh = {
    "v": 1,
    "grid": {"x0": X0, "z0": -Y1, "cell": CELL, "w": W, "h": H, "file": "canh_luoi.png"},
    "edge": edge3,
    "gates": {k: [round(v[0], 2), round(-v[1], 2)] for k, v in marks.items()},
    "trees": pack(trees),
    "small": pack(small),
}
with open(os.path.join(OUT, "canh.json"), "w") as fh:
    json.dump(canh, fh, separators=(",", ":"))
log("canh.json", os.path.getsize(os.path.join(OUT, "canh.json")) // 1024, "KB")

# ---------------------------------------------------------------- ngoai truong: OSM
osm = json.load(open(os.path.join(GIS, "osm", "xung_quanh.json"), encoding="utf-8"))["elements"]
CX = float(np.mean([p[0] for p in EDGE])); CY = float(np.mean([p[1] for p in EDGE]))
R_OUT = 680.0                                   # ban kinh vung canh ngoai (m)

def proj(geom):
    return [to_xy(p["lat"], p["lon"]) for p in geom]

def in_campus(x, y, margin):
    x, y = np.asarray(x, float), np.asarray(y, float)
    return inside_poly(x, y, EDGE) | (dist_edge(x, y, EDGE) < margin)

def h01(s):
    """so gia ngau nhien co dinh theo id"""
    return ((s * 2654435761) % 4294967296) / 4294967296.0

ROAD_W = {"motorway": 22, "trunk": 11, "trunk_link": 6.5, "primary": 12, "primary_link": 6, "secondary": 10,
          "secondary_link": 6, "tertiary": 8, "tertiary_link": 5, "residential": 6, "unclassified": 6,
          "living_street": 4.5, "service": 4, "pedestrian": 4, "footway": 2, "path": 1.8, "steps": 2,
          "track": 3, "construction": 7, "cycleway": 2, "platform": 3}
buildings, roads, waters, areas = [], [], [], []
AREA_KIND = {"grass": "co", "meadow": "co", "park": "co", "pitch": "san", "forest": "rung", "stadium": "san",
             "cemetery": "co", "residential": None, "commercial": None, "construction": "dat"}
for e in osm:
    if e["type"] != "way" or "geometry" not in e:
        continue
    t = e.get("tags", {})
    pts = proj(e["geometry"])
    xs = np.array([p[0] for p in pts]); ys = np.array([p[1] for p in pts])
    if np.hypot(xs.mean() - CX, ys.mean() - CY) > R_OUT + 60:
        continue
    closed = len(pts) > 3 and pts[0] == pts[-1]
    if "building" in t and closed:
        if in_campus(xs.mean(), ys.mean(), 4):
            continue
        ring = pts[:-1]
        area = abs(sum(ring[k][0] * ring[(k + 1) % len(ring)][1] - ring[(k + 1) % len(ring)][0] * ring[k][1] for k in range(len(ring)))) / 2
        lv = t.get("building:levels")
        try:
            levels = float(lv)
        except (TypeError, ValueError):
            u = h01(e["id"])
            kind = t["building"]
            if kind in ("university", "school", "college", "dormitory", "apartments", "office", "hospital"):
                levels = 4 + int(u * 5)
            elif kind in ("commercial", "retail", "sports_hall", "church", "temple"):
                levels = 2 + int(u * 2)
            else:
                levels = 1 + int(u * (3 if area < 250 else 4))
        hgt_b = levels * 3.4 + 0.6
        if t["building"] == "roof":
            hgt_b = 4
        buildings.append({"p": [[round(x, 1), round(-y, 1)] for x, y in ring], "h": round(hgt_b, 1),
                          "k": t["building"], "c": int(h01(e["id"] + 7) * 6)})
    elif "highway" in t:
        w = ROAD_W.get(t["highway"])
        if not w:
            continue
        if t.get("area") == "yes":
            continue
        inside = in_campus(xs, ys, 2)
        # tach thanh cac doan nam ngoai truong
        seg = []
        for k, p in enumerate(pts):
            if inside[k]:
                if len(seg) > 1:
                    roads.append({"p": seg, "w": w, "k": t["highway"], "o": 1 if t.get("oneway") == "yes" else 0})
                seg = []
            else:
                seg.append([round(p[0], 1), round(-p[1], 1)])
        if len(seg) > 1:
            roads.append({"p": seg, "w": w, "k": t["highway"], "o": 1 if t.get("oneway") == "yes" else 0})
    elif t.get("natural") == "water" and closed:
        waters.append({"p": [[round(x, 1), round(-y, 1)] for x, y in pts[:-1]]})
    elif closed:
        kind = AREA_KIND.get(t.get("landuse") or t.get("leisure"))
        if kind and not in_campus(xs.mean(), ys.mean(), 0):
            areas.append({"p": [[round(x, 1), round(-y, 1)] for x, y in pts[:-1]], "k": kind})
log("OSM: nha", len(buildings), "duong", len(roads), "nuoc", len(waters), "vung", len(areas))

# ---------------------------------------------------------------- ngoai truong: cay theo anh ve tinh
OC = 1.0
ox = np.arange(CX - R_OUT, CX + R_OUT, OC); oy = np.arange(CY + R_OUT, CY - R_OUT, -OC)
OX, OY = np.meshgrid(ox, oy)
block = np.zeros(OX.shape, bool)
def fill_poly(poly3, grow=0.0):
    """poly3: [[x, z]] toa do three -> danh dau o luoi ngoai"""
    P = [(p[0], -p[1]) for p in poly3]
    xs_ = [p[0] for p in P]; ys_ = [p[1] for p in P]
    i0 = max(int((min(xs_) - grow - ox[0]) / OC), 0); i1 = min(int((max(xs_) + grow - ox[0]) / OC) + 2, len(ox))
    j0 = max(int((oy[0] - max(ys_) - grow) / OC), 0); j1 = min(int((oy[0] - min(ys_) + grow) / OC) + 2, len(oy))
    if i0 >= i1 or j0 >= j1:
        return
    sx, sy = OX[j0:j1, i0:i1], OY[j0:j1, i0:i1]
    m = inside_poly(sx, sy, P)
    if grow > 0:
        m |= dist_edge(sx, sy, P) < grow
    block[j0:j1, i0:i1] |= m
for b in buildings:
    fill_poly(b["p"], 1.5)
for w_ in waters:
    fill_poly(w_["p"], 1.0)
for a in areas:
    if a["k"] == "san":
        fill_poly(a["p"], 0.5)
for rd in roads:
    hw = rd["w"] / 2 + 1.6
    for k in range(len(rd["p"]) - 1):
        (ax, az), (bx_, bz) = rd["p"][k], rd["p"][k + 1]
        ay, by_ = -az, -bz
        i0 = max(int((min(ax, bx_) - hw - ox[0]) / OC), 0); i1 = min(int((max(ax, bx_) + hw - ox[0]) / OC) + 2, len(ox))
        j0 = max(int((oy[0] - max(ay, by_) - hw) / OC), 0); j1 = min(int((oy[0] - min(ay, by_) + hw) / OC) + 2, len(oy))
        if i0 >= i1 or j0 >= j1:
            continue
        sx, sy = OX[j0:j1, i0:i1], OY[j0:j1, i0:i1]
        dx, dy = bx_ - ax, by_ - ay
        t_ = np.clip(((sx - ax) * dx + (sy - ay) * dy) / max(dx * dx + dy * dy, 1e-6), 0, 1)
        block[j0:j1, i0:i1] |= np.hypot(sx - ax - t_ * dx, sy - ay - t_ * dy) < hw
block |= in_campus(OX, OY, 5)
block |= np.hypot(OX - CX, OY - CY) > R_OUT
d_campus = dist_edge(OX, OY, EDGE)

# ---------------------------------------------------------------- ngoai truong: nha dan tu sinh
# OSM thieu gan het nha dan quanh truong: o nao anh ve tinh la mai nha (khong phai cay; mai ton/be tong sang
# hoac ngoi do) thi dat nha ong, quay mat ra con duong gan nhat.
builtpx = (~treepx) & (exg < 0.06) & ((lum > 0.30) | (((r_ - g_) > 0.04) & (lum > 0.2)))
bprob = sample(box_mean(builtpx.astype(np.float32), 4), OX, OY)
segs = []
for rd in roads:
    if rd["k"] in ("footway", "path", "steps", "cycleway", "platform"):
        continue
    for k in range(len(rd["p"]) - 1):
        (ax, az), (bx_, bz) = rd["p"][k], rd["p"][k + 1]
        segs.append((ax, -az, bx_, -bz))
SB = 25.0
seg_bucket = {}
for si, (ax, ay, bx_, by_) in enumerate(segs):
    for gx_ in range(int(min(ax, bx_) // SB) - 1, int(max(ax, bx_) // SB) + 2):
        for gy_ in range(int(min(ay, by_) // SB) - 1, int(max(ay, by_) // SB) + 2):
            seg_bucket.setdefault((gx_, gy_), []).append(si)

def road_dir(x, y):
    best, ang = 1e9, None
    bx0, by0 = int(x // SB), int(y // SB)
    for i in (-2, -1, 0, 1, 2):
        for j in (-2, -1, 0, 1, 2):
            for si in seg_bucket.get((bx0 + i, by0 + j), ()):
                ax, ay, bx_, by_ = segs[si]
                dx, dy = bx_ - ax, by_ - ay
                L2 = dx * dx + dy * dy
                if L2 < 1e-6:
                    continue
                t = min(max(((x - ax) * dx + (y - ay) * dy) / L2, 0), 1)
                d = math.hypot(x - ax - t * dx, y - ay - t * dy)
                if d < best:
                    best, ang = d, math.atan2(dy, dx)
    return ang, best

houses = []
sp_h = Spacing(16)
cand = np.argwhere(~block & (bprob > 0.38) & (d_campus > 8))
cand = cand[rng.random(len(cand)) < 0.25]
rng.shuffle(cand)
for j, i in cand:
    if len(houses) >= 5000:
        break
    x, y = ox[i] + rng.uniform(-0.4, 0.4), oy[j] + rng.uniform(-0.4, 0.4)
    w, d = float(rng.uniform(4.2, 7.5)), float(rng.uniform(8, 16))
    rr = max(w, d) * 0.55 + 0.8
    if not sp_h.ok(x, y, rr):
        continue
    ang, dist = road_dir(x, y)
    if ang is None or dist > 80:
        ang = float(rng.uniform(0, math.pi))
    ca, sa = math.cos(ang), math.sin(ang)
    # mat tien (w) doc theo duong, chieu sau (d) vuong goc
    corners = [(x + ca * u * w / 2 - sa * v * d / 2, y + sa * u * w / 2 + ca * v * d / 2) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    bad = False
    for cx_, cy_ in corners + [(x, y)]:
        ii, jj = int((cx_ - ox[0]) / OC), int((oy[0] - cy_) / OC)
        if not (0 <= ii < len(ox) and 0 <= jj < len(oy)) or block[jj, ii]:
            bad = True
            break
    if bad:
        continue
    sp_h.add(x, y, rr)
    floors = int(rng.choice([1, 2, 3, 4, 5], p=[0.2, 0.33, 0.27, 0.14, 0.06]))
    houses.append([round(x, 1), round(-y, 1), round(w, 1), round(d, 1), round(ang, 3), round(floors * 3.3 + 0.5, 1), int(rng.integers(0, 6))])
    fill_poly([[cx_, -cy_] for cx_, cy_ in corners], 0.8)
log("nha dan tu sinh", len(houses))

oprob = sample(treeprob, OX, OY)
onoise = fbm(OX, OY, 30, 59)
out_trees = []
sp_out = Spacing(16)
cand = np.argwhere(~block & (oprob > 0.35))
cand = cand[rng.random(len(cand)) < 0.3]
rng.shuffle(cand)
for j, i in cand:
    p = oprob[j, i]
    # xa truong thi thua dan (suong mu da che bot): sat hang rao day nhu rung, ngoai 250 m cach gap ~2
    far = 1 + min(max(d_campus[j, i] - 60, 0) / 220, 1.6)
    r = (12 - 6 * p) * far
    x, y = ox[i] + rng.uniform(-0.4, 0.4), oy[j] + rng.uniform(-0.4, 0.4)
    if not sp_out.ok(x, y, r * 0.5 + 2.6):
        continue
    sp_out.add(x, y, r * 0.5 + 2.6)
    u = rng.random()
    sp = CAU if u < 0.06 else PHUONG if u < 0.13 else CAO if onoise[j, i] > 0.68 else TRON
    out_trees.append((sp, x, y, -1.0, float(rng.uniform(0.9, 1.4)), float(rng.uniform(0, 360)), int(rng.integers(0, 4))))
log("cay ngoai truong", len(out_trees))

ngoai = {"v": 1, "ground": -1.0, "center": [round(CX, 1), round(-CY, 1)], "r": R_OUT,
         "buildings": buildings, "houses": houses, "roads": roads, "water": waters, "areas": areas,
         "trees": pack(out_trees),
         "attr": "© OpenStreetMap contributors (ODbL)"}
with open(os.path.join(OUT, "canh_ngoai.json"), "w") as fh:
    json.dump(ngoai, fh, separators=(",", ":"))
log("canh_ngoai.json", os.path.getsize(os.path.join(OUT, "canh_ngoai.json")) // 1024, "KB")

# ---------------------------------------------------------------- anh kiem tra
if DBG:
    COL = np.array([[30, 30, 40], [120, 190, 90], [235, 225, 205], [120, 125, 140], [90, 140, 220],
                    [200, 90, 90], [220, 160, 80], [60, 60, 60]], np.uint8)
    img = COL[cls].copy()
    img[(flg & OLDTREE) > 0] = (img[(flg & OLDTREE) > 0] * 0.6).astype(np.uint8) + np.array([0, 40, 0], np.uint8)
    img[(flg & COVER) > 0] = [170, 200, 240]
    def dot(x, y, rad, col):
        i, j = int((x - X0) / CELL), int((Y1 - y) / CELL)
        rr = int(rad / CELL)
        j0, j1, i0, i1 = max(j - rr, 0), min(j + rr + 1, H), max(i - rr, 0), min(i + rr + 1, W)
        if j0 >= j1 or i0 >= i1:
            return
        yy, xx = np.mgrid[j0:j1, i0:i1]
        m = (yy - j) ** 2 + (xx - i) ** 2 <= rr * rr
        img[j0:j1, i0:i1][m] = col
    TC = {TRON: [20, 110, 40], CAO: [10, 70, 30], PHUONG: [230, 80, 40], CAU: [200, 200, 60], BUI: [40, 150, 60], HOA: [240, 90, 200]}
    for sp, x, y, z, s, a, c in trees:
        dot(x, y, 2.2 * s, TC[sp])
    for sp, x, y, z, s, a, c in small:
        dot(x, y, 0.5, TC[sp])
    write_png(os.path.join(DBG, "luoi_cay.png"), img)
    # canh ngoai: o bi chan (duong, nha OSM, nha tu sinh, truong) xam; nha tu sinh cam; cay xanh
    oi = np.full(OX.shape + (3,), 215, np.uint8)
    oi[block] = [120, 120, 130]
    def odot(x, y, rad, col):
        i, j = int((x - ox[0]) / OC), int((oy[0] - y) / OC)
        r0 = int(rad)
        oi[max(j - r0, 0):j + r0 + 1, max(i - r0, 0):i + r0 + 1] = col
    for hx, hz, *_ in houses:
        odot(hx, -hz, 2, [230, 140, 60])
    for sp, x, y, z, s, a, c in out_trees:
        odot(x, y, 2, [40, 140, 50])
    write_png(os.path.join(DBG, "ngoai.png"), oi)
    m8 = (mosaic * 255).astype(np.uint8)
    m8[treepx] = (m8[treepx] * 0.4 + np.array([255, 0, 255]) * 0.6).astype(np.uint8)
    write_png(os.path.join(DBG, "vetinh_tan_cay.png"), m8)
log("XONG")
