// Canh ngoai truong (che do kham pha): mat dat bao quanh, duong, nha, ho nuoc, bai co/san (OpenStreetMap,
// xu ly san bang tools/blender/uit_canh.py), cay ngoai truong, hang rao truong va xe chay tren duong.
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import Trees from "./Trees";
import { makeAoTexture, patchGroundMaterial } from "./groundFx";
import { O, hash2 } from "./data";

const coarse = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

// Shape trong mat XY (y = -z), xoay -90 do quanh X -> nam ngang
const shapeOf = (pts) => new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
function flatGeometry(polys, y, color) {
  const list = polys
    .filter((p) => p.length > 2)
    .map((p) => {
      const g = new THREE.ShapeGeometry(shapeOf(p));
      g.rotateX(-Math.PI / 2);
      g.translate(0, y, 0);
      return g.index ? g.toNonIndexed() : g;
    });
  if (!list.length) return null;
  const g = mergeGeometries(list);
  if (color) paint(g, color);
  return g;
}
function paint(g, color) {
  const c = new THREE.Color(color), n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
}
const layer = (k) => ({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -4 * k });

// Dai duong theo polyline (x, z), be rong w
function ribbon(pts, w, y) {
  const P = [];
  const n = pts.length;
  const L = [], R = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const h = w / 2;
    L.push([pts[i][0] - dz * h, pts[i][1] + dx * h]);
    R.push([pts[i][0] + dz * h, pts[i][1] - dx * h]);
  }
  for (let i = 0; i < n - 1; i++) {
    const [l0, l1, r0, r1] = [L[i], L[i + 1], R[i], R[i + 1]];
    // thu tu dinh de mat huong len (khong bi bo khi ve mat sau)
    P.push(l0[0], y, l0[1], l1[0], y, l1[1], r0[0], y, r0[1], r0[0], y, r0[1], l1[0], y, l1[1], r1[0], y, r1[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  g.attributes.normal.array.forEach((_, i, arr) => (arr[i] = i % 3 === 1 ? 1 : 0));
  return g;
}

const ROAD_GROUP = (k) =>
  /^(motorway|trunk|primary|secondary|tertiary|construction)/.test(k) ? "lon" : /^(footway|path|steps|cycleway|platform|pedestrian)$/.test(k) ? "bo" : "nho";
const ROAD_STYLE = { lon: ["#8c919b", 3], nho: ["#a9acb2", 2], bo: ["#dccfb9", 1] };

const WALLS = ["#f1ead8", "#f6f3ec", "#efe2c4", "#dfe9ef", "#f2dcd2", "#e7ecd9"];
const ROOFS_LOW = ["#c4573f", "#b8644a", "#7fa6b8", "#d9d3c4", "#9aa9ad", "#c96b47"];
const ROOFS_TALL = ["#cfd2d4", "#bfc4c6", "#d8d4ca", "#b9c3c9", "#c9cfcf", "#d4cdc0"];

// Nha dan tu sinh (uit_canh.py, tu anh ve tinh): [x, z, mat tien, chieu sau, goc, cao, mau] -> hop gop chung
function houseGeometry(list, ground) {
  const tpl = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  tpl.translate(0, 0.5, 0);
  const TP = tpl.attributes.position.array, TN = tpl.attributes.normal.array;
  const nv = TP.length / 3;
  const P = new Float32Array(list.length * nv * 3), N = new Float32Array(list.length * nv * 3);
  const C = new Float32Array(list.length * nv * 3), T = new Float32Array(list.length * nv);
  const wall = new THREE.Color(), roof = new THREE.Color();
  list.forEach(([x, z, w, d, a, h, c], k) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    wall.set(WALLS[c % WALLS.length]);
    roof.set(ROOFS_LOW[(c * 7 + k) % ROOFS_LOW.length]);
    for (let i = 0; i < nv; i++) {
      const lx = TP[i * 3] * w, ly = TP[i * 3 + 1] * h, lz = TP[i * 3 + 2] * d;
      const o = (k * nv + i) * 3;
      P[o] = x + lx * ca + lz * sa;
      P[o + 1] = ground + ly;
      P[o + 2] = z - lx * sa + lz * ca;
      const nx = TN[i * 3], ny = TN[i * 3 + 1], nz = TN[i * 3 + 2];
      N[o] = nx * ca + nz * sa;
      N[o + 1] = ny;
      N[o + 2] = -nx * sa + nz * ca;
      const col = ny > 0.5 ? roof : wall;
      C[o] = col.r;
      C[o + 1] = col.g;
      C[o + 2] = col.b;
      T[k * nv + i] = ground + h;
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  g.setAttribute("color", new THREE.BufferAttribute(C, 3));
  g.setAttribute("aTop", new THREE.BufferAttribute(T, 1));
  g.computeBoundingSphere();
  return g;
}

// Nha: lang tru theo mat bang OSM; cua so ve bang shader (tang 3,4 m, o 2,6 m)
function buildingGeometry(list, ground) {
  const geos = [];
  for (const b of list) {
    if (b.p.length < 3) continue;
    const g0 = new THREE.ExtrudeGeometry(shapeOf(b.p), { depth: b.h, bevelEnabled: false });
    g0.rotateX(-Math.PI / 2);
    g0.translate(0, ground, 0);
    const g = g0.index ? g0.toNonIndexed() : g0;
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3), top = new Float32Array(n);
    const wall = new THREE.Color(WALLS[b.c % WALLS.length]);
    const roof = new THREE.Color((b.h > 12 ? ROOFS_TALL : ROOFS_LOW)[b.c % 6]);
    const nrm = g.attributes.normal;
    for (let i = 0; i < n; i++) {
      const c = Math.abs(nrm.getY(i)) > 0.5 ? roof : wall;
      col.set([c.r, c.g, c.b], i * 3);
      top[i] = ground + b.h;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aTop", new THREE.BufferAttribute(top, 1));
    g.deleteAttribute("uv");
    geos.push(g);
  }
  return geos.length ? mergeGeometries(geos) : null;
}

function buildingMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aTop;\nvarying vec3 vWp; varying vec3 vWn; varying float vTop;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n  vWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vWn = normal; vTop = aTop;",
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWp; varying vec3 vWn; varying float vTop;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  if (abs(vWn.y) < 0.5) {
    float u = abs(vWn.x) > abs(vWn.z) ? vWp.z : vWp.x;
    float fy = vWp.y + 1.0;
    float cell = fract(u / 2.6), row = fract(fy / 3.4);
    float win = step(0.22, cell) * step(cell, 0.78) * step(0.32, row) * step(row, 0.78);
    win *= step(1.2, fy) * step(vWp.y, vTop - 0.9);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.45, 0.52), win * 0.75);
    // chan tuong toi hon mot chut, mep mai sang
    diffuseColor.rgb *= mix(0.82, 1.0, smoothstep(0.0, 2.5, fy));
  }`,
      );
  };
  m.customProgramCacheKey = () => "nha-ngoai";
  return m;
}

// Hang rao quanh truong: chan tuong + song sat (anh alpha) + tru. Ho o nhung cho duong/loi di cat qua bien.
function fenceParts(edge, grid) {
  const walls = [], bars = [], posts = [];
  const n = edge.length;
  const mx = edge.reduce((s, p) => s + p[0], 0) / n, mz = edge.reduce((s, p) => s + p[1], 0) / n;
  for (let k = 0; k < n; k++) {
    const [x0, z0] = edge[k], [x1, z1] = edge[(k + 1) % n];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const dx = (x1 - x0) / len, dz = (z1 - z0) / len;
    // phia trong: huong ve tam
    let ix = -dz, iz = dx;
    if ((mx - x0) * ix + (mz - z0) * iz < 0) (ix = -ix), (iz = -iz);
    // danh dau cho ho: diem lui vao trong 2 m la duong / loi di
    const STEP = 1;
    const open = [];
    for (let t = 0; t <= len; t += STEP) {
      const px = x0 + dx * t + ix * 2.2, pz = z0 + dz * t + iz * 2.2;
      const kd = grid.kind(px, pz);
      open.push(kd === O.ROAD || kd === O.PATH || kd === O.COURT);
    }
    // bo ho qua ngan (< 3 m), noi rong ho them 1 m moi ben
    const ok = open.map((o, i) => {
      if (!o) return false;
      let a = i, b = i;
      while (a > 0 && open[a - 1]) a--;
      while (b < open.length - 1 && open[b + 1]) b++;
      return b - a >= 3;
    });
    const blocked = ok.map((_, i) => !ok.slice(Math.max(0, i - 1), i + 2).some(Boolean));
    let start = null;
    const flush = (t1) => {
      if (start === null) return;
      const a = start, b = t1;
      if (b - a > 0.5) {
        const y = grid.heightAt(x0 + dx * ((a + b) / 2) + ix * 0.8, z0 + dz * ((a + b) / 2) + iz * 0.8);
        walls.push({ a: [x0 + dx * a, z0 + dz * a], b: [x0 + dx * b, z0 + dz * b], y: Math.max(y, -1) });
        for (let t = a; t <= b + 0.01; t += 3.2) posts.push([x0 + dx * t, Math.max(y, -1), z0 + dz * t, Math.atan2(dz, dx)]);
      }
      start = null;
    };
    blocked.forEach((bk, i) => {
      const t = i * STEP;
      if (bk && start === null) start = t;
      if (!bk) flush(t);
    });
    flush(Math.min(blocked.length * STEP, len));
  }
  // dua ra hinh hoc
  const wallG = [], barG = [];
  for (const w of walls) {
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    const ang = Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]);
    const cx = (w.a[0] + w.b[0]) / 2, cz = (w.a[1] + w.b[1]) / 2;
    const g = new THREE.BoxGeometry(len, 0.7, 0.28);
    g.rotateY(-ang);
    g.translate(cx, w.y + 0.35, cz);
    wallG.push(g.index ? g.toNonIndexed() : g);
    const p = new THREE.PlaneGeometry(len, 1.45);
    // u lap theo chieu dai (moi 0,16 m mot song)
    const uv = p.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 0.16);
    p.rotateY(-ang);
    p.translate(cx, w.y + 0.7 + 0.72, cz);
    barG.push(p);
  }
  return {
    wall: wallG.length ? mergeGeometries(wallG) : null,
    bars: barG.length ? mergeGeometries(barG) : null,
    posts,
  };
}

function barsTexture() {
  const c = document.createElement("canvas");
  c.width = 16;
  c.height = 64;
  const x = c.getContext("2d");
  x.clearRect(0, 0, 16, 64);
  x.fillStyle = "#fff";
  x.fillRect(6, 0, 4, 64); // song dung
  x.fillRect(0, 2, 16, 4); // thanh ngang tren
  x.fillRect(0, 54, 16, 4); // thanh ngang duoi
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function Fence({ edge, grid }) {
  const parts = useMemo(() => fenceParts(edge, grid), [edge, grid]);
  const postRef = useRef();
  const tex = useMemo(barsTexture, []);
  useEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    parts.posts.forEach(([x, y, z, a], i) => {
      q.setFromEuler(e.set(0, -a, 0));
      m.compose(new THREE.Vector3(x, y + 1.05, z), q, new THREE.Vector3(1, 1, 1));
      postRef.current.setMatrixAt(i, m);
    });
    postRef.current.instanceMatrix.needsUpdate = true;
    postRef.current.computeBoundingSphere();
  }, [parts]);
  return (
    <group name="HangRao">
      {parts.wall && (
        <mesh geometry={parts.wall} castShadow receiveShadow>
          <meshLambertMaterial color="#f1e7cf" />
        </mesh>
      )}
      {parts.bars && (
        <mesh geometry={parts.bars} castShadow>
          <meshLambertMaterial color="#e9edf0" map={tex} alphaTest={0.5} side={THREE.DoubleSide} />
        </mesh>
      )}
      <instancedMesh ref={postRef} args={[null, null, parts.posts.length]} castShadow receiveShadow>
        <boxGeometry args={[0.36, 2.1, 0.36]} />
        <meshLambertMaterial color="#e8c35a" />
      </instancedMesh>
    </group>
  );
}

// ---------------------------------------------------------------- xe tren duong
const CAR_COLORS = ["#f4f4f2", "#d23b33", "#2f4f8f", "#1f1f24", "#c9ccd2", "#e9c24a", "#5d8fbf", "#8a3036"];
function carGeometry() {
  const body = new THREE.BoxGeometry(1.8, 0.75, 4.2);
  body.translate(0, 0.65, 0);
  const cab = new THREE.BoxGeometry(1.6, 0.6, 2.2);
  cab.translate(0, 1.3, -0.2);
  return { body, cab };
}
function bikeGeometry() {
  const g = new THREE.BoxGeometry(0.45, 1.5, 1.7);
  g.translate(0, 0.75, 0);
  return g;
}

function Traffic({ roads, ground }) {
  const lanes = useMemo(() => {
    const out = [];
    for (const r of roads) {
      if (!/^(trunk|primary|secondary|tertiary|residential|unclassified)/.test(r.k)) continue;
      const pts = r.p;
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const L = cum[cum.length - 1];
      if (L < 40) continue;
      const major = /^(trunk|primary|secondary)/.test(r.k);
      // Viet Nam di ben phai; duong 1 chieu: trai deu cac lan
      const dirs = r.o ? [1] : [1, -1];
      for (const d of dirs) out.push({ pts, cum, L, dir: d, w: r.w, major, oneway: !!r.o, weight: L * (major ? 3 : 0.6) });
    }
    return out;
  }, [roads]);
  const nCar = coarse ? 30 : 70, nBike = coarse ? 60 : 150;
  const agents = useMemo(() => {
    const total = lanes.reduce((s, l) => s + l.weight, 0);
    const pick = (u) => {
      let a = u * total;
      for (const l of lanes) if ((a -= l.weight) <= 0) return l;
      return lanes[lanes.length - 1];
    };
    const list = [];
    for (let i = 0; i < nCar + nBike; i++) {
      const u = hash2(i * 3.7, 11.3);
      const lane = pick(u);
      const bike = i >= nCar;
      const sideMax = lane.oneway ? lane.w / 2 - 1.2 : lane.w / 2 - 1;
      const off = bike ? sideMax * (0.55 + 0.4 * hash2(i, 5)) : lane.oneway ? (hash2(i, 9) - 0.5) * 2 * (sideMax - 1) : Math.min(1.9, sideMax);
      list.push({
        lane,
        s: hash2(i, 2.2) * lane.L,
        v: (bike ? 8 + hash2(i, 4) * 4 : 11 + hash2(i, 6) * 6) * (lane.major ? 1.2 : 0.6),
        off: Math.max(off, 0.6),
        bike,
        idx: bike ? i - nCar : i,
      });
    }
    return lanes.length ? list : [];
  }, [lanes, nCar, nBike]);
  const geo = useMemo(() => ({ ...carGeometry(), bike: bikeGeometry() }), []);
  const bodies = useRef(), cabs = useRef(), bikes = useRef();
  useEffect(() => {
    const c = new THREE.Color();
    agents.forEach((a) => {
      if (a.bike) bikes.current.setColorAt(a.idx, c.set(["#2b2d36", "#4a5568", "#8b2f2f", "#2d4a7a", "#3d3d3d"][a.idx % 5]));
      else bodies.current.setColorAt(a.idx, c.set(CAR_COLORS[a.idx % CAR_COLORS.length]));
    });
    [bodies, bikes].forEach((r) => {
      if (!r.current?.instanceColor) return;
      r.current.instanceColor.needsUpdate = true;
      r.current.material.needsUpdate = true; // bien dich lai de dung mau tung xe
    });
  }, [agents]);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const tmp = useMemo(() => ({ q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1) }), []);
  useFrame((_, dt) => {
    dt = Math.min(dt, 0.1);
    for (const a of agents) {
      const { lane } = a;
      a.s += a.v * dt;
      if (a.s > lane.L) a.s -= lane.L;
      const s = lane.dir > 0 ? a.s : lane.L - a.s;
      let i = 1;
      while (i < lane.cum.length - 1 && lane.cum[i] < s) i++;
      const p0 = lane.pts[i - 1], p1 = lane.pts[i];
      const segL = lane.cum[i] - lane.cum[i - 1] || 1;
      const t = (s - lane.cum[i - 1]) / segL;
      let dx = (p1[0] - p0[0]) / segL, dz = (p1[1] - p0[1]) / segL;
      if (lane.dir < 0) (dx = -dx), (dz = -dz);
      // ben phai theo huong di
      const x = p0[0] + (p1[0] - p0[0]) * t - dz * a.off;
      const z = p0[1] + (p1[1] - p0[1]) * t + dx * a.off;
      tmp.q.setFromEuler(tmp.e.set(0, Math.atan2(dx, dz), 0));
      m.compose(tmp.p.set(x, ground, z), tmp.q, tmp.s);
      if (a.bike) bikes.current.setMatrixAt(a.idx, m);
      else {
        bodies.current.setMatrixAt(a.idx, m);
        cabs.current.setMatrixAt(a.idx, m);
      }
    }
    [bodies, cabs, bikes].forEach((r) => r.current && (r.current.instanceMatrix.needsUpdate = true));
  });
  if (!agents.length) return null;
  return (
    <group name="Xe">
      <instancedMesh ref={bodies} args={[geo.body, null, nCar]} frustumCulled={false} castShadow>
        <meshLambertMaterial />
      </instancedMesh>
      <instancedMesh ref={cabs} args={[geo.cab, null, nCar]} frustumCulled={false}>
        <meshLambertMaterial color="#39434f" />
      </instancedMesh>
      <instancedMesh ref={bikes} args={[geo.bike, null, nBike]} frustumCulled={false}>
        <meshLambertMaterial />
      </instancedMesh>
    </group>
  );
}

export default function Ngoai({ data, canh }) {
  const G = data.ground;
  const geo = useMemo(() => {
    const [cx, cz] = data.center;
    // mat dat: vanh tron lon tru khuon vien (khuon vien da co nen GND_Base cung do cao)
    const outer = new THREE.Shape();
    outer.absarc(cx, -cz, 2400, 0, Math.PI * 2, false);
    outer.holes.push(new THREE.Path(canh.edge.map(([x, z]) => new THREE.Vector2(x, -z))));
    const ground = new THREE.ShapeGeometry(outer, 64);
    ground.rotateX(-Math.PI / 2);
    ground.translate(0, G, 0);
    const byKind = (k) => data.areas.filter((a) => a.k === k).map((a) => a.p);
    const areas = mergeGeometries(
      [
        flatGeometry(byKind("co"), G, "#8cc46a"),
        flatGeometry(byKind("rung"), G, "#6b9f52"),
        flatGeometry(byKind("san"), G, "#5ea956"),
        flatGeometry(byKind("dat"), G, "#cfb48d"),
      ].filter(Boolean),
    );
    const roads = {};
    for (const grp of ["lon", "nho", "bo"]) {
      const list = data.roads.filter((r) => ROAD_GROUP(r.k) === grp).map((r) => ribbon(r.p, r.w, G));
      roads[grp] = list.length ? mergeGeometries(list) : null;
    }
    const water = flatGeometry(data.water.map((w) => w.p), G);
    const houses = mergeGeometries([buildingGeometry(data.buildings, G), data.houses?.length ? houseGeometry(data.houses, G) : null].filter(Boolean));
    return { ground, areas, roads, water, houses };
  }, [data, canh, G]);

  const groundMat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: "#a4c784", roughness: 1 });
    const r = data.r + 80;
    const ao = makeAoTexture(data.trees, data.center[0] - r, data.center[1] - r, 2 * r, 2 * r, 1.5);
    patchGroundMaterial(m, "grass", ao);
    return m;
  }, [data]);
  const houseMat = useMemo(buildingMaterial, []);

  return (
    <group name="NgoaiTruong">
      <mesh geometry={geo.ground} material={groundMat} receiveShadow />
      {geo.areas && (
        <mesh geometry={geo.areas} receiveShadow>
          <meshLambertMaterial vertexColors {...layer(1)} />
        </mesh>
      )}
      {["bo", "nho", "lon"].map(
        (k) =>
          geo.roads[k] && (
            <mesh key={k} geometry={geo.roads[k]} receiveShadow>
              <meshLambertMaterial color={ROAD_STYLE[k][0]} {...layer(ROAD_STYLE[k][1] + 1)} />
            </mesh>
          ),
      )}
      {geo.water && (
        <mesh geometry={geo.water}>
          <meshPhongMaterial color="#5c9fc0" shininess={90} specular="#cfe8ff" {...layer(5)} />
        </mesh>
      )}
      {geo.houses && <mesh geometry={geo.houses} material={houseMat} castShadow receiveShadow />}
      <Fence edge={canh.edge} grid={canh.grid} />
      <Trees items={data.trees} hiDist={60} smallDist={0} maxDist={900} keep={45} shadowLo={false} />
      <Traffic roads={data.roads} ground={G} />
    </group>
  );
}
