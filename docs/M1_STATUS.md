# Milestone 1 — trạng thái triển khai (29/11/2026)

## Quyết định của chủ dự án (trả lời mục G.3 của ARCHITECTURE_PLAN.md)

| # | Câu hỏi | Quyết định |
|---|---|---|
| 1 | Nguồn model | Đã lấy từ nguồn miễn phí. Giữ manifest SHA-256 (`models/MANIFEST.sha256`); vẫn cần lưu link + giấy phép từng gói trước khi phát hành |
| 2 | Animation / nhân vật chính | Làm cách chuyên nghiệp nhất. Tạm dùng **Nam #80** (`male-adult-10.glb`), sẽ đổi sau |
| 3 | Monorepo | Đồng ý, tại `E:\game-gta-online` |
| 4 | Thiết bị | Desktop trước. **Chặn tablet trở xuống** |
| 5 | Babylon | Bản cao nhất: **9.38.0** (pin chính xác) |
| 6 | Phạm vi map | **Toàn TP.HCM** |
| 7 | Online | Có (chưa làm ở M1; `@vn/chapter-sdk` chừa chỗ, plan mục B) |
| — | Khu khởi đầu | Khu nhà ổ chuột Quận 4: đã dựng **Xóm ven Kênh Tẻ** (Hẻm 183 Tôn Thất Thuyết) |

## Đã làm

| Hạng mục | Vị trí | Ghi chú |
|---|---|---|
| Monorepo npm workspaces, TS 7 strict, Vite 8, Vitest 5 | `package.json`, `tsconfig.json` | 9 package + 1 app + 1 chapter |
| Engine WebGPU/WebGL2, decoder tự host, phân loại GPU, tier + độ phân giải động | `packages/engine` | Decoder Draco/KTX2/meshopt/twgsl được pin theo v9.38.0 (`npm run setup:decoders`) |
| Atlas TP.HCM 3D Tiles: streaming, worker decode, gộp tile theo vật liệu, mask nhà (GLSL + WGSL), XCOL, mặt nước, floating origin | `packages/world` | Port từ shipper. Đã sửa lỗi mask trên Babylon 9 (`registerForExtraEvents`) |
| Ánh sáng: mặt trời theo thiên văn TP.HCM, Atmosphere vật lý, skylight, CSM, bloom/tone-map/vignette/grain, SSAO ở mức cực cao | `packages/render` | |
| Nhân vật #80 + animation retarget offline (idle/walk/run/sneak, 52 xương) + bộ trộn pose tự viết | `tools/retarget`, `packages/character` | Đồng bộ pha bước chân, khớp tốc độ chống trượt chân, nghiêng vào cua, quay đầu theo camera |
| Controller đi bộ kinematic: quán tính, trượt tường, bậc ≤ 0,4 m, không xuống nước, chờ khi thiếu dữ liệu | `packages/character/src/controller.ts` | |
| Camera vai: lò xo, đổi vai, FOV động, tự về sau lưng, va chạm hình cầu | `packages/camera` | |
| Input bàn phím/chuột (pointer lock)/tay cầm | `packages/input` | |
| **Xóm ven Kênh Tẻ Q4**: ~70 căn (nhà phố 2–4 tầng, nhà hẻm chắp vá, nhà sàn trên cột chìa ra kênh), 3 hẻm dọc + 2 hẻm ngang, cầu tàu, ghe, cột điện + dây điện võng, bảng hiệu tiếng Việt, xe máy đậu, quán cóc, cây, phơi đồ; texture thủ tục chạy trên Web Worker; lưới va chạm 0,25 m | `packages/district-q4` | ~14 draw call cho cả khu |
| Chương 1 "Xóm Kênh Tẻ" (plugin) | `chapters/free-roam` | |
| Trang Home, chọn 5 chương, màn tải theo tiến độ thật, HUD, menu tạm dừng + cài đặt, cổng chặn thiết bị | `apps/web/src/ui` | Home không nạp Babylon (84 KB gzip) |
| Dịch chuyển nhanh 7 địa danh (phím 1–7) để kiểm tra toàn TP.HCM | `apps/web/src/runtime/GameRuntime.ts` | Bến Thành, Nhà thờ Đức Bà, Nguyễn Huệ, Landmark 81, Chợ Lớn, Thủ Đức, Vũng Tàu |
| **Đời sống đô thị toàn TP.HCM**: đồ thị đường từ roads pack, giao thông IDM (xe máy/ô tô/buýt/tải, lái bên phải, nhường nút giao "không chặn hộp", gỡ kẹt 3 lớp), người đi bộ trên vỉa hè + hẻm Q4 (né người chơi, watchdog chống đứng đơ) | `packages/world/src/roads`, `packages/traffic`, `packages/npc` | Ngân sách theo tier (`LIFE_BUDGETS`); chẩn đoán `TrafficSim.why/still` |
| NPC sẵn sàng giọng nói: hồ sơ tên/nghề/giọng vi-VN-south, `VoiceProvider` (Silent/WebSpeech), `DialogueSource`, `ConversationService` (start/say/end + nhép miệng xương hàm), phím E | `packages/npc` | Thay giọng thật = viết một VoiceProvider mới |
| Kết xuất đám đông LOD lai: ≤ 16 m skinned (bóng CSM 4 người gần), xa hơn **VAT** (animation nướng vào texture, thin instance — gần 0 CPU); bóng tiếp xúc 1 lượt vẽ | `packages/npc/src/crowd.ts`, `vatCrowd.ts` | |
| Xe: thin instance theo mẫu, LOD0/LOD1 dùng chung vật liệu, mẫu xe máy + người lái gộp sẵn; khởi động shader trong màn tải (không giật lần đầu) | `packages/traffic/src/renderer.ts` | |
| Tối ưu renderer chung: `MaterialFreezer` (đóng băng vật liệu tĩnh, mở băng khi đổi tier/bóng), cache `ShadowGenerator.isReady` theo pass, gỡ morph target thừa của model người (−300 MB VRAM) | `packages/engine/src/materialFreezer.ts`, `packages/render/src/shadowReadyCache.ts`, `packages/character/src/library.ts` | Cảnh gốc 85 → ~117 FPS (RX 570, 1600×900, high) |

