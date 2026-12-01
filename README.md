# Việt Nam Open World

Game thế giới mở trên web (Babylon.js 9.38, WebGPU + WebGL2) lấy bối cảnh toàn bộ TP.HCM, gồm 5 chương.
Kiến trúc: [docs/ARCHITECTURE_PLAN.md](docs/ARCHITECTURE_PLAN.md) · Trạng thái: [docs/M1_STATUS.md](docs/M1_STATUS.md) · Nghiên cứu: [docs/RESEARCH_GTA6.md](docs/RESEARCH_GTA6.md)

## Chạy

```bash
npm install
npm run setup:decoders          # tải decoder Babylon (pin version) vào apps/web/public/babylon
cp .env.example .env            # sửa ATLAS_DIR / ATLAS_MAP_DIR trỏ tới atlas TP.HCM do mapgen sinh
node tools/retarget/retarget.mjs  # bắt buộc sau khi clone: sinh animation cho nhân vật #80 (thư mục generated nằm ngoài git)
npm run dev                     # http://127.0.0.1:5190
```

Yêu cầu: máy tính (desktop/laptop), Chrome/Edge mới. Tablet và điện thoại bị chặn ở phiên bản này.

## Điều khiển
WASD di chuyển · chuột xoay camera (nhấp để khoá chuột) · Shift chạy nhanh · Caps Lock đi chậm · V đổi vai camera ·
Esc tạm dừng · `[` `]` tua giờ · 1–7 dịch chuyển nhanh (bản thử) · F3 thông số hiệu năng · Tay cầm Xbox/PS được hỗ trợ.

## Kiểm thử
```bash
npm run typecheck && npm test
node tools/qa/n2n.mjs http://127.0.0.1:5190/ qa-out/n2n auto     # đầu-cuối trên Chrome thật
node tools/qa/perf.mjs http://127.0.0.1:5190/ medium,high auto     # đo FPS theo tier
npm run verify:models                                             # kiểm SHA-256 thư viện model (1,1 GB, ngoài git)
```

## Cấu trúc
```
apps/web            Home, chọn chương, màn tải, HUD, runtime lắp ráp
packages/shared     toạ độ TP.HCM (giống mapgen), RNG có seed, event bus, toán
packages/engine     WebGPU/WebGL2, decoder tự host, tier chất lượng, độ phân giải động
packages/render     mặt trời thiên văn, Atmosphere, bóng CSM, hậu kỳ
packages/world      atlas 3D Tiles TP.HCM, XCOL, mặt nước, mask nhà, floating origin
packages/character  nhân vật, animation retarget + bộ trộn, controller đi bộ
packages/camera     camera vai góc thứ ba
packages/input      bàn phím/chuột/tay cầm
packages/district-q4  Xóm ven Kênh Tẻ (Quận 4) — dựng thủ tục có seed
packages/chapter-sdk  hợp đồng plugin chương
chapters/free-roam  Chương 1 "Xóm Kênh Tẻ"
tools/              retarget animation, tải decoder, manifest model, QA trình duyệt
```
