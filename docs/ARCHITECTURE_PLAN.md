# ARCHITECTURE PLAN — Game thế giới mở Việt Nam (Babylon.js + WebGPU, 5 Chapter)

> Ngày lập: 29/11/2026 · Phạm vi: Giai đoạn 1 (khảo sát chỉ đọc) + Giai đoạn 2 (plan).
>
> **Cập nhật 29/11/2026 (chiều)**: chủ dự án đã trả lời mục G.3, Milestone 1 đã được triển khai trong repo này.
> - Quyết định và trạng thái: [M1_STATUS.md](M1_STATUS.md).
> - Nghiên cứu GTA VI về camera/điều khiển/đồ hoạ: [RESEARCH_GTA6.md](RESEARCH_GTA6.md).
> - Thay đổi so với đề xuất ban đầu: Babylon **9.38.0** (thay vì 7.54.3/8.x); chặn tablet trở xuống.
> - Backend: chế độ "Tự động" tạm chọn WebGL2 vì đo được nhanh gấp ~2 lần WebGPU ở cảnh nhiều draw call (B.7 vẫn giữ: WebGPU khi có render bundle).
> - Physics M1: kinematic trên XCOL + lưới va chạm khu chi tiết (B.6 giữ nguyên).

## Quy ước bằng chứng

- `[S]` = `C:\game-shiper-online` · `[P]` = `E:\game-prison-online` · `[G]` = `E:\game-gta-online`
- `[S] src/presentation/view.ts:104` = file:dòng. "CHƯA XÁC MINH" = chưa kiểm chứng được bằng code/đo đạc.
- **Phần đọc theo metadata, không đọc toàn bộ:**
  - Atlas TP.HCM (~7,18 GB nén, 253.003 tile): chỉ đọc `meta.json`, `.tile-state-11.jsonl` (thống kê tile lá), header glTF của 2 tile lá dày nhất, kích thước texture mặt tiền.
  - 1.767 file GLB trong `[G] models/`: chỉ đọc JSON chunk (header glTF) bằng script riêng ở thư mục tạm, không giải nén mesh.
  - Shipper có ~103k dòng TS trong 1.459 file. Tôi chỉ đọc kỹ đường render, world HCM, streaming, collision, player, traffic, input, camera, bootstrap. Các venue (bar, spa, IELTS…) chỉ được liệt kê.

---

## A. Hiện trạng

### A.1 Tóm tắt 3 project

| Hạng mục | Shipper `[S]` "Phố Chạy" | Prison `[P]` "Một Ngày Mới" | GTA `[G]` |
|---|---|---|---|
| Loại | Game production đang chạy (self-host xeomvn.online) + nhiều app phụ (IELTS, LingoBloom, admin) | Game single-player + online tùy chọn | Chỉ là **thư viện model + 3 trang HTML mock**. Không phải repo git, không có package.json |
| Package manager / bundler | npm, Vite 6.4.5, 5 entry HTML (`vite.config.ts:41`) | npm, Vite ^6.1 (`vite.config.ts`) | Không có; mock nạp Babylon từ CDN **không pin version** (`glb-character-mock.html:43-44`) |
| Ngôn ngữ | TypeScript 5.9.3 strict (`tsconfig.json`) + Go (mapgen) | TypeScript strict | JS inline trong HTML |
| Babylon | `@babylonjs/core` **7.54.3** pin (`package.json:37`) | `^7.54.0`, cài đặt 7.54.3 (node_modules) | CDN "latest" |
| Engine | `new Engine(...)` **chỉ WebGL2** (WebGL1 fallback chỉ in cảnh báo) `src/presentation/view.ts:104-106`. Không có WebGPUEngine ở bất kỳ đâu (grep toàn `src`) | `new Engine(...)` WebGL2 `src/presentation/gameView.ts:60`. UI ghi rõ "WebGPU chưa bật" `src/ui/screens/SavesSettings.tsx:131` | `new BABYLON.Engine` |
| UI | React 19 + Zustand | React 19 + Zustand | DOM thuần |
| Physics | **Không có engine vật lý**. Kinematic tự viết: xe máy kiểu bicycle model + capsule đi bộ `src/simulation/player.ts:1-3`. Rapier chỉ nằm trong tài liệu (`docs/ARCHITECTURE/01-system-runtime.md`), không có trong `package.json` | Capsule kinematic vs AABB, grid 4 m `src/physics/physics.ts:1-3,18` | — |
| Kích thước code | 1.459 file / ~102.882 dòng TS trong `src` | 103 file / ~19.042 dòng | — |

### A.2 Vòng lặp, scene, camera, input, UI, state

**Shipper**
- Một Engine/Scene cho cả phiên (`src/presentation/view.ts:1-5`). `engine.runRenderLoop(renderTick)` ở `view.ts:853`. Simulation chạy trước render qua `onFrame(dt)`.
- Fixed-step: physics/player 60 Hz (`src/simulation/player.ts:46` `DT = 1/60`), traffic quyết định 20 Hz (`src/simulation/traffic.ts:1-4`).
- Camera: `FreeCamera` + boom góc thứ ba 4 m, collision theo AABB lô nhà, không pick mesh (`src/presentation/camera.ts:1-6`). Có thêm chase camera, camera trong nhà và nhiều camera riêng cho từng venue.
- Input: một lớp semantic chung cho keyboard, mouse, gamepad và touch (`src/input/input.ts:1-4`), có context `gameplay|ui|text|disabled`.
- State: domain reducer thuần + command/event có kiểu (`docs/ARCHITECTURE/01-system-runtime.md` §5). UI đọc projection qua Zustand.
- Lớp điều phối: `src/app/controller.ts` dài **1.576 dòng**.

**Prison**
- Vòng `requestAnimationFrame` trong `src/app/controller.ts:348-349`. Session bước cố định **30 Hz** (`src/simulation/session.ts:21`), tối đa 4 bước bù, có ghi "debt" (`session.ts:139-145`).
- Camera: `UniversalCamera`, boom 1,4–4,5 m, đổi vai trái/phải, collision bằng raycast vào physics port (`src/presentation/gameView.ts:38,154,314-333`).
- Input viết thẳng trong `GameView`: keyboard, mouse (pointer lock), gamepad, joystick ảo (`gameView.ts:142-180`).
- Kiến trúc lớp giống shipper: `domain / content / simulation / physics / presentation / persistence / ui / app` (README "Kiến trúc").

**GTA**
- Chỉ có `ArcRotateCamera` xem model, `ShadowGenerator` 1024, `createDefaultEnvironment` (`glb-character-mock.html:86-108`).

### A.3 Map TP.HCM

Map hiện tại là **atlas sinh từ dữ liệu mở**, do công cụ Go `[S] mapgen/` tạo ra. Không phải một file GLB lớn.