## Kiểm thử
- `npm run typecheck`: sạch. `npm test`: **29/29** (thêm: chống kẹt người chơi, giao thông 3 phút, lưới phố dày không kẹt nút, NPC vòng qua người chơi, MaterialFreezer).
- `node tools/qa/n2n.mjs`: luồng Home → chương → đi bộ → hoàng hôn/đêm → dịch chuyển Bến Thành/Landmark 81. **0 lỗi console/HTTP**, vào game **8,1 s**.
- N2N 29/11 (bật đủ xe + NPC, tier high): **0 lỗi**, nói chuyện NPC OK, NPC đi bộ 50 / **kẹt 0**, xe 303 / **đứng yên 8 s: 0**, FPS 59–66 trong lúc đi lại, p99 21–24 ms, **0 khung > 50 ms** khi chơi (chỉ có khi dịch chuyển — nạp vùng mới). Vào game ~15–17 s.
- Hiệu năng (perf.mjs, đứng yên): tắt đời sống đô thị 85 → 117 FPS sau tối ưu renderer; bật đủ 110 xe + 44 NPC: 38–48 → 71–80 FPS ở hẻm. Phố đông vẫn tốn ~4–9 ms do thêm ~100 lượt vẽ + chi phí nền của Babylon khi cảnh đa dạng hơn.
- Công cụ: `tools/qa/{n2n,perf,life-probe,life-timing,life-bisect,cpu-profile,alloc-profile,traffic-stall,vat-shot,stuck-probe}.mjs`.
- `node tools/qa/perf.mjs`: xem `docs/RESEARCH_GTA6.md` mục 3.

## Việc tiếp theo (theo ưu tiên)
1. WebGPU snapshot rendering / render bundle cho tile tĩnh → đổi `AUTO_BACKEND` sang WebGPU khi số đo vượt WebGL2.
2. Animation: thêm clip quay tại chỗ, bắt đầu/dừng, nhảy/rơi, sprint riêng; IK bàn chân; retarget runtime cho cả 200 model.
3. Đời sống đô thị: giảm giật khi dịch chuyển (nạp xe/người dần theo frame), xe lách/bấm còi quanh người chơi đứng giữa đường, giọng nói NPC thật.
4. Online (room, đồng bộ vị trí): tái dùng hạ tầng Supabase tự host của shipper/prison.
5. Atlas: mặt tiền chi tiết + landmark thủ công vùng trung tâm, DEM địa hình.
6. Giấy phép: ghi nguồn từng gói model (Mixamo/three.js cho animation Xbot, Sketchfab cho xe…).
