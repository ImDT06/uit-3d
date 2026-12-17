// Du lieu boi canh (tools/blender/uit_canh.py): cay/bui/hoa trong truong, luoi mat dat, canh ngoai truong.
// Tai mot lan, dung chung giua trang chu va che do kham pha (React 19 use() + Suspense).
import * as THREE from "three";

const BASE = `${import.meta.env.BASE_URL}models/`;
const cache = new Map();
function once(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

// Loai o trong luoi (khop uit_canh.py)
export const O = { VOID: 0, GRASS: 1, PATH: 2, ROAD: 3, COURT: 4, BLD: 5, PODIUM: 6, OBST: 7 };
export const COVER = 8, OLDTREE = 16;
// Loai cay
export const SP = { TRON: 0, CAO: 1, PHUONG: 2, CAU: 3, BUI: 4, HOA: 5 };
export const STRIDE = 7; // [loai, x, y, z, ti le, goc (do), mau]

async function loadGrid(meta) {
  const blob = await (await fetch(BASE + meta.file)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const cv = document.createElement("canvas");
  cv.width = bmp.width;
  cv.height = bmp.height;
  const c2 = cv.getContext("2d", { willReadFrequently: true });
  c2.drawImage(bmp, 0, 0);
  const px = c2.getImageData(0, 0, bmp.width, bmp.height).data;
  const n = meta.w * meta.h;
  const code = new Uint8Array(n);
  const height = new Float32Array(n);
  // texture cho shader co (R = co, G/B = do cao) - giu nguyen byte
  const tex = new Uint8Array(n * 4);
  for (let k = 0; k < n; k++) {
    const r = px[k * 4], g = px[k * 4 + 1], b = px[k * 4 + 2];
    code[k] = r;
    height[k] = (g * 256 + b) / 100 - 5;
    const grass = (r & 7) === O.GRASS && !(r & COVER) ? 255 : 0;
    tex[k * 4] = grass;
    tex[k * 4 + 1] = g;
    tex[k * 4 + 2] = b;
    tex[k * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(tex, meta.w, meta.h, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  const { x0, z0, cell, w, h } = meta;
  const idx = (x, z) => {
    const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
    return i < 0 || j < 0 || i >= w || j >= h ? -1 : j * w + i;
  };
  return {
    ...meta,
    code,
    height,
    texture,
    idx,
    kind: (x, z) => {
      const k = idx(x, z);
      return k < 0 ? O.VOID : code[k] & 7;
    },
    heightAt: (x, z) => {
      const k = idx(x, z);
      return k < 0 ? -1 : height[k];
    },
  };
}

// canh.json + luoi
export function loadCanh() {
  return once("canh", async () => {
    const data = await (await fetch(BASE + "canh.json")).json();
    data.grid = await loadGrid(data.grid);
    return data;
  });
}

// canh_ngoai.json (chi che do kham pha)
export function loadNgoai() {
  return once("ngoai", async () => (await fetch(BASE + "canh_ngoai.json")).json());
}

// So gia ngau nhien co dinh theo vi tri
export function hash2(x, z) {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}