| Thuộc tính | Giá trị | Bằng chứng |
|---|---|---|
| Định dạng | **OGC 3D Tiles 1.1**: quadtree + HLOD, mỗi tile là một GLB (`KHR_mesh_quantization`, `EXT_mesh_gpu_instancing` cho cây) | `mapgen/README.md` §2; header tile mẫu |
| Phạm vi | TP.HCM sau sáp nhập (gồm Bình Dương, BR-VT, Côn Đảo). Bbox lon 105,98–108,43, lat 8,35–11,50 | `mapgen/out/hcm-full-20261110/meta.json` |
| Quy mô | 253.003 tile, sâu 11, tile lá 250 m. 2.811.360 nhà, 223.068 đường, 43.858.941 cây (đa số sinh thủ tục) | `meta.json` |
| Tam giác | Toàn bộ tile lá cộng lại ≈ 215 triệu. Mỗi tile lá: p50 = 4, p95 = 7.474, max = 41.763 | `meta.json trisByDepth`; thống kê `.tile-state-11.jsonl` |
| Dung lượng | GLB + XCOL nén gzip = **7.180.249.645 byte**. Mỗi tile lá: p50 8,7 KB, p95 130 KB, max 671 KB gz | `mapgen/docs/hcm-full-data.md:80-82`; jsonl |
| Mesh/material của 1 tile lá dày | 4 mesh, 14 primitive, **15 material dùng chung theo tên** (wall_tube/apt/office/house/shop, roof, road, marking, sidewalk, ground, green, water, foliage) và 10 PNG mặt tiền 512×512 dùng chung (`tiles/tex/*_a.png`, `*_e.png` cho đèn đêm) | header `tiles/11_332_1102.glb.gz`; `src/drone/map/glb.ts:28-60` |
| Cách load | **Streaming**: manifest được phân trang (`pages/r.x.y.json`, server sinh từ `tileset.json`, `build/droneAtlas.mjs:6-35`), chọn tile theo SSE (16 desktop / 22 mobile, `src/drone/map/streamer.ts:107`). Tối đa 4 fetch song song, hàng đợi 16/8, giữ tối đa 48/24 MB đang xử lý (`streamer.ts:119-125`). Decode GLB trong **Web Worker** (`src/drone/map/atlasWorker.ts`, `atlasDecoder.ts`) | |
| LOD | HLOD theo geometricError của 3D Tiles. Không có LOD mesh riêng cho từng nhà | `streamer.ts` |
| Instancing | Cây: `EXT_mesh_gpu_instancing` (3 mẫu cây). Đèn đường, đèn tín hiệu: thin instances (`view.ts:371-375` có ghi chú) | `mapgen/README.md` §3 |
| Culling | Frustum culling theo bounding box tile, tự viết (`streamer.ts:59-63`). Ẩn vật nhỏ theo khoảng cách (`view.ts` `cull`). **Không có occlusion culling** (CHƯA XÁC MINH là có dùng `OcclusionQuery` hay không; grep không thấy) | |
| Collision | **XCOL**: lưới chiều cao voxel 2,5D, độ phân giải 1 m, theo ô 250 m, stream theo nhu cầu (`maxActive 4, maxCells 48`), ô chưa biết coi như rắn (`src/drone/map/collision.ts:1,34`). Đường/vỉa hè là "ribbon" từ roads pack (`src/atlas/drivingWorld.ts:14-33`) | |
| Bản đồ đường | Roads pack theo ô (`roads-20261120`, 332 MB). Route graph nhị phân + **Contraction Hierarchies router** (`route-20261119/graph.bin` 95 MB; `src/hcm/world/hcmWorld.ts:67-69`). Places pack (26 MB) | |
| Navmesh | **Không có navmesh**. Có route graph cho xe; người đi bộ chỉ có ped-ring trên map cổ điển (`src/simulation/peds.ts:1`) | |
| Tọa độ | ENU mét; frame cục bộ gốc tại Bến Thành (`hcmWorld.ts:1-8`). Có rebase gốc (`streamer.setOrigin`, `streamer.ts:53-58`) | |
| Địa hình | **Phẳng**, chưa có DEM/coastline đầy đủ | `mapgen/docs/hcm-full-data.md` "Giới hạn" |
| Phục vụ production | `/api/drone-map/` (build arg `VITE_DRONE_ATLAS_BASE`) | `deploy/.state/.../release-features.mjs:19` |
| Hiệu năng đã đo | Viewer drone, RX 570, đứng yên sau khi tải xong: ~60 FPS, p95 ≤ 18,1 ms, JS heap ≤ 433,7 MB. `lastParseMs` lên tới 59,3 ms → **có hitch khi tải** | `hcm-full-data.md:92-104` |

Ghi chú: trên map HCM của shipper, map cổ điển bị ẩn (`src/presentation/hcm/worldView.ts:1-7,69`), tầm nhìn 4.000 m (`worldView.ts:46`).

### A.4 NPC và xe cộ

**Shipper**
- Người và xe đều **dựng bằng code** (procedural), dùng `StandardMaterial`/vertex color:
  - người: `src/presentation/humans.ts:1`, `humanGeometry.ts`, gait + IK hai xương (`humanKinematics.ts`);
  - xe: `src/presentation/vehicleModels.ts:1`.
- Grep `SceneLoader|ImportMeshAsync|LoadAssetContainer` trong `src`: **0 kết quả** → game không nạp GLB nhân vật/xe.
- Traffic AI: IDM, lane/connector, đèn tín hiệu 60 s, typed arrays, không cấp phát trong hot path (`src/simulation/traffic.ts:1-5,19-45`). Người đi bộ đi vòng quanh block (`peds.ts`).
- Mật độ theo tier: traffic 24/60/100, peds 8/20/40 (`src/simulation/localSession.ts:108`).
- **Trên map TP.HCM không có traffic/peds ambient**: chỉ populate khi `this.classic` (`localSession.ts:402-405,1234`). Lane graph gắn vào singleton `getCity()` của map cổ điển (`traffic.ts:44`). Map HCM chỉ có NPC của hệ thống phụ (NPC drivers, An Sương…).
- Pooling: có pool cho đồ ăn, vật cản (`restaurantFoodPool.ts`, `collision.ts` `pool`). Người dùng instance chung (`HumanParts`).

**Prison**
- Khoảng 60 NPC theo README (CHƯA XÁC MINH bằng chạy runtime; `src/content/npcs.ts:98-116` dựng mảng động).
- Người dựng thủ tục bằng `MeshBuilder` + hardware instancing có màu theo instance (`src/presentation/characters.ts:1-40,121`).
- AI: lịch → chọn slot (có reservation) → path → đi → làm (`src/simulation/npcAi.ts:1`). Nav là đồ thị zone + waypoint, "navmesh chưa xác minh" (`src/simulation/nav.ts:1-2`).

**GTA — thư viện model** (đọc header glTF)

| Thư mục | Số file | Dung lượng | Tam giác TB / max | Nén | Animation | Rig |
|---|---|---|---|---|---|---|
| `models/humans-100` | 200 | 353 MB | 36.079 / 68.221 | 200/200 Draco + quantization. Texture: 58 KTX2, 142 WebP | **0/200 có animation** | 200/200 có skin. 58 model 1 skin (53–81 joint, họ `Bip01 *` kiểu 3ds Max Biped). 142 model đa skin (84–129 joint, họ `Hips/Spine/…`) |
| `models/vehicles-200` | 553 (manifest 553, tên thư mục "200") | 593 MB | 26.740 / **1.353.401** (`axis-bmw-m3-sedan-topaz-blue-car.glb`, max 49,9 MB) | 87 Draco, 4 meshopt, còn lại không nén | 44 file (chủ yếu "tick", vài xe tăng/robot) | 11 có skin |
| `models/buildings-furniture` | 1.000 | 124 MB | 1.303 / 41.780 | **0 nén mesh** | 122 ("tick") | — |
| `models/mock` | 14 (Xbot, Soldier, Michelle, CesiumMan…; bản thường + bản .draco) | 28 MB | | 7 Draco | 10 có: Idle/Walk/Run/TPose… | Rig khác nhau |

- Có 3 file xe mà parser của tôi không đọc được (`flight-320.glb`, `flight-paraglider.glb`, `flight-ulac.glb`). **CHƯA XÁC MINH** file hỏng hay khác định dạng.
- Generator của xe rất hỗn tạp: THREE.GLTFExporter 232, UnityGLTF 122, Sketchfab ~30, FBX2glTF, Blender…
- **Không có file license/nguồn gốc nào** trong `models/` (grep `license|cc-by|rocketbox` = 0).

### A.5 Nhân vật người chơi — Nam #80

Cách đánh số trong mock: tab "Nam" lọc `m.gender === 'Nam'` (`glb-character-mock.html:153`), giữ thứ tự manifest. Nhãn là `idx + 1` (`:166`). Bấm tab sẽ reset `currentIndex = 0` (`:180`).

