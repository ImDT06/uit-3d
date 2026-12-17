// Dan chim bay vong tren khuon vien: moi dan bay theo duong cong cham, chim vo canh trong vertex shader.
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

function birdGeometry() {
  // than (2 tam giac) + 2 canh; aWing: -1 canh trai, 1 canh phai, 0 than
  const P = [
    0, 0, 0.35, -0.08, 0, -0.3, 0.08, 0, -0.3, // than
    0, 0.02, 0.12, -0.7, 0, -0.05, 0, 0.02, -0.15, // canh trai
    0, 0.02, 0.12, 0, 0.02, -0.15, 0.7, 0, -0.05, // canh phai
  ];
  const Wg = [0, 0, 0, 0, -1, 0, 0, 0, 1];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("aWing", new THREE.Float32BufferAttribute(Wg, 1));
  g.computeVertexNormals();
  return g;
}

export default function Birds({ center = [20, 15], flocks = 3, perFlock = 8 }) {
  const n = flocks * perFlock;
  const ref = useRef();
  const geo = useMemo(birdGeometry, []);
  const uTime = useMemo(() => ({ value: 0 }), []);
  const mat = useMemo(() => {
    const m = new THREE.MeshLambertMaterial({ color: "#3a3a44", side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nattribute float aWing;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
  float ph = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.21;
  float flap = sin(uTime * 11.0 + ph) * 0.55 + 0.1;
  transformed.y += abs(aWing) * abs(position.x) * flap;`,
        );
    };
    m.customProgramCacheKey = () => "chim";
    return m;
  }, [uTime]);
  const birds = useMemo(() => {
    let s = 77;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    return Array.from({ length: n }, (_, i) => ({
      f: Math.floor(i / perFlock),
      off: new THREE.Vector3((r() - 0.5) * 10, (r() - 0.5) * 3, (r() - 0.5) * 10),
      ph: r() * 10,
    }));
  }, [n, perFlock]);
  const flockDefs = useMemo(
    () =>
      Array.from({ length: flocks }, (_, f) => ({
        rx: 90 + f * 45,
        rz: 70 + f * 35,
        h: 30 + f * 9,
        sp: (0.05 + f * 0.012) * (f % 2 ? -1 : 1),
        ph: f * 2.1,
      })),
    [flocks],
  );
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), d: new THREE.Vector3(), s: new THREE.Vector3(1.3, 1.3, 1.3), fwd: new THREE.Vector3(0, 0, 1) }), []);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    uTime.value = t;
    birds.forEach((b, i) => {
      const F = flockDefs[b.f];
      const a = t * F.sp + F.ph;
      // quy dao hinh so 8 nghieng, troi chim lech nhau mot chut
      const x = center[0] + Math.cos(a) * F.rx + b.off.x + Math.sin(t * 0.7 + b.ph) * 1.5;
      const z = center[1] + Math.sin(2 * a) * F.rz * 0.6 + b.off.z;
      const y = F.h + b.off.y + Math.sin(t * 1.3 + b.ph) * 1.2 + Math.sin(a * 3) * 4;
      const a2 = a + 0.01 * Math.sign(F.sp);
      const nx = center[0] + Math.cos(a2) * F.rx + b.off.x, nz = center[1] + Math.sin(2 * a2) * F.rz * 0.6 + b.off.z;
      tmp.d.set(nx - x, 0, nz - z).normalize();
      tmp.q.setFromUnitVectors(tmp.fwd, tmp.d);
      tmp.m.compose(tmp.p.set(x, y, z), tmp.q, tmp.s);
      ref.current.setMatrixAt(i, tmp.m);
    });
    ref.current.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, n]} frustumCulled={false} />;
}
