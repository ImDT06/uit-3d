// Che do kham pha (tai rieng khi can): vat ly Rapier + khuon vien + nhan vat.
import { Suspense, lazy } from "react";
import { useGLTF } from "@react-three/drei";
import { Physics } from "@react-three/rapier";
import Campus from "./Campus";
import Player from "./Player";
import Waypoint from "./Waypoint";
import CanhKhamPha from "./canh/CanhKhamPha";
import { MODEL_URL } from "./campusModel";
// chi tai thu vien hieu ung khi can (dien thoai khong dung toi)
const Effects = lazy(() => import("./Effects"));
import { useGame } from "../game/store";

export default function Explore({ effects }) {
  const debug = useGame((s) => s.physicsDebug);
  const paused = useGame((s) => s.menuOpen || s.mapOpen);
  const { scene } = useGLTF(MODEL_URL);
  return (
    <>
      <Physics debug={debug} paused={paused}>
        <Campus />
        <Player />
      </Physics>
      <Waypoint />
      {/* boi canh song: co, sinh vien, chim, am thanh, canh ngoai truong (hien dan khi tai xong) */}
      <Suspense fallback={null}>
        <CanhKhamPha scene={scene} />
      </Suspense>
      {effects && (
        <Suspense fallback={null}>
          <Effects />
        </Suspense>
      )}
    </>
  );
}