| Mục | Kết quả |
|---|---|
| Model | **`male-adult-10`** ("male adult 10", tuổi "Trung niên/Lớn tuổi", region "Đa quốc gia") — phần tử thứ 80 trong 103 model Nam |
| File | `E:\game-gta-online\models\humans-100\male-adult-10.glb`. Mock nạp qua URL `/models/humans-100/male-adult-10.glb` (`:120`) |
| Dung lượng | 484.276 byte (raw trước Draco 593.748). Manifest ghi "Draco" |
| Hình học | 1 mesh, 3 primitive, **3.404 tam giác**, 2.253 đỉnh. 3 material: `m024_head`, `m024_body`, `m024_opacity` |
| Texture | 5 texture **KTX2 (`KHR_texture_basisu`)**. Mô tả trong mock "WebP 512px" **không đúng** với file này |
| Skeleton | 1 skin, **80 joint**: `Bip01 Pelvis/Spine/Spine1/Spine2/Neck/Head`, chân `Thigh/Calf/Foot/Toe0`, tay `Clavicle/UpperArm/Forearm/Hand/Finger0..42`, khoảng 28 bone mặt (`LEye`, `MJaw`, `MTongue`, blink, eyebrow…) |
| Scale/hướng | Node gốc `m024_hipoly_81_bones_opacity`: scale 0,01 (đơn vị gốc cm), xoay −90° quanh Y (quaternion y = −0,7071), pelvis cao 0,895 m. Mock tự scale về cao 1,8 m (`:131-134`), nên chiều cao gốc **CHƯA XÁC MINH** (vị trí đã lượng tử hóa). Ước lượng khoảng 1,75–1,8 m |
| Animation | **KHÔNG CÓ clip nào** (idle/walk/run đều không có). `animationGroups[0].start` trong mock (`:137`) không chạy gì |
| Nguồn gốc | Tên kiểu `mXXX_hipoly_81_bones` + rig `Bip01` **giống quy ước của thư viện Microsoft Rocketbox** (giấy phép MIT, có bộ animation Biped đi kèm). **CHƯA XÁC MINH** vì không có file nguồn/license |

Khả năng nhầm lẫn:
1. Nếu ô tìm kiếm có chữ, số 80 sẽ là model khác.
2. `[S] public/glb-character-mock.html` là **bản sao giống hệt** (diff rỗng). Nhưng shipper không có `models/`, nên mock chỉ chạy được khi phục vụ từ gốc `[G]`.

### A.6 Asset pipeline

- **Atlas**:
  - quantization + instancing, gzip từng tile, PNG mặt tiền dùng chung;
  - decode trong worker, đưa lên GPU có backpressure (`streamer.ts`);
  - **không dùng KTX2/Draco/meshopt** cho tile (tile chỉ có `KHR_mesh_quantization`, `EXT_mesh_gpu_instancing`).
- **Thư viện `[G]`**: người đã qua glTF-Transform (Draco + KTX2/WebP). Xe và nhà phần lớn **chưa tối ưu**: xe 1,35 triệu tam giác, nhà không nén.
- **Cache**: shipper có PWA (`build/pwa.mjs`). Atlas có `cache-control: public,max-age=300` (`build/droneAtlas.mjs:33`), cache ngắn.
- **Loading screen**: shipper có boot FSM + `progress()` theo bước (`view.ts:102,118-120`), warm-up shader (`shaderWarmup.ts`). Prison có các stage `buildWorldStage/buildCharactersStage/warmStage` (`gameView.ts:79-94`).
- **Bundle shipper (dist)**: chunk lớn nhất `Joystick-*.js` 5,1 MB (1,13 MB gzip) chứa Babylon core. `runtime-*.js` 2,67 MB (600 KB gzip). 118 file import barrel `@babylonjs/core`, chỉ 6 file import sâu.

### A.7 Giống nhau, lặp code, đặc thù

| Nhóm | Shipper | Prison | Đánh giá |
|---|---|---|---|
| Lớp domain thuần, command/event, ledger idempotent | Có | Có (README) | **Cùng triết lý, khác code** → tách `shared` (types/event bus/rng/clock) |
| Persistence IndexedDB nhiều ô + thế hệ + checksum, cloud CAS | Có | Có | Trùng ý tưởng → `packages/persistence` |
| Supabase self-host, auth, online room | Có | Có (`src/online/*`) | Trùng → `packages/net` |
| Input semantic + touch/gamepad | `src/input/*` | trong `GameView` | Shipper tốt hơn → lấy shipper làm gốc |
| Camera third-person có collision | `camera.ts` + `cameraCollision.ts` | `gameView.ts:314-333` | Viết lại một bản chung |
| Người procedural instanced | `humans.ts` | `characters.ts` | Cả hai sẽ bị **thay** bằng GLB rig thật. Giữ làm LOD xa/crowd rẻ |
| Tier đồ họa, dynamic resolution | Rất kỹ (`view.ts:58-91,226-325`, `gpuTier.ts`) | Đơn giản (`gameView.ts:96-120`) | Lấy shipper |
| Đặc thù chapter | Đơn hàng, xe máy, 25+ venue, phone UI, giao thông | Lịch trại, nhu cầu, quan hệ, lao động | Ở lại trong chapter |

### A.8 Hiệu năng hiện tại

- **Shipper** có tier `low/medium/high/ultra` (`view.ts:68-73`):
  - MSAA trên mobile, CSM 2 tầng ở ultra (`view.ts:385`), `DefaultRenderingPipeline` (`:358`), `GlowLayer` (`:373`), `ReflectionProbe` 64 px chỉ cho sky (`:196`);
  - đo thời gian GPU bằng `EngineInstrumentation` (`:282`) để hạ độ phân giải trước khi rớt frame;
  - gom dirty material khi đổi tier (`:265-271`), ghi chú hitch 0,4–4 s khi đổi tier trước khi sửa.
- **Điểm nghẽn có bằng chứng**:
  1. parse/decode tile tới 59 ms (`hcm-full-data.md:104`) → hitch khi bay/chạy nhanh;
  2. manifest gốc 49 MB JSON (đã giảm bằng phân trang server);
  3. JS heap ~430 MB khi đứng yên trên atlas;
  4. đổi material state → biên dịch lại shader (ghi chú ở `view.ts:4`, `:203-207`).
- **CHƯA XÁC MINH**: số draw call/tam giác thực tế của game khi chạy trên HCM ở từng tier (shipper tự ghi "chưa có số đo game shipper", `docs/PERFORMANCE/02-budgets-benchmarks.md:5`). GC per-frame chưa có profile.
- **Prison**: shadow 1024/2048, merge mesh theo zone + vertex color (`worldBuilder.ts:1-2`), cull 28–56 m. Chưa có số đo.

### A.9 Nợ kỹ thuật, coupling, global state, hardcode

1. **`view.ts` import khoảng 40 renderer venue** (`view.ts:15-60`) và `controller.ts` 1.576 dòng → god module. Không tách nổi một chapter nếu không tách hai file này.
2. **Singleton `getCity()`** (62 chỗ gọi trong `src`) gắn traffic, peds, collision vào map cổ điển → traffic không chạy trên HCM.
3. **Tọa độ "túi" (pocket)** cho venue trong nhà nằm ở vùng xa của map nhỏ (`worldView.ts:107-118`). Đây là mẹo chạy được nhưng dễ xung đột khi dùng chung một world.
4. **Repo shipper chứa app không phải game** (IELTS, LingoBloom, learner, admin) trong cùng Vite config (`vite.config.ts:41`).
5. **Hardcode đường dẫn Windows**:
   - 335 script shipper hardcode `C:/Program Files/Google/Chrome/...`;
   - `scripts/audit-all-apps.mjs:9` trỏ tới `C:/Users/Admin/.gemini/...`;
   - prison `scripts/admin-e2e.mjs:8` đọc `C:/game-prison-online/.env` trong khi repo nằm ở E: → **script này hỏng**;
   - `src/` của cả hai không có đường dẫn ổ đĩa (grep sạch).
6. **Đường dẫn atlas phụ thuộc thư mục có ngày** trong `vite.config.ts:24-26` (`roads-20261120`, `map-20261121`…).
7. **Global trên `window`** khi chạy QA (`src/app/runtime.ts:15`, `view.ts:112`): chấp nhận được vì chỉ bật ở dev/qa.
8. **`[G]` không có git, 1,1 GB asset không có license** → rủi ro mất dữ liệu và rủi ro pháp lý. Xe mang **tên thương hiệu thật** (BMW, Ferrari, Lamborghini, Porsche…).
9. **Material plugin GLSL tự viết** (`GroundPavingPlugin`, `BuildingMaskPlugin`, `GroundReplacementPlugin` trong `src/drone/map/glb.ts:7-9`). Khi chuyển WebGPU, các plugin này cần bản WGSL hoặc phải đi qua bước transpile GLSL→WGSL (chậm hơn, CHƯA XÁC MINH chạy đúng).
10. Mock `[G]` nạp Babylon "latest" từ CDN → kết quả xem model thay đổi theo thời gian.

### A.10 Bảng: tái sử dụng / refactor / bỏ

