// Cay / bui / hoa ve bang InstancedMesh: moi loai 2 muc chi tiet (gan: hi, xa: lo), chia o 40 m de bo cum
// ngoai khung hinh. Cap nhat danh sach ve vai lan moi giay (khong phai moi khung hinh).
// Gio: dung dua ca tan + la rung trong vertex shader (uTime chung).
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { SPECIES, speciesGeometry, hasFar } from "./treeGeo";
import { STRIDE, hash2 } from "./data";

export const windUniforms = { uTime: { value: 0 }, uWind: { value: 1 } };

const materials = new Map();
export function treeMaterial(doubleSide) {
  const key = doubleSide ? "d" : "s";
  if (materials.has(key)) return materials.get(key);
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: doubleSide ? THREE.DoubleSide : THREE.FrontSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, windUniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uTime;\nuniform float uWind;\nattribute float aLeaf;\nvarying vec3 vTreeWP;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#else
  vec3 ip = vec3(0.0);
#endif
  float ph = ip.x * 0.11 + ip.z * 0.07;
  float hh = max(position.y - 1.2, 0.0);
  float sw = (sin(uTime * 1.05 + ph) * 0.6 + sin(uTime * 2.2 + ph * 1.7) * 0.25) * uWind;
  transformed.x += sw * hh * hh * 0.0032;
  transformed.z += sw * hh * hh * 0.0022 * cos(ph);
  transformed += aLeaf * objectNormal * sin(uTime * 3.4 + position.x * 1.9 + position.y * 2.3 + position.z * 1.3 + ph) * 0.04 * uWind;
#ifdef USE_INSTANCING
  vTreeWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vTreeWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`,
      )
      // than cay giu mau that (khong nhan mau tung cay)
      .replace("#include <color_vertex>", "#include <color_vertex>\n  vColor.rgb = mix(color.rgb, vColor.rgb, aLeaf);");
    // camera di sat / chui vao tan cay: phan gan camera tan dan (cham dither) thay vi che kin man hinh
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTreeWP;")
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
  float camFade = smoothstep(2.5, 6.5, distance(vTreeWP, cameraPosition));
  if (camFade < 1.0 && fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) > camFade) discard;`,
      );
  };
  m.customProgramCacheKey = () => "cay-gio";
  materials.set(key, m);
  return m;
}

const CHUNK = 40;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _e = new THREE.Euler(), _c = new THREE.Color(), _f = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere();

// Mau tung cay: loai co hoa thi mot ti le cay no hoa
function pickColor(spec, x, z, tint) {
  const r = hash2(x, z);
  let acc = 0;
  for (const [col, p] of spec.bloom || []) {
    acc += p;
    if (r < acc) return col;
  }
  return spec.colors[tint % spec.colors.length];
}

