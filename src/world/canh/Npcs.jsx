// Sinh vien di lai trong truong (che do kham pha): di theo loi di/duong cua luoi mat dat (A* tren o 1 m),
// toi truoc cac toa nha hoac mot diem bat ky, dung lai mot luc roi di tiep. Vai nhom dung noi chuyen o san.
// Chi chay hoat hinh nhung nguoi o gan camera.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { O } from "./data";

const coarse = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
const STRIDE = { nam: 1.3, nu: 1.05 };

// ---------------------------------------------------------------- luoi di bo 1 m
function navGrid(grid) {
  const W = Math.floor(grid.w / 2), H = Math.floor(grid.h / 2);
  const walk = new Uint8Array(W * H);
  const near = new Uint8Array(W * H); // sat toa nha (diem den)
  const ok = (c) => {
    const k = c & 7;
    return k === O.PATH || k === O.ROAD || k === O.COURT;
  };
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const a = (2 * j) * grid.w + 2 * i;
      const cs = [grid.code[a], grid.code[a + 1], grid.code[a + grid.w], grid.code[a + grid.w + 1]];
      walk[j * W + i] = cs.every(ok) ? 1 : 0;
    }
  for (let j = 2; j < H - 2; j++)
    for (let i = 2; i < W - 2; i++) {
      if (!walk[j * W + i]) continue;
      let b = false;
      for (let dj = -2; dj <= 2 && !b; dj++)
        for (let di = -2; di <= 2 && !b; di++) {
          const a = (2 * (j + dj)) * grid.w + 2 * (i + di);
          if ((grid.code[a] & 7) === O.BLD) b = true;
        }
      near[j * W + i] = b ? 1 : 0;
    }
  const cells = [], dests = [];
  for (let n = 0; n < W * H; n++) if (walk[n]) (cells.push(n), near[n] && dests.push(n));
  const cell = grid.cell * 2;
  return {
    W, H, walk, cells, dests, cell,
    pos: (n) => [grid.x0 + ((n % W) + 0.5) * cell, grid.z0 + (Math.floor(n / W) + 0.5) * cell],
    at: (x, z) => {
      const i = Math.floor((x - grid.x0) / cell), j = Math.floor((z - grid.z0) / cell);
      return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i;
    },
  };
}

// A* (8 huong), mang dung lai giua cac lan tim
function makeSearch(nav) {
  const N = nav.W * nav.H;
  const g = new Float32Array(N), from = new Int32Array(N), stamp = new Int32Array(N), closed = new Int32Array(N);
  let cur = 0;
  const heap = [], hv = [];
  const push = (n, f) => {
    heap.push(n);
    hv.push(f);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hv[p] <= hv[i]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      [hv[p], hv[i]] = [hv[i], hv[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const ln = heap.pop(), lv = hv.pop();
    if (heap.length) {
      heap[0] = ln;
      hv[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && hv[l] < hv[m]) m = l;
        if (r < heap.length && hv[r] < hv[m]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        [hv[m], hv[i]] = [hv[i], hv[m]];
        i = m;
      }
    }
    return top;
  };
  const { W, walk } = nav;
  return (s, t, limit = 40000) => {
    cur++;
    heap.length = hv.length = 0;
    const tx = t % W, ty = Math.floor(t / W);
    const hfun = (n) => {
      const dx = Math.abs((n % W) - tx), dy = Math.abs(Math.floor(n / W) - ty);
      return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
    };
    g[s] = 0;
    stamp[s] = cur;
    from[s] = -1;
    push(s, hfun(s));
    let it = 0;
    while (heap.length && it++ < limit) {
      const n = pop();
      if (n === t) {
        const path = [];
        for (let k = n; k !== -1; k = from[k]) path.push(k);
        return path.reverse();
      }
      if (closed[n] === cur) continue;
      closed[n] = cur;
      const x = n % W, y = Math.floor(n / W);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= nav.H) continue;
          const m = ny * W + nx;
          if (!walk[m]) continue;
          if (dx && dy && (!walk[y * W + nx] || !walk[ny * W + x])) continue;
          const ng = g[n] + (dx && dy ? 1.414 : 1);
          if (stamp[m] === cur && ng >= g[m]) continue;
          stamp[m] = cur;
          g[m] = ng;
          from[m] = n;
          push(m, ng + hfun(m) * 1.05);
        }
    }
    return null;
  };
}