| Thành phần | Tái sử dụng được | Cần refactor | Bỏ / thay |
|---|---|---|---|
| `[S] mapgen/` (Go) + atlas HCM 7,18 GB | ✅ giữ nguyên làm nguồn map | Thêm DEM, KTX2, ghi XCOL đa tầng (sau) | |
| `[S] src/drone/map/*` (streamer, decoder worker, glb, collision) | ✅ lõi `packages/world` | Bỏ phụ thuộc `atlas/roads`, venue mask. Thêm WGSL cho plugin | |
| `[S] src/atlas/*` (roads, drivingWorld, nearRoadSurface, lamps) | ✅ | Tách khỏi `getCity()`/An Sương/branches (`drivingWorld.ts:1-8`) | |
| `[S] src/hcm/routing/*` (CH router, graph, snap) | ✅ `packages/world-nav` | Ít | |
| `[S] src/input/*` | ✅ `packages/input` | Bỏ action riêng của shipper (hitch, gear…) thành cấu hình | |
| `[S] view.ts` tier/dynamic-res/gpuTier | ✅ ý tưởng + code đo | Viết lại thành `RenderPipelineManager` không biết venue | Phần gắn venue |
| `[S] traffic.ts` IDM + typed arrays | ✅ thuật toán | Đổi nguồn lane từ `getCity()` sang lane graph sinh từ roads pack HCM | |
| `[S] humans.ts`, `vehicleModels.ts` procedural | Chỉ làm impostor/LOD xa | | Thay bằng GLB rig thật cho cận cảnh |
| `[S]` venue (bar, spa, temple…), phone, order | ✅ trong chapter shipper | Đóng gói thành nội dung chapter | |
| `[P]` domain/content/npcAi/nav | ✅ trong chapter prison | Thế giới trại thành "interior cell" đặt vào HCM | |
| `[P]` worldBuilder/characters procedural | Tạm thời | | Thay dần bằng asset |
| `[P]/[S]` persistence, net (Supabase) | ✅ hợp nhất | Gộp 2 bản thành 1 | |
| `[G]` humans-100 | ✅ (sau khi có license và animation) | Retarget/thêm clip | |
| `[G]` vehicles-200 | Một phần | Giảm poly, nén, chuẩn hóa pivot/bánh, **đổi tên/logo thương hiệu** | Xe vũ trụ, xe tăng… (nếu không hợp bối cảnh) |
| `[G]` buildings-furniture | Một phần (nội thất, đạo cụ) | Nén meshopt/KTX2 | Kenney low-poly nếu lệch phong cách |
| `[G]` mock HTML | Làm công cụ QA asset | Pin version | |

---

## B. Kiến trúc đề xuất

### B.1 Monorepo: **có**

**Đề xuất: monorepo npm workspaces (hoặc pnpm) tại `E:\game-gta-online`. Turborepo là tùy chọn khi số package lớn hơn 8.**

Lý do (theo thứ tự ưu tiên: hiệu năng > tái sử dụng > đơn giản > tốc độ):
- **Tái sử dụng**: 5 chapter dùng chung engine/world/asset. Polyrepo sẽ phải publish package nội bộ cho mỗi thay đổi engine, và shipper với prison đã trùng persistence/net/input.
- **Hiệu năng**: một bundle engine duy nhất, cache chunk dùng chung giữa các chapter (Babylon ~1,1 MB gzip chỉ tải một lần).
- **Đơn giản**: hai repo hiện tại cùng dùng npm + Vite + TS strict + Vitest. Workspaces không cần công cụ mới.
- **Đánh đổi**: shipper đang chạy production với người chơi thật. **Không chuyển shipper vào monorepo ở M1.**
  - Dùng mô hình "strangler": monorepo mới phát triển lõi. Shipper giữ nguyên.
  - Các module được **port có kiểm thử tương đương** (cùng fixture, cùng kết quả) sang `packages/*`.
  - Chỉ khi chapter shipper chạy được trên lõi mới mới chuyển repo (git subtree/filter-repo để giữ lịch sử).
  - Cái giá: có một giai đoạn code bị nhân đôi.

### B.2 Packages

| Package | Trách nhiệm | Nguồn port |
|---|---|---|
| `@vn/shared` | types, event bus có kiểu, RNG có seed, clock (service/world/UTC như `[S] docs/ARCHITECTURE/01` §4), config, math pool (Vector tạm) | `[S] domain/rng`, `[P] domain/util` |
| `@vn/engine` | `createEngine()` WebGPU → WebGL2, render loop, `QualityManager` (tier + dynamic resolution + GPU timer), shader warm-up, context-lost, instrumentation | `[S] view.ts:58-325`, `gpuTier.ts`, `shaderWarmup.ts`, `frameGuard.ts` |
| `@vn/render` | Ánh sáng/sky/IBL, shadow (CSM), post-process, material library PBR + plugin (WGSL/GLSL) | `[S] sky.ts`, plugin trong `drone/map` |
| `@vn/assets` | Asset manifest có hash, loader GLB (Draco/meshopt/KTX2), cache refcount ("lease"), container → instance, LOD, pool | mới (theo `[S] 01-system-runtime` §6 "asset leases") |
| `@vn/world` | Atlas 3D Tiles streamer, decode worker, XCOL collision, roads pack, ground surface, floating origin, `Region` (bật/tắt vùng) | `[S] drone/map/*`, `atlas/*` |
| `@vn/world-nav` | Route graph, CH router, snap, lane graph (cho traffic), ped graph (mới) | `[S] hcm/routing/*` |
| `@vn/physics` | `PhysicsPort`: M1 kinematic capsule trên XCOL. Sau đó adapter Havok | `[S] player.ts` (phần đi bộ), `[P] physics.ts` |
| `@vn/entities` | Player controller, character rig + animation graph, NPC crowd (data-oriented), vehicle, traffic sim | `[S] traffic.ts`, `peds.ts` |
| `@vn/input` | Semantic input, context stack, rebind, touch/gamepad | `[S] src/input/*` |
| `@vn/camera` | Third-person, chase, first-person, collision với XCOL | `[S] camera.ts`, `cameraCollision.ts`, `[P] gameView.ts:300-333` |
| `@vn/ui` | React shell, HUD primitives, menu, loading, settings, i18n | `[S] ui/components`, `[P] ui/components.tsx` |
| `@vn/persistence` | Slot, thế hệ, checksum, migration, cloud CAS | gộp `[S]`, `[P]` |
| `@vn/net` | Auth/Supabase self-host, room, time sync | gộp `[S] net/*`, `[P] online/*` |
| `@vn/chapter-sdk` | Interface `Chapter`, `ChapterContext`, mission/spawn API, lifecycle | mới |
| `apps/web` | Home, chọn chapter, loading, host runtime | mới |
| `apps/asset-viewer` | Thay 3 mock HTML (pin version, đo DC/tri/VRAM) | `[G] *.html` |
| `chapters/shipper`, `chapters/prison`, `chapters/c3..c5` | Nội dung + gameplay | `[S]`, `[P]` |
| `tools/mapgen` (Go), `tools/asset-pipeline` | Sinh atlas; glTF-Transform pipeline | `[S] mapgen` |

Quy tắc phụ thuộc (ESLint import boundary, giống gate trong `[S] 01-system-runtime` §2):
- `shared` không import gì.
- `domain` của chapter không import Babylon/React.
- `chapters/*` chỉ import qua `chapter-sdk` và các package công khai, **không import lẫn nhau**.

### B.3 Chapter là plugin

```ts
// @vn/chapter-sdk (phác thảo, chưa code)
export interface ChapterManifest {
  id: 'shipper' | 'prison' | string;
  title: string;
  version: string;
  regions: RegionId[];            // vùng map cần (ví dụ 'q1-core', 'prison-interior')
  assetBundles: string[];         // id bundle trong asset manifest, tải trước khi "ready"
  spawn: SpawnRule;               // điểm vào an toàn (đã collision-ready)
  needs: { traffic?: TrafficProfile; crowd?: CrowdProfile; timeOfDay?: TimeRule; weather?: WeatherRule };
}
export interface Chapter {
  manifest: ChapterManifest;
  load(ctx: ChapterContext, signal: AbortSignal): Promise<void>;   // nạp nội dung, đăng ký mission
  start(save: ChapterSave | null): void;
  fixedUpdate(dt: number): void;    // gọi theo tick chung
  frameUpdate(dt: number, alpha: number): void;
  ui(): React.ComponentType;        // HUD riêng của chapter
  serialize(): ChapterSave;
  unload(): Promise<void>;          // phải trả hết lease/listener/mesh — có test đếm
}
export interface ChapterContext {
  world: WorldApi;            // regions, query mặt đất, raycast XCOL, POI, route
  entities: EntityApi;        // spawnPlayer/NPC/vehicle từ pool
  missions: MissionApi;       // trigger, objective, marker
  ui: UiApi; input: InputApi; audio: AudioApi; save: SaveApi; events: EventBus;
}
```

