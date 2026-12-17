// Mat dat song dong hon: co loang mau (vung dam/nhat, vet kho), loi di/duong co van nhe,
// va bong mo duoi tan cay (AO, anh 1 m/o dung tu danh sach cay) -> co chieu sau ca khi khong co bong that.
import * as THREE from "three";
import { SPECIES } from "./treeGeo";
import { STRIDE } from "./data";

const GRASS = new Set(["Color_E08"]);
const PATH = new Set(["M00_Soft_Cloud", "M03_Pewter_Shine", "M05_Graphite_Haze", "B03_Apricot_Glow", "C01_Vanilla_Cream"]);
const ROAD = new Set(["M06_Steel_Smoke", "M07_Charcoal_Gleam"]);

// Anh AO: o 1 m; moi cay mot vet mo tron ban kinh = tan cay
export function makeAoTexture(items, x0, z0, sx, sz, res = 1) {
  const w = Math.ceil(sx / res), h = Math.ceil(sz / res);
  const a = new Float32Array(w * h);
  for (let k = 0; k < items.length; k += STRIDE) {
    const spec = SPECIES[items[k]];
    if (!spec || !spec.crown) continue;
    const s = items[k + 4];
    const R = spec.crown * s * 1.15;
    const x = items[k + 1], z = items[k + 3];
    const i0 = Math.max(0, Math.floor((x - R - x0) / res)), i1 = Math.min(w - 1, Math.ceil((x + R - x0) / res));
    const j0 = Math.max(0, Math.floor((z - R - z0) / res)), j1 = Math.min(h - 1, Math.ceil((z + R - z0) / res));
    const strength = spec.small ? 0.45 : 0.8;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const dx = x0 + (i + 0.5) * res - x, dz = z0 + (j + 0.5) * res - z;
        const t = 1 - Math.sqrt(dx * dx + dz * dz) / R;
        if (t <= 0) continue;
        const v = strength * t * t * (3 - 2 * t);
        const o = j * w + i;
        a[o] = 1 - (1 - a[o]) * (1 - v);
      }
  }
  const data = new Uint8Array(w * h * 4);
  for (let o = 0; o < w * h; o++) {
    data[o * 4] = Math.round(a[o] * 255);
    data[o * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return { texture: tex, info: new THREE.Vector4(x0, z0, 1 / (w * res), 1 / (h * res)) };
}

export const NOISE_GLSL = `
float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gh(i), gh(i + vec2(1.0, 0.0)), f.x), mix(gh(i + vec2(0.0, 1.0)), gh(i + vec2(1.0, 1.0)), f.x), f.y);
}
float gfbm(vec2 p) { return gn(p) * 0.6 + gn(p * 2.3 + 17.0) * 0.3 + gn(p * 5.1 + 41.0) * 0.1; }
`;

// kind: "grass" | "path" | "road"; ao: { texture, info } hoac null
export function patchGroundMaterial(mat, kind, ao) {
  if (mat.userData.groundFx) return;
  mat.userData.groundFx = kind;
  const prev = mat.onBeforeCompile;
  const uniforms = {
    uAo: { value: ao?.texture || null },
    uAoInfo: { value: ao?.info || new THREE.Vector4(0, 0, 0, 0) },
    uAoK: { value: ao ? (kind === "grass" ? 0.42 : 0.3) : 0 },
  };
  mat.userData.groundUniforms = uniforms;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    let body;
    if (kind === "grass")
      body = `
  float n1 = gfbm(vWP.xz * 0.045);
  vec3 gc = diffuseColor.rgb * mix(0.84, 1.1, n1);
  gc = mix(gc, gc * vec3(1.13, 1.05, 0.74), smoothstep(0.6, 0.82, n1) * 0.55);
  gc = mix(gc, gc * vec3(0.86, 0.98, 0.9), smoothstep(0.42, 0.2, gfbm(vWP.xz * 0.11 + 9.0)) * 0.6);
  gc *= mix(0.93, 1.05, gn(vWP.xz * 2.7));
  diffuseColor.rgb = gc;`;
    else if (kind === "path")
      body = `
  diffuseColor.rgb *= mix(0.93, 1.03, gfbm(vWP.xz * 0.35)) * mix(0.97, 1.02, gn(vWP.xz * 4.0));`;
    else
      body = `
  diffuseColor.rgb *= mix(0.9, 1.05, gfbm(vWP.xz * 0.08)) * mix(0.96, 1.03, gn(vWP.xz * 6.0));`;
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vWP;
uniform sampler2D uAo;
uniform vec4 uAoInfo;
uniform float uAoK;
${NOISE_GLSL}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
${body}
  if (uAoK > 0.0) {
    vec2 auv = (vWP.xz - uAoInfo.xy) * uAoInfo.zw;
    float ao = texture2D(uAo, auv).r * step(0.0, auv.x) * step(auv.x, 1.0) * step(0.0, auv.y) * step(auv.y, 1.0);
    diffuseColor.rgb *= 1.0 - uAoK * ao * smoothstep(4.0, 2.5, vWP.y);
  }`,
      );
  };
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => (prevKey ? prevKey() : "") + "|ground-" + kind + (ao ? "-ao" : "");
  mat.needsUpdate = true;
}

// Ap vao mat dat cua mo hinh khuon vien (object "map"); ao co the cap nhat lai sau
export function patchCampusGround(scene, ao) {
  const map = scene.getObjectByName("map");
  if (!map) return;
  map.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [o.material].flat()) {
      const name = m.name?.split(".")[0];
      const kind = GRASS.has(name) ? "grass" : PATH.has(name) ? "path" : ROAD.has(name) ? "road" : null;
      if (!kind) continue;
      if (m.userData.groundFx) {
        const u = m.userData.groundUniforms;
        u.uAo.value = ao.texture;
        u.uAoInfo.value = ao.info;
        u.uAoK.value = kind === "grass" ? 0.42 : 0.3;
      } else patchGroundMaterial(m, kind, ao);
    }
  });
}
