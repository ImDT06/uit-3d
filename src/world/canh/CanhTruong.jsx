// Cay, bui, hoa trong khuon vien + mat dat co van / bong mo duoi tan cay.
// Dung chung cho trang chu (sa ban, tham quan) va che do kham pha.
import { use, useEffect, useMemo } from "react";
import Trees from "./Trees";
import { loadCanh } from "./data";
import { makeAoTexture, patchCampusGround } from "./groundFx";

const coarse = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

export function useCampusItems() {
  const canh = use(loadCanh());
  const items = useMemo(() => [...canh.trees, ...canh.small], [canh]);
  return { canh, items };
}

export default function CanhTruong({ scene, explore }) {
  const { canh, items } = useCampusItems();
  const ao = useMemo(() => {
    const g = canh.grid;
    return makeAoTexture(items, g.x0, g.z0, g.w * g.cell, g.h * g.cell, 1);
  }, [canh, items]);
  useEffect(() => patchCampusGround(scene, ao), [scene, ao]);
  return (
    <Trees
      key={explore ? "kp" : "sb"}
      items={items}
      hiDist={explore ? 80 : 65}
      loDist={explore ? 230 : 5000}
      smallDist={explore ? (coarse ? 70 : 120) : 1e9}
      keep={explore ? 55 : 0}
      // kham pha: bong chi phu quanh nhan vat -> cay xa khong can ve vao anh bong (do ton, nhat la dien thoai)
      shadowLo={!explore}
    />
  );
}