**Chuyển chapter**:

```
Home → ChapterLoader:
  1. chapter cũ unload() → kiểm tra số lease/entity về baseline
  2. GIỮ: engine, atlas tiles đang thấy, material/texture dùng chung, player rig
  3. NHẢ: bundle riêng của chapter cũ (refcount = 0)
  4. bật regions mới → stream tới khi "collision-ready" quanh spawn
  5. chapter mới load() → start()
```

- Không tạo Engine mới khi đổi chapter. Shipper đã có quy tắc "một Engine/Scene cho cả phiên" (`view.ts:1-2`).
- **Dùng chung map nhưng bật/tắt khác nhau**: `RegionSet` (polygon + cờ) điều khiển:
  - vùng chơi được;
  - mask ẩn nhà atlas để thay bằng model riêng (đã có `BuildingMasks`, `streamer.enableBuildingMasks`, `worldView.ts:89`);
  - mật độ traffic/crowd;
  - POI/mission được phép.
- Interior (nhà tù, quán bar) chuyển thành **interior cell** có tọa độ riêng, không còn "túi" trong map cổ điển. Khi vào, tắt atlas như `setPocket` hiện tại (`worldView.ts:107-118`).

### B.4 ECS hay OOP: **lai, không dùng ECS framework ở M1**

- **Data-oriented (SoA typed arrays)** cho thứ có số lượng lớn: traffic, crowd, tree instances, projectile. Cách này đã chứng minh hiệu quả trong `[S] traffic.ts:19-45`.
- **OOP/service** cho gameplay: mission, dialogue, venue, chapter. Hai codebase hiện tại đều viết theo kiểu này, viết lại sẽ tốn nhiều mà không thêm hiệu năng.
- Xem lại bitECS khi profile cho thấy chi phí cập nhật entity vượt 2 ms/frame. Shipper cũng ghi nguyên tắc tương tự (`01-system-runtime` §2).

### B.5 Worker / OffscreenCanvas / SharedArrayBuffer

| Công nghệ | Dùng ở đâu | Khi nào |
|---|---|---|
| Web Worker | Decode tile GLB (đã có), decode XCOL, sinh mặt đường gần (đã có `roadSurfaceWorker.ts`), route/CH query, traffic vùng xa, decode Draco/KTX2 (Babylon đã dùng worker) | M1 (tile, XCOL), M2 (route, traffic) |
| OffscreenCanvas | **Không** ở M1. Input/DOM/IME/React cần main thread; chi phí chuyển dữ liệu chưa đo (shipper cũng hoãn, `01-system-runtime` §3 "S40") | Spike ở M4 |
| SharedArrayBuffer | Chia sẻ transform traffic/crowd giữa sim worker và render mà không copy. **Cần COOP/COEP** → phải kiểm Cloudflare Tunnel, Supabase, iframe/ads | Sau gate hỗ trợ trình duyệt, M3+ |

### B.6 Physics: **Havok (Babylon Physics V2), đưa vào theo giai đoạn**

- **M1**: chưa cần rigid body. Collision người đi bộ dùng **XCOL 2,5D + ribbon đường** như `AtlasDrivingWorld` (`drivingWorld.ts:84-108`). Lý do: dữ liệu đã có cho toàn TP.HCM, rẻ (tra lưới O(1)), không phải sinh collider mesh cho 2,8 triệu nhà. Giới hạn: không có mái, ban công, nhiều tầng.
- **M2+**: Havok cho xe ô tô, va chạm vật thể, ragdoll và đạo cụ.
  - Lý do: plugin chính thức của Babylon, WASM nhanh, có character controller và vehicle.
  - Rapier là lựa chọn thay thế (deterministic tốt hơn cho online), nhưng phải tự viết cầu nối Babylon.
  - Collider của atlas sinh **cục bộ quanh người chơi** (box từ XCOL trong bán kính 150 m, tái tạo khi di chuyển), không nạp toàn map.
- Lưu ý: "sim authority" hiện tại là kinematic tất định. Havok không tất định giữa các máy, nên phần online/authoritative cần giữ kinematic cho logic quan trọng.

### B.7 Engine: WebGPU-first, fallback WebGL2

```ts
// phác thảo
async function createEngine(canvas, prefs) {
  if (prefs.backend !== 'webgl2' && await WebGPUEngine.IsSupportedAsync) {
    const e = new WebGPUEngine(canvas, { antialias: false, powerPreference: 'high-performance' });
    try { await e.initAsync(); return e; } catch { /* rơi xuống WebGL2 */ }
  }
  return new Engine(canvas, false, { stencil: true, powerPreference: 'high-performance' });
}
```

- Ghi lại backend đang dùng vào telemetry. Cho người chơi chọn tay trong Cài đặt.
- **Phiên bản Babylon**: hiện 7.54.3. Đề xuất spike Babylon 8.x (shader WGSL gốc giúp giảm transpile, cải thiện WebGPU) và **pin chính xác version** sau spike. Nếu spike thất bại thì giữ 7.54.3.
- Dùng **WebGPU snapshot rendering** (render bundle) cho tile tĩnh. Đây là lợi thế lớn nhất của WebGPU với hàng nghìn draw call tĩnh. Cần kiểm tra tương thích với tile bật/tắt mỗi frame (`streamer.ts:111`).

---

## C. Chiến lược tái sử dụng 100% đồ họa map TP.HCM, NPC, xe

### C.1 Map TP.HCM — giữ nguyên asset, không chuyển pipeline ở M1

1. **Dùng đúng atlas `hcm-full-20261110`** (build ID `18e6af209f94fa70`) và các pack roads/route/places/map. Không sinh lại dữ liệu.
2. **Phục vụ**:
   - dev: middleware Vite đọc thư mục cấu hình bằng biến môi trường `ATLAS_DIR` (không hardcode ổ đĩa, không copy 7 GB);
   - production: dùng chính endpoint `/api/drone-map/` đang có.
3. **Port** `streamer.ts`, `atlasDecode*`, `atlasWorker.ts`, `glb.ts`, `collision.ts` + `mapgen/viewer/collision-grid.js` sang `@vn/world`.
   - Test parity: cùng tile, cùng camera → cùng tập tile chọn và cùng số đỉnh.
4. Material plugin (paving, mask, ground replacement) phải có **bản WGSL**. Đây là việc bắt buộc trước khi bật WebGPU mặc định.
5. **Nâng cấp dần (M3+)**:
   - KTX2 cho texture mặt tiền;
   - meshopt cho tile (nhỏ hơn gzip, decode nhanh hơn);
   - DEM địa hình;
   - nhà landmark thủ công (Bến Thành, Bitexco, Landmark 81…) thay nhà atlas bằng `BuildingMasks`, cơ chế shipper đã dùng cho chi nhánh (`worldView.ts:89`).

**Rủi ro**:
- Atlas là "đại khái": 99,84% chiều cao do ước lượng, địa hình phẳng (`hcm-full-data.md:66,84`) → đi bộ cận cảnh sẽ thấy nhà khối.
- 7,18 GB phải được CDN cache tốt. Hiện `max-age=300`.
- Tile cha hiển thị trong lúc chờ tile con → có pop-in khi chạy nhanh.

### C.2 NPC và người chơi

- **Asset**: `[G] humans-100` (200 model).
  - Chuẩn hóa thành **2 họ rig**: `Bip01` (58 model) và `Hips/Spine` (142 model).
  - Mỗi họ có một bộ animation dùng chung qua `AnimationGroup` retarget theo tên bone. Babylon retarget theo tên node khi clone `AnimationGroup` (`targetConverter`).
