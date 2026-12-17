// Hinh cay tu sinh bang code (khong can file mo hinh): moi loai co ban gan (hi) va ban xa (lo).
// Tan la gom nhieu khoi cau meo; phap tuyen pha giua khoi va ca tan -> bong mem kieu "cay bong".
// Thuoc tinh: color (la: do sang gia AO, nhan voi mau tung cay; than: mau that), aLeaf (1 la, 0 than).
import * as THREE from "three";
import { SP } from "./data";

const ICO = [0, 1, 2].map((d) => new THREE.IcosahedronGeometry(1, d).attributes.position);
const UP = new THREE.Vector3(0, 1, 0);

function rng(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const h3 = (x, y, z, k) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + k * 13.3) * 43758.5453;
  return s - Math.floor(s);
};
const sstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

class Builder {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.l = [];
  }
  // khoi tan la: tam (x,y,z), ban kinh r, gian (sx,sy,sz); cc = tam ca tan, yr = [y thap, y cao] cua tan
  blob({ x, y, z, r, sx = 1, sy = 1, sz = 1, detail = 1, jit = 0.2, shade = 1, cc, yr, leaf = 1, color }) {
    const pos = ICO[detail];
    const key = x * 3.1 + y * 5.7 + z * 1.3;
    for (let k = 0; k < pos.count; k++) {
      const ux = pos.getX(k), uy = pos.getY(k), uz = pos.getZ(k);
      const j = 1 + (h3(ux, uy, uz, key) - 0.5) * 2 * jit;
      const px = x + ux * r * sx * j, py = y + uy * r * sy * j, pz = z + uz * r * sz * j;
      const v = new THREE.Vector3(px - cc[0], (py - cc[1]) * 1.25, pz - cc[2]).normalize();
      const nrm = new THREE.Vector3(ux, uy, uz).multiplyScalar(0.55).addScaledVector(v, 0.45);
      nrm.y += 0.22;
      nrm.normalize();
      this.p.push(px, py, pz);
      this.n.push(nrm.x, nrm.y, nrm.z);
      if (color) this.c.push(...color);
      else {
        const ao = (0.5 + 0.58 * sstep(yr[0], yr[1], py)) * shade;
        this.c.push(ao, ao, ao);
      }
      this.l.push(leaf);
    }
  }
  // doan than/canh: tu a toi b, ban kinh r0 (goc) -> r1 (ngon)
  limb(a, b, r0, r1, seg = 6, color = [0.42, 0.3, 0.22], dark = 0.75) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const dir = B.clone().sub(A);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
    g.translate(A.x, A.y, A.z);
    const ng = g.toNonIndexed();
    const P = ng.attributes.position, Nn = ng.attributes.normal;
    for (let k = 0; k < P.count; k++) {
      this.p.push(P.getX(k), P.getY(k), P.getZ(k));
      this.n.push(Nn.getX(k), Nn.getY(k), Nn.getZ(k));
      const t = sstep(a[1], b[1] + 0.01, P.getY(k));
      const m = dark + (1 - dark) * t;
      this.c.push(color[0] * m, color[1] * m, color[2] * m);
      this.l.push(0);
    }
  }
  // la cau / dua: dai co gan giua, cong xuong
  frond(base, ang, len, width, droop, seg = 5) {
    const d = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
    const side = new THREE.Vector3(-d.z, 0, d.x);
    const pts = [];
    for (let s = 0; s <= seg; s++) {
      const t = s / seg;
      const c = new THREE.Vector3(...base).addScaledVector(d, len * t);
      c.y += len * (0.35 * t - droop * t * t);
      const w = width * Math.sin(Math.PI * Math.min(t * 1.05 + 0.08, 1));
      pts.push([c.clone().addScaledVector(side, -w), c.clone().setY(c.y + w * 0.35), c.clone().addScaledVector(side, w), t]);
    }
    for (let s = 0; s < seg; s++) {
      const [l0, m0, r0, t0] = pts[s], [l1, m1, r1, t1] = pts[s + 1];
      const quad = (a, b, c2, d2, ta, tb) => {
        [a, b, c2, a, c2, d2].forEach((v, i) => {
          this.p.push(v.x, v.y, v.z);
          this.n.push(0, 1, 0);
          const t = [ta, tb, tb, ta, tb, ta][i];
          const ao = 0.65 + 0.4 * t;
          this.c.push(ao, ao, ao);
          this.l.push(1);
        });
      };
      quad(l0, l1, m1, m0, t0, t1);
      quad(m0, m1, r1, r0, t0, t1);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute("aLeaf", new THREE.Float32BufferAttribute(this.l, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// Tan tron nhieu khoi quanh mot tam
function canopy(b, { cy, rx, ry, n, rMain, rSide, detail, seed, flat = 1, yr }) {
  const R = rng(seed);
  const cc = [0, cy, 0];
  b.blob({ x: 0, y: cy, z: 0, r: rMain, sy: 0.85 * flat, detail, cc, yr });
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + R() * 0.6;
    const d = rx * (0.75 + R() * 0.35);
    b.blob({
      x: Math.cos(a) * d,
      y: cy + (R() - 0.35) * ry,
      z: Math.sin(a) * d,
      r: rSide * (0.8 + R() * 0.4),
      sy: 0.85 * flat,
      detail,
      cc,
      yr,
      shade: 0.92 + R() * 0.12,
    });
  }
}

const BARK = [0.45, 0.33, 0.24];
const BARK_GRAY = [0.62, 0.6, 0.55];

function tron(hi) {
  const b = new Builder();
  b.limb([0, 0, 0], [0.15, 3.6, 0.05], 0.34, 0.22, hi ? 7 : 5, BARK);
  if (hi) {
    b.limb([0.1, 2.9, 0], [1.3, 4.4, 0.4], 0.14, 0.08, 5, BARK);
    b.limb([0.05, 3.1, 0], [-1.1, 4.6, -0.6], 0.13, 0.07, 5, BARK);
    canopy(b, { cy: 5.4, rx: 1.75, ry: 1.3, n: 6, rMain: 2.35, rSide: 1.65, detail: 1, seed: 11, yr: [3.6, 7.6] });
    b.blob({ x: 0.3, y: 6.9, z: -0.2, r: 1.5, sy: 0.8, detail: 1, cc: [0, 5.4, 0], yr: [3.6, 7.6] });
  } else {
    b.blob({ x: 0, y: 5.5, z: 0, r: 3.1, sy: 0.78, detail: 1, jit: 0.16, cc: [0, 5.5, 0], yr: [3.4, 7.8] });
  }
  return b.build();
}

function cao(hi) {
  const b = new Builder();
  b.limb([0, 0, 0], [0.2, 10.5, 0.1], 0.42, 0.2, hi ? 7 : 5, BARK_GRAY, 0.7);
  if (hi) {
    b.limb([0.15, 8.4, 0], [1.4, 9.8, 0.3], 0.12, 0.07, 5, BARK_GRAY);
    b.limb([0.15, 8.8, 0], [-1.2, 10.4, -0.4], 0.12, 0.07, 5, BARK_GRAY);
    canopy(b, { cy: 11.2, rx: 1.5, ry: 1.2, n: 5, rMain: 1.95, rSide: 1.35, detail: 1, seed: 23, yr: [9.4, 13.4] });
    b.blob({ x: 1.6, y: 9.6, z: 0.5, r: 1.1, sy: 0.75, detail: 1, cc: [0, 11, 0], yr: [9, 13.4], shade: 0.9 });
  } else {
    b.blob({ x: 0, y: 11.2, z: 0, r: 2.6, sy: 0.8, detail: 1, jit: 0.16, cc: [0, 11.2, 0], yr: [9.2, 13.3] });
  }
  return b.build();
}

function phuong(hi) {
  const b = new Builder();
  b.limb([0, 0, 0], [0.1, 2.6, 0], 0.36, 0.26, hi ? 7 : 5, BARK);
  if (hi) {
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      b.limb([0.1, 2.4, 0], [Math.cos(a) * 2, 4.1, Math.sin(a) * 2], 0.16, 0.08, 5, BARK);
    }
    canopy(b, { cy: 4.7, rx: 2.5, ry: 0.5, n: 7, rMain: 2.3, rSide: 1.85, detail: 1, seed: 37, flat: 0.62, yr: [3.6, 6.2] });
  } else {
    b.blob({ x: 0, y: 4.7, z: 0, r: 4.1, sy: 0.38, detail: 1, jit: 0.14, cc: [0, 4.7, 0], yr: [3.4, 6.2] });
  }
  return b.build();
}

function cau(hi) {
  const b = new Builder();
  // than cong nhe, nhieu doan
  const segs = hi ? 5 : 2;
  let prev = [0, 0, 0];
  for (let s = 1; s <= segs; s++) {
    const t = s / segs;
    const cur = [0.35 * t * t, 8.6 * t, 0.1 * t];
    b.limb(prev, cur, 0.2 - 0.06 * (t - 1 / segs), 0.2 - 0.06 * t, hi ? 6 : 4, BARK_GRAY, 0.85);
    prev = cur;
  }
  const top = [0.35, 8.6, 0.1];
  b.limb(top, [0.36, 9.4, 0.1], 0.17, 0.13, hi ? 6 : 4, [0.42, 0.6, 0.3], 1);
  const n = hi ? 10 : 6;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + (k % 2) * 0.25;
    b.frond([0.36, 9.3, 0.1], a, 3.1 + (k % 3) * 0.3, 0.42, 0.85 + (k % 2) * 0.25, hi ? 5 : 3);
  }
  return b.build();
}

function bui(hi) {
  const b = new Builder();
  const cc = [0, 0.5, 0];
  if (hi) {
    b.blob({ x: 0, y: 0.55, z: 0, r: 0.75, sy: 0.8, detail: 1, cc, yr: [0, 1.2] });
    b.blob({ x: 0.6, y: 0.45, z: 0.2, r: 0.55, sy: 0.85, detail: 1, cc, yr: [0, 1.2] });
    b.blob({ x: -0.45, y: 0.42, z: -0.35, r: 0.55, sy: 0.85, detail: 1, cc, yr: [0, 1.2] });
  } else {
    b.blob({ x: 0, y: 0.5, z: 0, r: 0.95, sy: 0.62, detail: 0, jit: 0.1, cc, yr: [0, 1.1] });
  }
  return b.build();
}

// khom hoa: be la xanh (mau co dinh) + bong hoa (nhan mau tung khom)
function hoa() {
  const b = new Builder();
  const cc = [0, 0.3, 0];
  const LEAF = [0.3, 0.55, 0.22];
  b.blob({ x: 0, y: 0.22, z: 0, r: 0.38, sy: 0.65, detail: 0, cc, yr: [0, 0.5], leaf: 0, color: LEAF });
  const R = rng(91);
  for (let k = 0; k < 7; k++) {
    const a = R() * Math.PI * 2, d = R() * 0.3;
    b.blob({ x: Math.cos(a) * d, y: 0.4 + R() * 0.12, z: Math.sin(a) * d, r: 0.1, detail: 0, jit: 0.05, cc, yr: [0, 0.6], color: [1, 1, 1] });
  }
  return b.build();
}

// Thong tin tung loai: ban kinh than (va cham), ban kinh tan (bong AO tren dat), mau
export const SPECIES = {
  [SP.TRON]: {
    make: tron,
    trunk: 0.32,
    crown: 3.4,
    colors: ["#5d9c3a", "#69a641", "#4f8e36", "#78ae48"],
    bloom: [["#a98bc9", 0.025], ["#e2c652", 0.02]], // bang lang tim, hoang yen vang
  },
  [SP.CAO]: { make: cao, trunk: 0.4, crown: 2.8, colors: ["#4a8636", "#3f7d35", "#56903c", "#4d8a3a"] },
  [SP.PHUONG]: {
    make: phuong,
    trunk: 0.34,
    crown: 4.3,
    colors: ["#6cae45", "#77b64b", "#64a542", "#6faa44"],
    bloom: [["#d9573a", 0.16], ["#e7793a", 0.04]], // phuong do
  },
  [SP.CAU]: { make: cau, trunk: 0.22, crown: 2.2, colors: ["#6fae44", "#7bb84d", "#65a33f", "#74b247"] },
  [SP.BUI]: { make: bui, trunk: 0, crown: 1.1, colors: ["#4c8e39", "#5a9b40", "#3f8236", "#66a648"], small: true },
  [SP.HOA]: { make: () => hoa(), trunk: 0, crown: 0, colors: ["#ff6b8a", "#ffd23f", "#ff8c42", "#f6f2ff", "#c77dff"], small: true, single: true },
};

// Ban rat xa (> ~200 m): mot khoi tan tho + than 3 canh, ~30 tam giac
const FAR = {
  [SP.TRON]: { top: 3.6, r0: 0.3, blob: [0, 5.5, 3.1, 0.78] },
  [SP.CAO]: { top: 10.5, r0: 0.36, blob: [0, 11.2, 2.6, 0.8] },
  [SP.PHUONG]: { top: 2.6, r0: 0.32, blob: [0, 4.7, 4.1, 0.38] },
  [SP.CAU]: { top: 8.6, r0: 0.2, blob: [0.3, 9.2, 2.2, 0.35], color: BARK_GRAY },
};
function far(sp) {
  const f = FAR[sp];
  const b = new Builder();
  b.limb([0, 0, 0], [0, f.top, 0], f.r0, f.r0 * 0.7, 3, f.color || BARK);
  const [x, y, r, sy] = f.blob;
  b.blob({ x, y, z: 0, r, sy, detail: 0, jit: 0.08, cc: [x, y, 0], yr: [y - r * sy, y + r * sy] });
  return b.build();
}

const geoCache = new Map();
// level: "hi" | "lo" | "far"
export function speciesGeometry(sp, level) {
  const key = sp + level;
  if (!geoCache.has(key)) {
    const S = SPECIES[sp];
    geoCache.set(key, S.single ? S.make() : level === "far" ? far(sp) : S.make(level === "hi"));
  }
  return geoCache.get(key);
}
export const hasFar = (sp) => !!FAR[sp];
