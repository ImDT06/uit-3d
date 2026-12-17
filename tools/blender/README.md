# Script Blender

Các script dựng mô hình `D:\uit3d\blender\uit_blockout.blend` → `public/models/uit_campus.glb`.
Trong file .blend, mỗi script là một Text đã liên kết tới file ở đây: sửa trong Blender xong bấm
**Text → Save** (Alt+S) là lưu vào repo. Sửa file bên ngoài thì trong Blender bấm **Text → Reload**.

Thứ tự chạy khi dựng lại từ đầu (tab Scripting → chọn Text → Run Script):

| Bước | Script | Việc làm | Chạy lại được? |
|---|---|---|---|
| 1 | `uit_import.py` | Tải dữ liệu OpenStreetMap + ảnh vệ tinh, dựng khối tòa nhà, mặt đất, lối đi | Một lần |
| 2 | `uit_cleanup.py` | Bỏ các tòa ngoài khuôn viên UIT | Một lần |
| 3 | `uit_fix.py` | Đặt tên `BLD_*`, chỉnh chiều cao theo số tầng | Một lần |
| 4 | `uit_detail.py` | Cửa sổ, gờ sàn, lan can, kiểu riêng từng tòa (`STYLE`), cổng chính (`GATE`), trồng cây | Có, tự xóa chi tiết cũ |
| 5 | `uit_gameplay.py` | Vùng khu vực `ZONE_*`, điểm vật phẩm `ITEM_*` | Có, tự xóa dữ liệu cũ |
| 6 | `uit_export.py` | Xuất `.glb` nén Draco vào `public/models/` | Có |

Thường ngày chỉ cần bước 4 → 5 → 6 (hoặc chỉ 6 nếu sửa tay trong Blender).
Lưu ý: bước 4 trồng lại cây nên tên `TREE_*` thay đổi.

Bước 1–3 đã chạy xong và có các chỉnh tay sau đó (cắt mặt đất theo khuôn viên 340 × 370 m,
xóa cây ngoài biên). Chạy lại từ bước 1 sẽ mất các chỉnh tay này.

## Bối cảnh (cây, cỏ, cảnh ngoài trường): `uit_canh.py`

Chạy nền, không cần mở Blender, mất khoảng 30 giây. Chạy lại mỗi khi sửa mô hình web hoặc dữ liệu nguồn:

```
blender -b --factory-startup -P tools/blender/uit_canh.py -- public/models/uit_myuit_nuong.glb D:/uit3d/gis_cache public/models [thư mục ảnh kiểm tra]
```

- Đầu vào: mô hình web, ảnh vệ tinh `gis_cache/esri_18_*.jpg`, OpenStreetMap quanh trường `gis_cache/osm/xung_quanh.json`.
  Tải lại OSM bằng Overpass: lấy `way` có `building`, `highway`, `landuse`, `leisure`, `natural=water` trong khung
  `(10.8640, 106.7965, 10.8760, 106.8095)`, `out geom`.
- Đầu ra: `canh.json` (cây, bụi, hoa trong trường), `canh_luoi.png` (lưới 0,5 m: loại ô + độ cao mặt đất),
  `canh_ngoai.json` (nhà, đường, hồ, nhà dân tự sinh, cây ngoài trường).
- Cây trong trường được rải theo mật độ tán cây trên ảnh vệ tinh (làm mờ khoảng 17 m), cộng hàng cây dọc đường nhựa.
  Bụi cây và hoa đặt dọc mép lối đi. Kết quả cố định (seed cố định).