- **Animation**: không có sẵn (0/200 model). Phương án, xếp theo đề xuất:
  1. **Bộ animation Biped đi kèm thư viện Rocketbox** nếu xác minh đúng nguồn (MIT). Khớp ngay rig `Bip01` của #80.
  2. Retarget từ Mixamo (cần đọc điều khoản; không phân phối lại file gốc). Cần retarget theo tỉ lệ xương.
  3. Gait procedural của shipper (`gait.ts` + `humanKinematics.ts` two-bone IK) áp lên xương `Bip01` làm phương án dự phòng. Kém tự nhiên hơn.
- **Crowd**:
  - cận cảnh (< 30 m): GLB skinned, tối đa N theo tier;
  - trung (30–80 m): **baked vertex animation texture** (VAT) + thin instances, không skin CPU/GPU từng con;
  - xa: người procedural instanced của shipper/prison hoặc impostor.
  - Đây là cách duy nhất để đạt mật độ đông người kiểu phố Việt Nam.
- **Rủi ro**: model đa skin (7–9 skin, 84–129 joint) tốn draw call, mỗi người 7–9 lần vẽ. Cần gộp mesh/atlas texture trong pipeline. Nguồn gốc 142 model này **CHƯA XÁC MINH**.

### C.3 Xe

- Lấy `[G] vehicles-200` qua pipeline:
  - chuẩn hóa trục (+Z tiến, +Y lên, mét);
  - tách bánh xe thành node riêng có pivot;
  - LOD0 ≤ 60k tam giác (desktop), LOD1 ≤ 15k, LOD2 ≤ 3k;
  - meshopt + KTX2;
  - 1 material atlas cho thân xe kèm màu sơn theo instance.
- Xe máy (đặc trưng VN, chỉ có 14 model "Xe máy & Xe đạp") phải bổ sung. Dùng xe máy procedural của shipper làm tạm.
- **Đổi tên/logo thương hiệu** trên toàn bộ xe thật trước khi phát hành.
- Traffic HCM: sinh **lane graph từ roads pack** (đã có class, bề rộng, `oneway`), tái dùng thuật toán IDM của `traffic.ts`.

---

## D. Chiến lược hiệu năng

### D.1 Kỹ thuật

| Kỹ thuật | Áp dụng |
|---|---|
| Chunk streaming | Giữ quadtree 3D Tiles + SSE. Thêm **ưu tiên theo hướng/tốc độ** (đã có `setGroundFocus`, `wantTrajectory` ở `collision.ts:44-49`). Ngân sách upload GPU ≤ 2 ms/frame. Chia nhỏ `commit` của tile lớn qua nhiều frame |
| LOD | HLOD atlas (có sẵn). Asset GLB: 3 mức + crossfade/dither. Người: skinned → VAT → impostor |
| Thin instances | Cây (đã có), đèn, cột điện, biển hiệu, xe đỗ, crowd VAT, xe traffic xa |
| Culling | Frustum per-tile (có), khoảng cách theo kích thước (có `cull`). Thêm **occlusion theo XCOL** (raymarch lưới chiều cao 2,5D, rẻ) cho khu đô thị dày. Spike `OcclusionQuery` của Babylon cho landmark |
| Texture | KTX2/Basis (UASTC cho normal, ETC1S cho albedo), atlas mặt tiền, mip đầy đủ. Ngân sách texture theo tier |
| Mesh | meshopt (decode nhanh hơn Draco, hợp cho streaming). Draco chỉ cho asset tĩnh lớn tải một lần |
| Object pooling | Mọi entity spawn/despawn: NPC, xe, đạn, decal, marker. Vector/Matrix tạm dùng scratch (shipper đã làm `TwoBoneScratch`, `tmpS`) |
| Material state | Giữ quy tắc shipper: không đổi `renderList/includedOnly/receiveShadows`/đèn mỗi frame (`view.ts:4`). Warm-up shader trước khi vào game. Gom dirty (`batchDirty`) |
| WebGPU | Snapshot rendering cho tile tĩnh. Compute shader cho culling/VAT ở M4 |

### D.2 Ngân sách đề xuất (mục tiêu, phải đo để xác nhận)

| Chỉ số | Desktop "high" (GPU tầm RX 570/GTX 1060, 1080p) | Desktop "ultra" (RTX 3060+, 1440p) | Mobile "medium" (Adreno 730+/Apple A15+) | Mobile "low" |
|---|---|---|---|---|
| FPS / frame p95 | 60 / ≤ 16,7 ms | 60–120 / ≤ 16,7 ms | 30 / ≤ 33,3 ms | 30 / ≤ 33,3 ms |
| CPU main thread p95 | ≤ 8 ms | ≤ 6 ms | ≤ 14 ms | ≤ 16 ms |
| Draw calls (WebGL2) | ≤ 900 | ≤ 1.400 | ≤ 250 | ≤ 150 |
| Draw calls (WebGPU + bundle) | ≤ 2.000 | ≤ 3.000 | ≤ 400 | ≤ 250 |
| Tam giác thấy được | ≤ 3 M | ≤ 6 M | ≤ 700 k | ≤ 350 k |
| VRAM ước tính (texture + buffer + RT) | ≤ 1,5 GB | ≤ 3 GB | ≤ 450 MB | ≤ 300 MB |
| JS heap | ≤ 500 MB (hiện ~434 MB chỉ với atlas) | ≤ 700 MB | ≤ 300 MB | ≤ 220 MB |
| Upload GPU / frame | ≤ 2 ms | ≤ 2 ms | ≤ 3 ms | ≤ 3 ms |
| Hitch | 0 frame > 50 ms ngoài loading | — | 0 frame > 100 ms | — |
| Home → điều khiển được (cache lạnh, 50 Mbps) | ≤ 10 s | ≤ 10 s | ≤ 15 s | ≤ 20 s |
| Skinned characters cận cảnh | 24 | 40 | 8 | 4 |

So sánh: ngân sách cũ của shipper (high ≤ 450 DC, ≤ 1,3 M tam giác; `docs/PERFORMANCE/02-budgets-benchmarks.md:16-17`) là cho WebGL2 và phong cách đơn giản. Ngân sách trên cao hơn vì mục tiêu "chân thực" và có WebGPU. **Phải đo trước khi cam kết.**

### D.3 Cách đo

- **Babylon**:
  - `EngineInstrumentation.captureGPUFrameTime` (shipper đã dùng);
  - `SceneInstrumentation` (draw call, frame, render target);
  - Babylon Inspector (`scene.debugLayer`) chỉ trong dev.
- **Spector.js** cho WebGL2 (capture một frame, đếm state change). **Chrome DevTools Performance** + "WebGPU" trong `chrome://gpu`. Với WebGPU dùng timestamp query khi được phép.
- **Bản đo tự động** (Playwright, kế thừa `[S] scripts/atlas-performance-n2n.mjs`):
  - tuyến camera cố định (đi bộ Bến Thành → Nguyễn Huệ → Bitexco; xe máy Q1 → Q3), 3 lần cold + 3 lần warm;
  - ghi p50/p95/p99 frame, DC, tris, heap, số tile, `lastParseMs`;
  - fail nếu vượt ngân sách. Chạy trên `127.0.0.1` (theo AGENTS.md).
- Đường dẫn Chrome **lấy từ biến môi trường** `CHROME_PATH`, không hardcode.
- Thiết bị thật: ít nhất 1 Android tầm trung + 1 iPhone, chạy 20 phút để kiểm tra nhiệt.

---

## E. Hướng lên AAA — chừa chỗ trong kiến trúc (theo ưu tiên)