export class Forest {
  // items: mang phang [loai, x, y, z, ti le, goc, mau] * n
  // opt: hiDist / loDist (m: gan hon thi dung ban hi / lo, xa hon nua: far), smallDist (bui/hoa xa hon thi an), shadowHi/shadowLo
  constructor(items, opt) {
    this.opt = { hiDist: 70, loDist: 210, smallDist: 110, maxDist: Infinity, keep: 55, shadowHi: true, shadowLo: true, ...opt };
    this.group = new THREE.Group();
    this.group.name = "Forest";
    this.kinds = new Map();
    const chunks = new Map();
    for (let k = 0; k < items.length; k += STRIDE) {
      const sp = items[k];
      const spec = SPECIES[sp];
      if (!spec) continue;
      if (!this.kinds.has(sp)) this.kinds.set(sp, { sp, spec, mats: [], cols: [], pos: [], chunk: [] });
      const K = this.kinds.get(sp);
      const x = items[k + 1], y = items[k + 2], z = items[k + 3], s = items[k + 4], a = items[k + 5], t = items[k + 6];
      _e.set(0, (a * Math.PI) / 180, 0);
      _q.setFromEuler(_e);
      // ti le doc khac ngang mot chut -> cay khong giong het nhau
      const sv = 0.9 + hash2(z, x) * 0.2;
      _m.compose(_p.set(x, y - 0.05, z), _q, _s.set(s, s * sv, s));
      K.mats.push(..._m.elements);
      _c.set(pickColor(spec, x, z, t));
      // lech sang/toi nhe tung cay
      const v = 0.9 + hash2(x * 1.7, z * 0.3) * 0.2;
      K.cols.push(_c.r * v, _c.g * v, _c.b * v);
      K.pos.push(x, y, z);
      const ck = Math.floor(x / CHUNK) + "," + Math.floor(z / CHUNK);
      if (!chunks.has(ck)) chunks.set(ck, { id: chunks.size, x: (Math.floor(x / CHUNK) + 0.5) * CHUNK, z: (Math.floor(z / CHUNK) + 0.5) * CHUNK, y });
      K.chunk.push(chunks.get(ck).id);
    }
    this.chunks = [...chunks.values()];
    this.visible = new Uint8Array(this.chunks.length);
    for (const K of this.kinds.values()) {
      const n = K.pos.length / 3;
      K.mats = new Float32Array(K.mats);
      K.cols = new Float32Array(K.cols);
      const make = (level) => {
        const geo = speciesGeometry(K.sp, level);
        const mesh = new THREE.InstancedMesh(geo, treeMaterial(K.sp === 3), n);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.receiveShadow = level !== "far";
        mesh.castShadow = level === "hi" ? this.opt.shadowHi && !K.spec.single : this.opt.shadowLo && !K.spec.small;
        mesh.name = `cay_${K.sp}_${level}`;
        this.group.add(mesh);
        return { mesh, M: mesh.instanceMatrix.array, C: mesh.instanceColor.array, n: 0 };
      };
      // muc chi tiet: 0 gan (hi), 1 vua (lo), 2 rat xa (far)
      K.levels = [make("hi")];
      if (!K.spec.single) K.levels.push(make("lo"));
      if (hasFar(K.sp)) K.levels.push(make("far"));
    }
    this.last = new THREE.Vector3(1e9, 0, 0);
    this.lastQ = new THREE.Quaternion();
    this.timer = 0;
  }

  update(camera, dt) {
    this.timer -= dt;
    const moved = this.last.distanceToSquared(camera.position) > 4 || this.lastQ.angleTo(camera.quaternion) > 0.06;
    if (!moved && this.timer > 0) return;
    if (!moved) this.timer = 0.5;
    else this.timer = 0.15;
    this.last.copy(camera.position);
    this.lastQ.copy(camera.quaternion);
    _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _f.setFromProjectionMatrix(_pm);
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      _sph.center.set(c.x, c.y + 6, c.z);
      _sph.radius = CHUNK * 0.75 + 12;
      this.visible[i] = _f.intersectsSphere(_sph) ? 1 : 0;
    }
    const { hiDist, loDist, smallDist, maxDist, keep } = this.opt;
    const cx = camera.position.x, cz = camera.position.z, cy = camera.position.y;
    const hi2 = hiDist * hiDist, lo2 = loDist * loDist, keep2 = keep * keep, max2 = maxDist * maxDist, sm2 = smallDist * smallDist;
    for (const K of this.kinds.values()) {
      const n = K.pos.length / 3;
      const lv = K.levels;
      lv.forEach((l) => (l.n = 0));
      for (let i = 0; i < n; i++) {
        const dx = K.pos[i * 3] - cx, dz = K.pos[i * 3 + 2] - cz, dy = K.pos[i * 3 + 1] - cy;
        const d2 = dx * dx + dz * dz + dy * dy * 0.25;
        if (d2 > max2) continue;
        if (K.spec.small && d2 > (K.spec.single ? Math.min(sm2, 4225) : sm2)) continue;
        if (!this.visible[K.chunk[i]] && d2 > keep2) continue;
        // bui: ban chi tiet chi o rat gan (35 m)
        const h2 = K.spec.small ? Math.min(hi2, 1225) : hi2;
        const l = lv[Math.min(d2 < h2 ? 0 : d2 < lo2 ? 1 : 2, lv.length - 1)];
        l.M.set(K.mats.subarray(i * 16, i * 16 + 16), l.n * 16);
        l.C.set(K.cols.subarray(i * 3, i * 3 + 3), l.n * 3);
        l.n++;
      }
      for (const l of lv) {
        l.mesh.count = l.n;
        l.mesh.instanceMatrix.needsUpdate = true;
        l.mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.group.children.forEach((m) => m.dispose());
  }
}

export default function Trees({ items, ...opt }) {
  const forest = useMemo(() => new Forest(items, opt), [items]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => forest.dispose(), [forest]);
  useFrame(({ camera, clock }, dt) => {
    windUniforms.uTime.value = clock.elapsedTime;
    forest.update(camera, dt);
  });
  return <primitive object={forest.group} />;
}
