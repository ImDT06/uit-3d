// Nhung thu chi co o che do kham pha: co quanh nhan vat, sinh vien di lai, chim, am thanh nen,
// canh ngoai truong (tai rieng, sau cung). Va cham than cay nam trong Physics (TreeColliders).
import { Suspense, use, useEffect, useMemo } from "react";
import { RigidBody, CylinderCollider } from "@react-three/rapier";
import Grass from "./Grass";
import Npcs from "./Npcs";
import Birds from "./Birds";
import Ngoai from "./Ngoai";
import { loadNgoai } from "./data";
import { useCampusItems } from "./CanhTruong";
import { SPECIES } from "./treeGeo";
import { STRIDE } from "./data";
import { setAmbience } from "../../game/sfx";

const coarse = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

function NgoaiTruong({ canh }) {
  const data = use(loadNgoai());
  return <Ngoai data={data} canh={canh} />;
}

export default function CanhKhamPha({ scene }) {
  const { canh } = useCampusItems();
  // mau co lay theo vat lieu co cua mo hinh (da doi bang mau o palette.js)
  const base = useMemo(() => {
    let m = null;
    scene.traverse((o) => {
      if (m || !o.isMesh) return;
      for (const mm of [o.material].flat()) if (mm.name?.startsWith("Color_E08")) m = mm;
    });
    return m;
  }, [scene]);
  const center = useMemo(() => {
    const e = canh.edge;
    return [e.reduce((s, p) => s + p[0], 0) / e.length, e.reduce((s, p) => s + p[1], 0) / e.length];
  }, [canh]);
  useEffect(() => {
    setAmbience(true);
    return () => setAmbience(false);
  }, []);
  return (
    <>
      <Grass grid={canh.grid} base={base} count={coarse ? 16000 : 60000} size={coarse ? 28 : 46} />
      <Npcs grid={canh.grid} />
      <Birds center={center} flocks={coarse ? 2 : 3} />
      <Suspense fallback={null}>
        <NgoaiTruong canh={canh} />
      </Suspense>
    </>
  );
}

// Tru va cham o than cay trong truong (bui, hoa: di xuyen qua)
export function TreeColliders() {
  const { items } = useCampusItems();
  const list = useMemo(() => {
    const out = [];
    for (let k = 0; k < items.length; k += STRIDE) {
      const spec = SPECIES[items[k]];
      if (!spec?.trunk) continue;
      out.push({ key: k, x: items[k + 1], y: items[k + 2], z: items[k + 3], r: spec.trunk * items[k + 4] });
    }
    return out;
  }, [items]);
  return (
    <RigidBody type="fixed" colliders={false}>
      {list.map((t) => (
        <CylinderCollider key={t.key} position={[t.x, t.y + 1.5, t.z]} args={[1.5, t.r]} />
      ))}
    </RigidBody>
  );
}