| Ưu tiên | Hạng mục | Kiến trúc phải chừa sẵn từ M1 |
|---|---|---|
| P1 | PBR toàn bộ + IBL (`.env` prefiltered theo giờ) | `@vn/render` MaterialLibrary chỉ dùng PBR. Procedural `StandardMaterial` cũ chỉ ở LOD xa |
| P1 | Ánh sáng ngày/đêm + exposure + tone-map ACES/Khronos Neutral | Đã có trong `[S] sky.ts` và `view.ts:121-125`. Đưa vào `TimeOfDay` service |
| P1 | Shadow cascades (CSM 3–4 tầng) + contact shadow | `ShadowService` quản lý danh sách caster theo cell, không sửa mỗi frame |
| P1 | Đèn đường/biển hiệu đêm (clustered lights) | Babylon `ClusteredLightContainer` (WebGPU, CHƯA XÁC MINH có ở version sẽ chọn). Giới hạn đèn động theo tier |
| P2 | SSAO2 / SSR | Hậu kỳ cắm theo tier. Atlas đã nướng AO (SVF) vào màu đỉnh |
| P2 | Mưa / ướt mặt đường / thời tiết | Shipper đã có mưa + fresnel đường ướt (`view.ts:203-213`). Đưa vào `WeatherService` |
| P2 | Mật độ giao thông thật trên HCM | Lane graph từ roads pack, sim xa trong worker |
| P2 | Crowd lớn (VAT + thin instance) | `CrowdRenderer` tách khỏi logic NPC |
| P3 | Volumetric fog / god rays, sương sông Sài Gòn | Hậu kỳ dựa trên depth |
| P3 | DEM địa hình, cầu nhiều tầng, nội thất có thể vào | XCOL đa tầng (cần sửa mapgen) |
| P3 | GPU-driven culling bằng compute, mesh shader | Chỉ có trên WebGPU |
| P4 | GI (DDGI/probe), ray tracing | Ngoài baseline web |

---

## F. Milestone 1 (MVP) chi tiết

**Mục tiêu**: Home hoàn chỉnh → chọn chapter (chỉ "Thế giới mở / Sandbox" chơi được, 5 thẻ chapter còn lại ở trạng thái "sắp ra mắt") → loading thật → nhân vật Nam #80 đi bộ/chạy được **trên toàn bộ map TP.HCM** với camera góc thứ ba, collision nhà/nước, map stream liên tục.

**Ngoài phạm vi M1**: xe, NPC, traffic, mission, online, save cloud.

Thang độ khó: S ≤ 1 ngày · M 2–3 ngày · L 4–7 ngày · XL > 1 tuần (một người).

| # | Task | Độ khó | Acceptance criteria | Kiểm thử |
|---|---|---|---|---|
| 0 | `git init` `[G]`, `.gitignore` asset lớn (Git LFS hoặc lưu ngoài repo + manifest hash), **sao lưu 1,1 GB models** | S | Repo sạch, `models/` có checksum manifest | Script verify hash |
| 1 | Khung monorepo: workspaces, TS strict, ESLint boundary, Vitest, Vite `apps/web`, CI local | M | `npm run build/test/lint` xanh. Chapter import chéo bị lint chặn | CI |
| 2 | `@vn/engine`: `createEngine` WebGPU→WebGL2, render loop, resize, context lost, `?backend=webgl2` | M | Chrome WebGPU chạy WebGPU. Firefox/Safari cũ fallback WebGL2. Overlay hiện backend | Playwright 2 profile (có/không WebGPU) |
| 3 | `QualityManager` port từ shipper (tier, dynamic res, GPU timer, `gpuTier`) | M | Tự hạ scale khi GPU quá tải, không dao động. Test thuần cho `classifyGpu` | Unit + đo tuyến |
| 4 | Asset manifest + loader GLB (Draco, KTX2 decoder **tự host**, không CDN) + cache refcount | M | Nạp/nhả #80 100 lần, số mesh/texture về baseline | Unit + test leak |
| 5 | Xác minh nguồn/license #80 và bộ animation; chuẩn hóa #80 (scale 1, +Z tiến, gốc ở chân) | M | File `male-adult-10.player.glb` + `LICENSES.md` | Asset viewer |
| 6 | Animation: idle, walk, run, sprint, turn-in-place, start/stop, jump/fall (tối thiểu idle/walk/run) retarget lên rig `Bip01` | L | 3 clip chạy đúng trên #80, không gãy xương. Blend theo tốc độ | Viewer + snapshot ảnh |
| 7 | `@vn/world` port streamer + decode worker + material atlas (WebGL2 trước) | L | Tile giống shipper tại 5 điểm (Bến Thành, Thủ Đức, Củ Chi, Vũng Tàu, Cần Giờ). Không lỗi 404/JS | Parity test với ảnh chụp shipper |
| 8 | Bản WGSL cho `GroundPaving/BuildingMask/GroundReplacement` plugin | L | Ảnh WebGPU so với WebGL2 khác < ngưỡng (SSIM ≥ 0,98) | So sánh ảnh |
| 9 | Dịch vụ atlas: middleware dev theo `ATLAS_DIR`, production dùng `/api/drone-map/` | S | Không có đường dẫn ổ đĩa trong code. Thiếu biến môi trường thì báo lỗi rõ | Test cấu hình |
| 10 | Collision đi bộ: port XCOL grid + roads + water (chỉ phần đi bộ của `AtlasDrivingWorld`). Capsule r = 0,3 m, bậc ≤ 0,35 m | L | Không đi xuyên nhà, không xuống nước, lên/xuống vỉa hè. Ô chưa tải coi như rắn và player chờ, không rơi | Unit trên XCOL fixture + N2N "đi thẳng vào tường 50 lần" |
| 11 | Spawn an toàn + teleport (bản đồ/tọa độ) + "collision-ready barrier" | M | Spawn ở Bến Thành. Teleport tới 10 điểm, luôn đứng trên mặt đất, không kẹt | N2N |
| 12 | Player controller: tăng tốc theo hướng camera, xoay mượt, chạy (Shift/đẩy joystick hết), dừng | M | Walk 1,4 m/s, run 3,5, sprint 6 (tham số hóa) | Unit + trace input |
| 13 | `@vn/input` port: bàn phím/chuột (pointer lock), gamepad, joystick ảo + vuốt camera | M | Cả 3 thiết bị điều khiển được. Mở UI thì khóa input gameplay | Playwright mobile emulation + gamepad mock |
| 14 | Camera third-person: boom 2,5–5 m, đổi vai, lerp, **collision camera với XCOL**, không xuyên tường | M | Áp sát tường không thấy bên trong nhà. Không giật khi vòng góc | N2N tuyến đi sát nhà |
| 15 | Floating origin: rebase khi cách gốc > 2 km | M | Đi Q1 → Vũng Tàu (~80 km) không rung đỉnh, không z-fight mặt đường | N2N teleport xa + ảnh |
| 16 | Ánh sáng PBR + sky + IBL + shadow CSM theo tier | M | Có bóng nhân vật/nhà ở high. Low tắt shadow, dùng contact shadow | Ảnh mẫu 4 tier |
| 17 | Home page (React): nav, hero, nút "Chơi ngay", chọn ngôn ngữ, đăng nhập (giữ chỗ), mobile responsive, theo concept ảnh | M | Lighthouse Performance ≥ 90 trên Home. Home **không tải Babylon** (lazy) | Lighthouse + Playwright |
| 18 | Màn chọn chapter: 5 thẻ, khóa/mở theo trạng thái | S | Chỉ Sandbox chơi được. Thẻ khác "Sắp ra mắt" | Playwright |
| 19 | Loading thật: các bước (engine → shader → atlas gốc → collision quanh spawn → player) theo byte/bước thật, retry, hủy | M | Không có tiến độ giả. Lỗi mạng thì retry 3 lần rồi hiện màn lỗi | Throttle mạng trong Playwright |
| 20 | HUD tối giản: tọa độ, tên đường (từ roads pack), FPS/backend (dev), minimap tĩnh (overview.json) | M | Tên đường đúng tại 5 điểm kiểm | N2N |
| 21 | Benchmark tự động + báo cáo ngân sách (mục D.3) | M | Báo cáo JSON. Fail khi vượt ngân sách high/mobile medium | CI local |
| 22 | Soak: đi 20 phút liên tục, 20 lần vào/ra game | S | Heap sau GC không tăng > 10%, không còn lease | Script soak |

**Thứ tự / đường găng**: 0 → 1 → 2 → (4, 5 song song 7) → 6 → 9 → 10 → 11 → 12/13/14 → 15 → 16 → 19 → 17/18 (UI làm song song từ sau task 1) → 20 → 21 → 22. Task 8 (WGSL) có thể làm sau 7. Trong lúc chờ, WebGPU chỉ bật bằng cờ.

