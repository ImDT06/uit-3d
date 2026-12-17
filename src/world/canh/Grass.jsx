// Co moc quanh nhan vat (che do kham pha): mot nhom ngon co co dinh, dat lai vi tri trong shader theo kieu
// "cuon vong" quanh nhan vat -> ngon co dung yen trong the gioi khi di chuyen. Chi moc tren o co cua luoi
// mat dat (canh_luoi.png), cao dung mat dat, nghieng theo gio, rap xuong khi nhan vat di qua.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { playerPos } from "../../game/store";
import { windUniforms } from "./Trees";
import { NOISE_GLSL } from "./groundFx";

function bladeGeometry(count, seed = 7) {
  const g = new THREE.InstancedBufferGeometry();
  // ngon co 2 doan: x = nua be ngang (don vi), y = 0..1 doc than
  const P = [-1, 0, 0, 1, 0, 0, -0.62, 0.5, 0, 0.62, 0.5, 0, 0, 1, 0];
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const off = new Float32Array(count * 2), rnd = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    off[i * 2] = r();
    off[i * 2 + 1] = r();
    rnd[i * 3] = r();
    rnd[i * 3 + 1] = r();
    rnd[i * 3 + 2] = r();
  }
  g.setAttribute("aOff", new THREE.InstancedBufferAttribute(off, 2));
  g.setAttribute("aRnd", new THREE.InstancedBufferAttribute(rnd, 3));
  g.instanceCount = count;
  return g;
}

export default function Grass({ grid, base, count = 60000, size = 46, height = 0.42, width = 0.055 }) {
  const geometry = useMemo(() => bladeGeometry(count), [count]);
  const uniforms = useMemo(
    () => ({
      uCenter: { value: new THREE.Vector2() },
      uPlayer: { value: new THREE.Vector2() },
      uSize: { value: size },
      uGridTex: { value: grid.texture },
      uGrid: { value: new THREE.Vector4(grid.x0, grid.z0, 1 / (grid.w * grid.cell), 1 / (grid.h * grid.cell)) },
      uHeight: { value: height },
      uWidth: { value: width },
    }),
    [grid, size, height, width],
  );
  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({
      color: base?.color ?? new THREE.Color("#93cb6c"),
      roughness: base?.roughness ?? 1,
      metalness: base?.metalness ?? 0,
      side: THREE.DoubleSide,
    });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms, windUniforms);
      sh.vertexShader = sh.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
uniform vec2 uCenter; uniform vec2 uPlayer; uniform float uSize; uniform sampler2D uGridTex; uniform vec4 uGrid;
uniform float uHeight; uniform float uWidth; uniform float uTime; uniform float uWind;
attribute vec2 aOff; attribute vec3 aRnd;
varying float vT; varying float vN1; varying float vN2; varying float vN3;
${NOISE_GLSL}`,
        )
        .replace(
          "#include <begin_vertex>",
          `vec2 cMin = uCenter - uSize * 0.5;
vec2 wp = cMin + mod(aOff * uSize - cMin, uSize);
vec2 guv = (wp - uGrid.xy) * uGrid.zw;
vec4 gd = texture2D(uGridTex, guv);
float inside = step(0.0, guv.x) * step(guv.x, 1.0) * step(0.0, guv.y) * step(guv.y, 1.0);
float gy = (gd.g * 255.0 * 256.0 + gd.b * 255.0) / 100.0 - 5.0;
float dc = length(wp - uCenter);
float s = step(0.5, gd.r) * inside * (1.0 - smoothstep(uSize * 0.3, uSize * 0.5, dc));
vN1 = gfbm(wp * 0.045);
vN2 = gfbm(wp * 0.11 + 9.0);
vN3 = gn(wp * 2.7);
// vung co thua/day theo nhieu: co cho tham co, co cho trui
s *= step(aRnd.z, 0.35 + 0.75 * gn(wp * 0.21 + 3.0));
float bh = uHeight * (0.5 + aRnd.x * 0.9) * s;
float a = aRnd.y * 6.2831;
float bw = uWidth * s * (0.8 + aRnd.z * 0.5);
vec3 transformed = vec3(position.x * bw * cos(a), position.y * bh, position.x * bw * sin(a));
float bend = position.y * position.y;
float wv = sin(uTime * 1.9 + wp.x * 0.35 + wp.y * 0.22) * 0.6 + sin(uTime * 3.1 + wp.x * 0.9 - wp.y * 0.6) * 0.3;
transformed.x += (wv * 0.22 * uWind + (aRnd.x - 0.5) * 0.35) * bend * bh;
transformed.z += (wv * 0.12 * uWind + (aRnd.y - 0.5) * 0.35) * bend * bh;
// nhan vat di qua: co rap ra xung quanh
vec2 dp = wp - uPlayer;
float pd = length(dp);
float push = (1.0 - smoothstep(0.25, 1.1, pd)) * bend * bh * 1.4;
transformed.xz += normalize(dp + 1e-4) * push;
transformed.y -= push * 0.35;
transformed += vec3(wp.x, gy + 0.01, wp.y);
vT = position.y;`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vT; varying float vN1; varying float vN2; varying float vN3;")
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
  vec3 gc = diffuseColor.rgb * mix(0.84, 1.1, vN1);
  gc = mix(gc, gc * vec3(1.13, 1.05, 0.74), smoothstep(0.6, 0.82, vN1) * 0.55);
  gc = mix(gc, gc * vec3(0.86, 0.98, 0.9), smoothstep(0.42, 0.2, vN2) * 0.6);
  gc *= mix(0.93, 1.05, vN3);
  diffuseColor.rgb = gc * mix(0.8, 1.14, vT);`,
        );
    };
    m.customProgramCacheKey = () => "co-song";
    return m;
  }, [uniforms, base]);

  useEffect(() => () => (geometry.dispose(), material.dispose()), [geometry, material]);

  useFrame(() => {
    uniforms.uCenter.value.set(playerPos.x, playerPos.z);
    uniforms.uPlayer.value.set(playerPos.x, playerPos.z);
  });

  return <mesh geometry={geometry} material={material} frustumCulled={false} receiveShadow />;
}