// bo bot diem: giu diem xa nhat con nhin thang duoc (khong cat qua o khong di duoc)
function smooth(nav, path) {
  const P = path.map(nav.pos);
  const clear = (a, b) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let t = 0.4; t < L; t += 0.4) {
      const n = nav.at(a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L);
      if (n < 0 || !nav.walk[n]) return false;
    }
    return true;
  };
  const out = [P[0]];
  let i = 0;
  while (i < P.length - 1) {
    let j = Math.min(P.length - 1, i + 40);
    while (j > i + 1 && !clear(P[i], P[j])) j--;
    out.push(P[j]);
    i = j;
  }
  return out;
}

// ---------------------------------------------------------------- nguoi
function selfLit(model) {
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    const m = o.material;
    if (m.userData.selfLit) return;
    m.userData.selfLit = true;
    if (m.map) {
      m.emissiveMap = m.map;
      m.emissive.setScalar(1);
    } else if (!m.vertexColors) m.emissive.copy(m.color);
    m.emissiveIntensity = 0.16;
    m.needsUpdate = true;
  });
}

export default function Npcs({ grid }) {
  const nam = useGLTF(`${import.meta.env.BASE_URL}models/nv_nam.glb`);
  const nu = useGLTF(`${import.meta.env.BASE_URL}models/nv_nu.glb`);
  const nav = useMemo(() => navGrid(grid), [grid]);
  const search = useMemo(() => makeSearch(nav), [nav]);
  const group = useMemo(() => Object.assign(new THREE.Group(), { name: "SinhVien" }), []);

  const people = useMemo(() => {
    const nWalk = coarse ? 6 : 14, nStand = coarse ? 3 : 8;
    let seed = 4242;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const list = [];
    const spawn = (gender, standing, at) => {
      const src = gender === "nam" ? nam : nu;
      const model = clone(src.scene);
      selfLit(model);
      const dai = model.getObjectByName("ToDai");
      if (dai) dai.visible = r() < 0.6;
      const mixer = new THREE.AnimationMixer(model);
      const act = {};
      for (const clip of src.animations) {
        if (!["Walk", "Idle"].includes(clip.name)) continue;
        act[clip.name] = mixer.clipAction(clip);
        act[clip.name].play();
        act[clip.name].time = r() * clip.duration;
      }
      const root = new THREE.Group();
      root.add(model);
      const [x, z] = at;
      root.position.set(x, grid.heightAt(x, z), z);
      root.rotation.y = r() * Math.PI * 2;
      return {
        root, mixer, act, gender, standing,
        speed: (gender === "nam" ? 1.3 : 1.15) * (0.85 + r() * 0.3),
        path: null, idx: 0, wait: r() * 4, moving: 0, yaw: root.rotation.y,
      };
    };
    for (let i = 0; i < nWalk && nav.cells.length; i++) {
      const n = nav.cells[Math.floor(r() * nav.cells.length)];
      list.push(spawn(r() < 0.5 ? "nam" : "nu", false, nav.pos(n)));
    }
    // nhom dung noi chuyen: 2-3 nguoi quanh mot diem truoc toa nha, quay mat vao nhau
    for (let gI = 0; gI < nStand && nav.dests.length; ) {
      const c = nav.pos(nav.dests[Math.floor(r() * nav.dests.length)]);
      const k = 2 + (r() < 0.4 ? 1 : 0);
      for (let m = 0; m < k && gI < nStand; m++, gI++) {
        const a = (m / k) * Math.PI * 2 + r();
        const p = [c[0] + Math.cos(a) * 0.75, c[1] + Math.sin(a) * 0.75];
        const person = spawn(r() < 0.5 ? "nam" : "nu", true, p);
        person.yaw = person.root.rotation.y = Math.atan2(c[0] - p[0], c[1] - p[1]);
        list.push(person);
      }
    }
    return list;
  }, [nav, nam, nu, grid, group]);

  // gan vao canh khi mount, go ra khi unmount (StrictMode chay effect 2 lan: phai doi xung)
  useEffect(() => {
    people.forEach((p) => {
      group.add(p.root);
      Object.values(p.act).forEach((a) => a.play());
    });
    return () =>
      people.forEach((p) => {
        p.mixer.stopAllAction();
        group.remove(p.root);
      });
  }, [people, group]);

  useFrame(({ camera }, dt) => {
    dt = Math.min(dt, 0.1);
    let budget = 1; // toi da 1 lan tim duong moi khung hinh
    for (const p of people) {
      const pos = p.root.position;
      const d2 = (pos.x - camera.position.x) ** 2 + (pos.z - camera.position.z) ** 2;
      if (!p.standing) {
        if (!p.path) {
          p.wait -= dt;
          if (p.wait <= 0 && budget > 0) {
            budget--;
            const s = nav.at(pos.x, pos.z);
            const pool = Math.random() < 0.65 && nav.dests.length ? nav.dests : nav.cells;
            const t = pool[Math.floor(Math.random() * pool.length)];
            const raw = s >= 0 && nav.walk[s] ? search(s, t) : null;
            if (raw && raw.length > 4) {
              p.path = smooth(nav, raw);
              p.idx = 1;
            } else if (s < 0 || !nav.walk[s]) {
              // lac ra ngoai loi di: dua ve o di duoc gan nhat
              const n = nav.cells[Math.floor(Math.random() * nav.cells.length)];
              const [x, z] = nav.pos(n);
              pos.set(x, grid.heightAt(x, z), z);
            } else p.wait = 1;
          }
        }
        if (p.path) {
          const [tx, tz] = p.path[p.idx];
          const dx = tx - pos.x, dz = tz - pos.z, L = Math.hypot(dx, dz);
          if (L < 0.35) {
            if (++p.idx >= p.path.length) {
              p.path = null;
              p.wait = 2 + Math.random() * 7;
            }
          } else {
            const step = Math.min(L, p.speed * dt);
            pos.x += (dx / L) * step;
            pos.z += (dz / L) * step;
            const want = Math.atan2(dx, dz);
            let diff = want - p.yaw;
            diff = Math.atan2(Math.sin(diff), Math.cos(diff));
            p.yaw += diff * Math.min(1, dt * 6);
            p.root.rotation.y = p.yaw;
          }
          const gy = grid.heightAt(pos.x, pos.z);
          if (gy > -4) pos.y = THREE.MathUtils.damp(pos.y, gy, 10, dt);
        }
      }
      const moving = p.path ? 1 : 0;
      p.moving = THREE.MathUtils.damp(p.moving, moving, 6, dt);
      // xa qua: an di, khong tinh hoat hinh
      const far = d2 > 110 * 110;
      p.root.visible = !far;
      if (far || d2 > 90 * 90) continue;
      if (p.act.Walk) {
        p.act.Walk.setEffectiveWeight(p.moving);
        p.act.Walk.timeScale = p.speed / STRIDE[p.gender];
      }
      if (p.act.Idle) p.act.Idle.setEffectiveWeight(1 - p.moving);
      p.mixer.update(dt);
      const shadow = d2 < 45 * 45;
      if (p.root.userData.shadow !== shadow) {
        p.root.userData.shadow = shadow;
        p.root.traverse((o) => o.isMesh && (o.castShadow = shadow));
      }
    }
  });

  return <primitive object={group} />;
}