**Tiêu chí hoàn thành M1**:
- Đi bộ/chạy liên tục 10 phút từ Bến Thành tới Thảo Cầm Viên và quay lại: không xuyên nhà, không rơi, không lỗi;
- teleport 10 điểm toàn TP.HCM đều chơi được;
- desktop high đạt p95 ≤ 16,7 ms;
- mobile emulation đạt 30 FPS;
- WebGPU và WebGL2 cho cùng kết quả hiển thị.

---

## G. Rủi ro, giả định, phương án thay thế, câu hỏi

### G.1 Rủi ro lớn (theo mức ảnh hưởng)

| # | Rủi ro | Ảnh hưởng | Giảm thiểu / phương án thay thế |
|---|---|---|---|
| R1 | **License/IP**: 1,1 GB model không có nguồn/license. Xe mang thương hiệu thật. Concept Home có logo Windows/Steam/PS/Xbox dù game chạy web | Không phát hành thương mại được, có thể bị gỡ | Kiểm kê license trước M1 task 5. Đổi tên/logo xe. Bỏ logo nền tảng chưa phát hành |
| R2 | **Không có animation** cho 200 model người | Chặn M1 | Rocketbox anim (nếu đúng nguồn) → Mixamo retarget → gait procedural |
| R3 | **Atlas thô ở cận cảnh** (nhà khối, địa hình phẳng, 99,8% chiều cao ước lượng) so với mục tiêu "chân thực nhất" | Kỳ vọng hình ảnh | M1 chấp nhận. M3: landmark thủ công + mặt tiền chi tiết vùng chơi chính (Q1/Q3/Q5) + DEM |
| R4 | Material plugin GLSL tự viết chưa có WGSL → WebGPU sai hình hoặc chậm | Trễ WebGPU | WebGL2 làm mặc định cho đến khi task 8 đạt |
| R5 | Hitch khi stream (parse tới 59 ms) khi chạy xe nhanh (M2) | Trải nghiệm | Chia commit qua nhiều frame, meshopt, prefetch theo quỹ đạo |
| R6 | Shipper đang production. Port song song tạo hai bản code | Bảo trì | Parity test + lịch hợp nhất rõ ràng (M3) |
| R7 | Bộ nhớ mobile (heap ~360–430 MB chỉ với atlas, đo trên emulation) | Crash iOS | Tier mobile giảm cache tile, SSE cao hơn, đo máy thật sớm |
| R8 | 7,18 GB atlas trên self-host + Cloudflare: chi phí băng thông, cache 300 s | Chi phí/độ trễ | Tăng cache immutable theo build ID, có thể đưa lên R2/CDN |
| R9 | Model người đa skin (7–9 lần vẽ/người) | Draw call crowd | Gộp mesh trong pipeline, VAT cho crowd |

### G.2 Giả định

- Game chạy trên trình duyệt (desktop ưu tiên, mobile hỗ trợ). Không có bản native.
- Dùng chung một map TP.HCM cho cả 5 chapter. Chapter khác thành phố (Hạ Long, Huế, Đà Nẵng như trong ảnh concept) **không** thuộc M1 và cần chạy lại `mapgen` theo preset mới.
- Shipper tiếp tục chạy độc lập trong khi lõi mới được phát triển.
- Không deploy gì trong M1 khi chưa có yêu cầu rõ (theo AGENTS.md của shipper).

### G.3 Câu hỏi cần anh/chị quyết định trước khi code (xếp theo mức ảnh hưởng)

1. **Nguồn và license** của `models/humans-100`, `vehicles-200`, `buildings-furniture`: anh/chị có file nguồn/giấy phép không? Game có thương mại không?
2. **Animation cho #80**: chấp nhận dùng bộ Rocketbox (nếu xác minh đúng nguồn), Mixamo, hay muốn tự quay/mua bộ mocap? Nhân vật #80 hiện chỉ 3.404 tam giác và ở nhóm "Trung niên/Lớn tuổi" — có đúng ý anh/chị cho nhân vật chính không?
3. **Monorepo đặt tại `E:\game-gta-online`** (git init, asset lớn qua Git LFS hay lưu ngoài repo)? Có đồng ý mô hình strangler (shipper giữ nguyên production đến M3)?
4. **Ưu tiên thiết bị**: desktop trước, mobile sau, hay bắt buộc mobile ngay M1? (Ảnh hưởng ngân sách và tier mặc định.)
5. **Mức độ "chân thực" ở M1**: chấp nhận atlas hiện tại (nhà khối) hay cần ngay landmark thủ công cho Q1?
6. **Phiên bản Babylon**: cho phép spike Babylon 8.x hay bắt buộc giữ 7.54.3 như hai project hiện tại?
7. **Phạm vi map đi được ở M1**: toàn bộ TP.HCM mới (gồm BR-VT, Côn Đảo) hay giới hạn nội thành cũ?
8. **Online**: 5 chapter có multiplayer không? (Quyết định giữ sim tất định kinematic hay chuyển hẳn sang Havok.)
9. **Thứ tự 5 chapter** và 3 chapter còn lại là gì (để thiết kế `RegionSet`/mission API đủ rộng)?
10. **Hạ tầng**: atlas production phục vụ từ máy self-host hiện tại hay chuyển lên CDN/object storage riêng?

---

## H. Phụ lục

### H.1 Cây thư mục đề xuất

```
E:\game-gta-online\
├─ package.json                 # workspaces
├─ tsconfig.base.json
├─ eslint.config.js             # import boundaries
├─ docs/
│  ├─ ARCHITECTURE_PLAN.md      # (file này)
│  ├─ adr/                      # quyết định kiến trúc
│  └─ perf/                     # báo cáo benchmark
├─ apps/
│  ├─ web/                      # Home, chọn chapter, loading, host runtime
│  │  ├─ src/home/  src/chapter-select/  src/loading/  src/runtime/
│  │  └─ vite.config.ts         # ATLAS_DIR env, proxy /api/drone-map
│  └─ asset-viewer/             # thay 3 mock HTML, pin Babylon
├─ packages/
│  ├─ shared/      engine/      render/     assets/
│  ├─ world/       world-nav/   physics/    entities/
│  ├─ input/       camera/      ui/         audio/
│  ├─ persistence/ net/         chapter-sdk/
├─ chapters/
│  ├─ sandbox/                  # M1: đi tự do
│  ├─ shipper/                  # M3: port từ C:\game-shiper-online
│  ├─ prison/                   # M4: port từ E:\game-prison-online
│  └─ c3/ c4/ c5/
├─ tools/
│  ├─ mapgen/                   # Go (chuyển từ shipper khi hợp nhất)
│  ├─ asset-pipeline/           # glTF-Transform: meshopt, KTX2, LOD, retarget
│  └─ bench/                    # Playwright benchmark, CHROME_PATH env
├─ assets/                      # nguồn (LFS) + LICENSES.md
│  ├─ characters/ vehicles/ props/ animations/
└─ models/                      # thư viện hiện có (giữ nguyên, chỉ đọc)
```

### H.2 Sơ đồ phụ thuộc

```mermaid
flowchart BT
  shared[@vn/shared]
  engine[@vn/engine] --> shared
  render[@vn/render] --> engine
  assets[@vn/assets] --> engine
  world[@vn/world] --> render
  world --> assets
  nav[@vn/world-nav] --> shared
  physics[@vn/physics] --> world
  input[@vn/input] --> shared
  camera[@vn/camera] --> physics
  camera --> engine
  entities[@vn/entities] --> physics
  entities --> assets
  entities --> nav
  ui[@vn/ui] --> shared
  persistence[@vn/persistence] --> shared
  net[@vn/net] --> shared
  sdk[@vn/chapter-sdk] --> world
  sdk --> entities
  sdk --> camera
  sdk --> input
  sdk --> ui
  sdk --> persistence
  sdk --> net
  sandbox[chapters/sandbox] --> sdk
  shipper[chapters/shipper] --> sdk
  prison[chapters/prison] --> sdk
  web[apps/web] --> sdk
  web -. lazy import .-> sandbox
  web -. lazy import .-> shipper
  web -. lazy import .-> prison
```

Quy tắc:
- Mũi tên = "phụ thuộc vào".
- `apps/web` chỉ nạp chapter bằng `import()` động, nên Home không kéo engine.
- Chapter không phụ thuộc lẫn nhau.
- `shared` không phụ thuộc gì.
