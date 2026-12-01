# Kế hoạch tách nền tảng bản đồ TP.HCM dùng chung (`@vnhcm/*`)

Ngày lập: 2026-11-30 · Trạng thái: **KẾ HOẠCH — chưa triển khai** · Phạm vi: shipper (`C:\game-shiper-online`) và
GTA (`E:\game-gta-online`); prison (`E:\game-prison-online`) hiện không dùng bản đồ TP.HCM (đã kiểm: 0 import).

Tài liệu này là nguồn duy nhất cho việc hợp nhất bản đồ, tìm đường, địa điểm và chi nhánh dịch vụ của TP.HCM giữa các
game. Ai tiếp tục công việc: đọc §1–§3 để hiểu vì sao, §4–§7 để biết làm gì, §9 để biết đang ở bước nào.

---

## 1. Tóm tắt

- Hiện có **hai bản** của cùng một hệ thống: bản gốc trong shipper (đang chạy production) và bản **chép tay** trong
  GTA (`tools/navigation/port-source.mjs` sao chép + thay chuỗi import bằng regex, cộng một worker **viết lại** logic
  danh mục địa điểm). Hai bản đã lệch nhau và sẽ còn lệch thêm.
- Không thể "import thẳng" mã shipper vì mã bản đồ của shipper **dính chặt vào app**: riêng `HcmCityMap.tsx` kéo theo
  **299 tệp / 32 177 dòng** (store, session, giao diện điện thoại, bản đồ nhỏ…). Ngay cả nhóm "thuần" như tìm đường
  cũng kéo theo 40 tệp / 4 176 dòng chỉ vì **một import kiểu** (`plan.ts` → `world/routing`).
- Giải pháp: một repo nền tảng riêng **`vn-hcm-platform`** chứa các package nhỏ, phân tầng một chiều, không phụ thuộc
  engine 3D, giao tiếp với từng game qua **cổng (port) và bộ chuyển (adapter)**. Mỗi game chỉ giữ adapter và phần
  riêng của mình (mô hình 3D, gameplay).
- Hiệu năng: giữ nguyên các cấu trúc zero-copy và thuật toán đã đo (CH routing, PointGrid, Path2D LRU), dữ liệu nặng
  (99 MB đồ thị, 27 MB địa điểm) **không bao giờ** vào luồng chính của trình duyệt; minimap chuyển sang
  `OffscreenCanvas` trong worker ⇒ **0 ms** vẽ bản đồ trên luồng chính của game.
- Triển khai theo kiểu "strangler fig": từng tầng một, có **bộ đối chiếu vàng (golden)** chứng minh kết quả giống hệt
  trước/sau ở cả hai game; shipper chỉ deploy khi người dùng yêu cầu rõ (đúng quy tắc `AGENTS.md`).

---

## 2. Hiện trạng (đã đọc mã — có bằng chứng)

### 2.1 Shipper: các nhóm mô-đun và độ "dính"

Đo bằng đồ thị import tĩnh (bao đóng bắc cầu) từ các tệp gốc:

| Nhóm (tệp gốc) | Dòng tự thân | Bao đóng bắc cầu | Cạnh gây dính (import thật) |
|---|---|---|---|
| Tìm đường `src/hcm/routing/{graphFile,router,snap,regions,plan}.ts` | 539 | 40 tệp / 4 176 dòng | `plan.ts:1` `import type { Instruction, Route } from '../../world/routing'` (chỉ là **kiểu**, nhưng `world/routing.ts` kéo `world/city.ts` 930 dòng của bản đồ nhỏ) |
| Địa điểm `src/hcm/world/{placeCatalog,placeFile,pointGrid,merchantProfile,sites}.ts` | 551 | 120 tệp / 11 536 dòng | `placeCatalog.ts` cần `HcmWorld` (307 dòng, kéo An Sương, năng lượng, nền tảng giao hàng), `domain/clock.isOpenAt`; `merchantProfile.ts` cần `content/world` + `content/policy`; `sites.ts` cần `content/platforms` |
| Chi nhánh `src/hcm/venues/*` | 751 | 111 tệp / 10 247 dòng | `placement/kinds/names/pack` **thuần**; `transform/lot/collision/anchors` gắn bản đồ nhỏ (`world/city`, `bank/layout`, `workshop/layout`, `content/drivingCenter`) |
| Điều hướng `src/navigation/*` | 260 | 108 tệp / 9 779 dòng | `readout.ts` → `world/routing.progressOnRoute`; `planner/search` → bản đồ nhỏ |
| Bản đồ 2D `src/ui/map/hcm/{mapData,renderHcmMap,gameServices,savedPlaces}.ts` | 687 | 126 tệp / 12 369 dòng | `mapData.ts` → `hcm/world/sites` (HCM_FRAME) + `atlas/waterMask` (mặt nước cho **va chạm**, không phải cho bản đồ) |
| UI bản đồ `src/ui/map/hcm/HcmCityMap.tsx` | 358 | **299 tệp / 32 177 dòng** | `import { api, useUi } from '../../store'`, `../../phone/MapCanvas`, `../../components/*`, `domain/clock` |

Kết luận: phần **thuật toán** (đồ thị, CH, snap, PointGrid, xếp hạng, đặt chi nhánh, vẽ Canvas2D) là thuần; cái dính
là **kiểu dữ liệu đặt sai chỗ** và **phụ thuộc ngược** từ lõi lên app (store, HcmWorld, bản đồ nhỏ).

Máy chủ: `server/ground-authority/runner.ts:1,187–196` gọi `parsePlacesQuery` → `answerPlaces(placeCatalog(world), …)`.
Trình duyệt không bao giờ giữ danh mục 300 000 địa điểm (chú thích đầu `placeCatalog.ts`).

Dữ liệu (do mapgen Go sinh, `C:\game-shiper-online\mapgen\internal\{routegraph,placepack,mapvector,roadmap,…}`):
`route-20261119/graph.bin` **99 MB**, `places-20261118/places.bin` **27 MB** (magic `HCMPL001`), `map-20261121/overview.json`
+ `cells/`, `roads-20261120/`, `src/hcm/venues/data/branches.json` (534 chi nhánh / 19 loại, seed 20261122).

Kiểm thử liên quan đã có trong shipper (`tests/`): `hcmRouting` (3), `hcmPlaceCatalog` (6), `hcmVenues` (11),
`hcmVenueCollision` (7), `hcmMapTiles` (3), `hcmWaterShore` (4), `hcmServiceNavigation` (2), `groundMapPlaces` (3),
`hcmWorld` (7), `hcmTestPacks` (gói dữ liệu nhỏ cho test).

### 2.2 GTA: bản sao và các chỗ lệch

| Thành phần | Tình trạng |
|---|---|
| `tools/navigation/port-source.mjs` | Chép 8 tệp shipper sang `apps/web/build/navigation/*.mjs` (bỏ kiểu bằng `stripTypeScriptTypes`) + chép/sửa 5 tệp UI bằng `String.replace` |
| `apps/web/build/navigation/worker.mjs` (88 dòng) | **Viết lại** logic `PlaceCatalog` (công thức xếp hạng, pins, isOpen, tuyến) — không phải port ⇒ đã có 2 bản logic khác nhau |
| `apps/web/src/ui/navigation/` (18 tệp, 1 376 dòng) | 1 tệp giống hệt (`hcm-map.css`), 6 tệp đã sửa (`HcmCityMap` 37 dòng, `renderHcmMap` 23, `mapData` 20, `gameServices` 8, `GameServicesPanel` 4, `savedPlaces` 4), 11 tệp riêng GTA. `mapSession.ts` **giả lập** `api`/`useUi` của shipper (zustand) để `HcmCityMap` gần nguyên văn |
| Máy chủ | `apps/web/build/navigationServer.mjs` là **plugin Vite** (`configureServer`/`configurePreviewServer`) ⇒ chỉ chạy ở dev/preview; bản build tĩnh **không có** API bản đồ |
| Trùng lặp khác | `packages/world/src/water/waterMask.ts` (121 dòng, "port nguyên trạng"), `packages/shared/src/geo.ts` (41), `packages/world/src/atlas/streamer.ts` (216) — bản sao của shipper `atlas/waterMask.ts` (120), `hcm/world/sites.ts` (53), `drone/map/streamer.ts` (228) |
| Chi nhánh/dịch vụ trong thế giới 3D | **Chưa có** (không có `hcm/venues/{placement,transform,collision,anchors}`) ⇒ không vào được dịch vụ nào |

### 2.3 Ràng buộc kỹ thuật

| | Shipper | GTA |
|---|---|---|
| Babylon | 7.54.3 | 9.38.0 |
| TypeScript | 5.9.3 | 7.0.2 |
| React | 19.3.1 | 19.3.1 |
| Vite | 6.4.5 | 8 |
| Build/deploy | Docker (`deploy/docker/{web,api}.Dockerfile`: `COPY package*.json` → `npm ci` → `COPY . .`), self-host | chưa có production |
| Git | `github.com:uongngocson/the-shipper` | chưa có remote; `git` báo *dubious ownership* (cần `safe.directory`) |

---

## 3. Vấn đề cần giải quyết triệt để

1. **Hai nguồn sự thật**: sửa lỗi xếp hạng/tìm đường ở shipper không tới GTA và ngược lại; worker GTA đã khác logic.
2. **Phụ thuộc ngược**: lõi (routing, places) phụ thuộc app (store, `HcmWorld`, bản đồ nhỏ) ⇒ không tái sử dụng được,
   test chậm, dễ lỗi dây chuyền.
3. **Kiểu đặt sai chỗ**: `Route`/`Instruction` sống trong bản đồ nhỏ (`world/routing.ts`) nhưng được 19 tệp dùng, kể cả
   TP.HCM.
4. **Hợp đồng dữ liệu Go ↔ TS không có kiểm tra chung**: đầu đọc TS nằm rải trong app, không có fixture vàng dùng chung.
5. **Chép bằng regex** (`port-source.mjs`): vỡ âm thầm khi shipper đổi đường dẫn import; không có test tương đương.
6. **GTA không có máy chủ bản đồ khi build tĩnh**.
7. **Hiệu năng minimap**: vẽ Canvas2D trên luồng chính của game (≤ 10 lần/s), chưa đo chi phí trong N2N.

---

## 4. Mục tiêu, ngoài phạm vi, ngân sách hiệu năng

**Mục tiêu**
- Một mã nguồn duy nhất cho: hệ toạ độ, đầu đọc gói dữ liệu mapgen, tìm đường, danh mục địa điểm + giao thức truy vấn,
  thuật toán đặt chi nhánh + gói chi nhánh, dữ liệu và vẽ bản đồ 2D, UI bản đồ/minimap (React, có theme).
- Phụ thuộc **một chiều**, kiểm bằng công cụ; mỗi package có test riêng; API công khai có báo cáo thay đổi.
- Kết quả **giống hệt bit** trước/sau (golden), ở cả hai game.
- Không làm giảm FPS game; giảm tải luồng chính nếu có thể.

**Ngoài phạm vi (giữ ở từng game — có lý do)**
- Mô hình 3D chi nhánh, va chạm lô, phép biến đổi "lô bản đồ nhỏ → lô chi nhánh" (`hcm/venues/{transform,lot,collision,anchors}`,
  `presentation/hcm/branchModels.ts`): gắn bản đồ nhỏ và Babylon 7 của shipper.
- Gameplay (đơn hàng, dispatch, An Sương, năng lượng, nền tảng giao hàng) và `HcmWorld`.
- Atlas streamer 3D, XCOL, mặt nước cho va chạm: phụ thuộc Babylon (7 vs 9) ⇒ **giai đoạn sau** khi shipper lên Babylon 9
  (§9 — G7). Riêng phần thuần của `WaterMask` có thể vào `@vnhcm/geo` sớm hơn.

**Ngân sách hiệu năng (cổng chặn — đo trước và sau mỗi giai đoạn)**

| Chỉ số | Ngân sách | Cách đo |
|---|---|---|
| FPS game khi bật minimap | chênh ≤ 1 % so với tắt minimap (cùng phiên, xen kẽ) | `tools/qa/perf.mjs` + bật/tắt minimap |
| Thời gian vẽ minimap trên luồng chính | 0 ms (worker) · ≤ 1,5 ms p95 (dự phòng luồng chính) | `canvas.dataset.paintMs`, CPU profile |
| Mở bản đồ lớn → khung đầu | ≤ 120 ms (đã có overview trong bộ nhớ) | Playwright |
| Truy vấn pins / search / route p95 (máy chủ) | ≤ 15 / 25 / 60 ms | bench trong `@vnhcm/authority` |
| Bộ nhớ máy chủ cho gói | ≈ kích thước tệp (zero-copy), không đối tượng theo bản ghi | heap snapshot |
| Gói JS phía client (UI bản đồ) | tải lười khi mở bản đồ; minimap ≤ 40 KB gzip | rollup-plugin-visualizer |

---

## 5. Kiến trúc đích

### 5.1 Repo và phân phối

- Repo mới **`vn-hcm-platform`** (monorepo npm workspaces, TypeScript, ESM thuần, `sideEffects: false`, subpath exports).
- Biên dịch bằng **TypeScript 5.9** ra `dist/*.js` + `*.d.ts` (khai báo tương thích cả TS 5.9 của shipper và TS 7 của
  GTA). Không bundle; game tự tree-shake.
- **Phân phối (khuyến nghị): tarball có phiên bản, "vendored"** — `npm pack` → `vendor/vnhcm/*.tgz` trong mỗi game,
  `package.json` trỏ `file:vendor/vnhcm/<pkg>-<ver>.tgz`. Lý do: Docker của shipper chạy `npm ci` **không cần mạng/token**
  tới registry riêng, lockfile có `integrity`, bất biến, dễ rollback. Phương án thay thế: GitHub Packages (cần
  `NODE_AUTH_TOKEN` làm build secret). Phát triển cục bộ: `npm link`/`overrides` trỏ thẳng vào thư mục package.
- Phiên bản: SemVer + Changesets; mỗi lần đổi API công khai phải có changeset; CHANGELOG sinh tự động.
- **Tuỳ chọn khuyến nghị (G6)**: chuyển `mapgen` (Go) sang cùng repo ⇒ nơi GHI và nơi ĐỌC định dạng nằm chung, một PR sửa
  cả hai.

### 5.2 Các package và tầng (đồ thị phụ thuộc một chiều)

```
L0  @vnhcm/core        hệ toạ độ HCM_FRAME, geoProject/Unproject, hash/rng (mulberry32, fnv1a), StringTable,
                       BinaryReader, minuteOfDay/isOpenAt, foldText (bỏ dấu)            — không phụ thuộc gì
L1  @vnhcm/formats     đầu đọc zero-copy các gói mapgen: graph.bin, places.bin, overview/cells, roads cells,
                       branches pack (encode/decode); hằng magic + phiên bản; lỗi có mã   → core
L2  @vnhcm/routing     ChRouter, SegmentIndex (snap), regions, planRoute, Route/Instruction (KIỂU CHUẨN),
                       progressOnRoute, routeReadout, định dạng khoảng cách/thời gian, điểm dừng → core, formats
L2  @vnhcm/venues      BRANCH_DEFS (dữ liệu loại, không có mã bản đồ nhỏ), placement (thuần, môi trường
                       tiêm vào), names, BranchIndex (lưới không gian), gameServices (dịch vụ gần) → core, formats
L3  @vnhcm/places      CityPlaces (lõi thành phố tách từ HcmWorld, CityHooks), PointGrid, danh mục Overture,
                       xếp hạng, PlaceCatalog (pins/search/detail/at), giao thức truy vấn   → core, formats, routing, venues
    (đã điều chỉnh 2026-11-30 sau khi đọc sâu: thẻ địa điểm cần điểm dừng trên đường ⇒ places nằm trên routing + venues;
     authority/map2d thành L4, map-react thành L5)
L3  @vnhcm/authority   dịch vụ Node: nạp gói (mmap/zero-copy), chạy routing/places/venues trong worker_threads,
                       hàng đợi có giới hạn, timeout, cache; cùng mã cho máy chủ shipper và GTA → L0–L2
L3  @vnhcm/map2d       dữ liệu bản đồ 2D (cắt ô 2 km, Path2D, LRU), renderHcmMap (Canvas2D), viewport,
                       describePoint, theme (bảng màu ngày/đêm/game), chạy được trong Worker   → core, formats, places(kiểu), routing(kiểu)
L4  @vnhcm/map-react   HcmCityMap, PlaceCard, GameServicesPanel, Minimap (OffscreenCanvas), hook bàn phím,
                       focus trap; CSS dùng biến CSS (theme)                               → map2d, các kiểu L2
```

Quy tắc (kiểm bằng `dependency-cruiser` trong CI, lỗi là chặn merge):
- Chỉ phụ thuộc xuống tầng thấp hơn; không vòng; không import đường dẫn sâu của package khác (chỉ qua `exports`).
- L0–L2 **không** import DOM, React, Babylon, Node API (chạy được ở trình duyệt, worker, Node).
- `@vnhcm/authority` là package duy nhất được dùng `node:*`.
- `@vnhcm/map-react` không biết store/zustand của game: mọi thứ đi qua **MapHost** (§5.3).

### 5.3 Cổng (ports) — chỗ duy nhất game cắm vào

```ts
// @vnhcm/map-react — UI không biết game nào đang chạy
export interface MapHost {
  pose(): MapPose | null;                          // vị trí, hướng, giờ trong game (đọc theo nhịp, không React state)
  places(query: PlacesQuery): Promise<PlacesAnswer>;   // vận chuyển: HTTP (GTA) / WS-RPC (shipper)
  route(toId: string): Promise<RouteResult | null>;
  waypoint: Observable<Waypoint | null>;           // nguồn sự thật của điểm đến thuộc về game
  setWaypoint(id: string | null): Promise<boolean>;
  notify(kind: 'info' | 'error', text: string): void;
  capabilities: { services: boolean; saving: boolean; blockedReason?(): string | null };
}

// @vnhcm/places — danh mục không biết HcmWorld
export interface BranchSource { sites(): readonly BranchSite[]; near(x: number, z: number, r: number): Iterable<BranchSite>; get(id: string): BranchSite | undefined }
export interface MerchantSource { opening(id: string, x: number, z: number): Opening | null }   // giờ mở cửa (shipper có hồ sơ riêng)
export interface AnchorSource { anchor(id: string): { curb: XZ; door: XZ; curbYaw: number } | null }

// @vnhcm/venues — thuật toán đặt không biết đường/nước/nhà của ai
export interface PlacementEnv { /* giữ nguyên interface hiện có ở shipper placement.ts */ }
```

Adapter mỗi game (mỏng, có test):
- **Shipper**: `MapHost` ← `store` + phiên online; `BranchSource/MerchantSource/AnchorSource` ← `HcmWorld`;
  `world/routing.ts` **re-export** `Route/Instruction` từ `@vnhcm/routing` (19 tệp đang import không phải sửa ngay).
- **GTA**: `MapHost` ← `GameRuntime` (`getNavigationPose`) + HTTP `/navigation-api`; bỏ hẳn shim zustand giả lập.

### 5.4 Luồng dữ liệu và chỗ chạy (vì hiệu năng)

```
mapgen (Go) ──► gói nhị phân bất biến (graph.bin 99 MB, places.bin 27 MB, overview, cells, branches)
                        │
                        ▼
      @vnhcm/authority (Node, worker_threads, zero-copy)  ◄── shipper: ground-authority
                        │                                  ◄── GTA: plugin Vite (dev) + máy chủ tĩnh nhỏ (prod)
            JSON nhỏ (≤ 180 ghim, tuyến đã nén polyline)
                        ▼
   trình duyệt: @vnhcm/map-react ──► @vnhcm/map2d trong Worker (OffscreenCanvas) ──► canvas trên HUD
```

- Gói nặng chỉ nằm ở máy chủ/worker; client chỉ nhận câu trả lời (giữ đúng nguyên tắc hiện có của shipper).
- **Minimap**: `canvas.transferControlToOffscreen()` → worker vẽ bằng `renderHcmMap` (Path2D có trong worker); luồng
  chính chỉ gửi `pose` 10 lần/giây qua `postMessage` (vài chục byte). Không hỗ trợ OffscreenCanvas ⇒ dự phòng luồng chính
  với giới hạn hiện tại (≤ 10 lần/s, bỏ qua khi khung không đổi).
- Overview/cells: tải và cắt ô trong worker (Sutherland–Hodgman đã có), chuyển `Path2D` không được qua postMessage ⇒ worker
  vẽ luôn, không chuyển hình học.
- Bản đồ lớn: `import()` lười khi bấm M; dùng chung worker với minimap.

### 5.5 Thuật toán (giữ cái đã đo, sửa chỗ yếu)

| Bài toán | Thuật toán | Ghi chú |
|---|---|---|
| Tìm đường | Contraction Hierarchies (đã có, theo hồ sơ xe máy/ô tô) | Giữ nguyên; thêm bench p95 trong CI |
| Bám đường | Lưới đoạn (`SegmentIndex`) | Giữ nguyên |
| Ghim theo khung nhìn | PointGrid 400 m + chọn đại diện theo ô màn hình (giống ứng dụng bản đồ) | Hợp nhất **một** công thức xếp hạng (hiện worker GTA tự viết lại) |
| Tìm theo tên | so khớp không dấu (`foldText`) | Cân nhắc chỉ mục tiền tố (trie nén) ở máy chủ nếu p95 > ngân sách |
| Đặt chi nhánh | Ném phi tiêu có seed (Poisson-disk trên ứng viên thật), bám đường, SAT, trượt lô, loang voxel | Giữ nguyên; tài liệu 98 mô tả "kernel density" nhưng mã **không** có — sửa tài liệu cho đúng mã |
| Dịch vụ gần | Lưới không gian `BranchIndex` | Giữ nguyên |
| Vẽ 2D | Ô 2 km, Path2D, LRU, đặt nhãn | Chạy trong worker |

---

## 6. Hợp đồng dữ liệu Go ↔ TypeScript

- Mỗi định dạng có **magic + số phiên bản** trong đầu tệp (graph đã có cấu trúc section; places `HCMPL001`). Đầu đọc từ
  chối phiên bản lạ bằng lỗi có mã (`PACK_VERSION:<name>:<got>`), không đọc sai âm thầm.
- **Gói thử nhỏ** (đã có `hcmTestPacks` ở shipper) được mapgen sinh lại trong CI; test TS đọc chúng; test Go kiểm checksum.
- Tài liệu định dạng: `vn-hcm-platform/docs/formats/*.md` (byte layout từng section), sinh cùng bản phát hành.
- Đổi định dạng = tăng phiên bản + giữ đầu đọc cũ một chu kỳ (để hai game nâng cấp lệch nhau vẫn chạy).

---

## 7. Chất lượng và kiểm soát

- **Golden (đối chiếu vàng)** — chụp TRƯỚC khi di chuyển mã, từ chính mã shipper hiện tại:
  - 200 cặp tuyến ngẫu nhiên có seed → hash `(edges, distanceM, etaSec, instructions)`.
  - pins cho 50 khung nhìn × 6 mức zoom, search 100 truy vấn, detail 100 id → hash JSON.
  - `placeBranches(seed 20261122)` → hash 534 chi nhánh (phải trùng `branches.json`).
  - Ảnh vẽ `renderHcmMap` cho 12 khung nhìn (Playwright, so pixel với ngưỡng 0).
  Sau mỗi bước di chuyển, cả shipper và GTA phải ra **cùng hash**.
- `dependency-cruiser` (§5.2), `api-extractor` (báo cáo API công khai; đổi không có changeset = CI đỏ).
- Vitest cho từng package; bench (`vitest bench`) cho routing/pins/search với ngưỡng §4.
- Mỗi game có test "tương thích nền tảng" (adapter + 1 luồng N2N: mở bản đồ → tìm → chỉ đường → minimap hiển thị tuyến).
- Không còn tệp nào sinh bằng regex: xoá `tools/navigation/port-source.mjs`, `apps/web/build/navigation/*.mjs` sau G3.

---

## 8. Ảnh hưởng hiệu năng game (phân tích)

- Package dùng chung **không thêm lớp gián tiếp ở vòng lặp nóng**: thuật toán chạy ở máy chủ/worker, kiểu chỉ có lúc biên
  dịch; adapter chỉ được gọi theo sự kiện (mở bản đồ, chọn điểm) hoặc 10 Hz (pose cho minimap).
- Lợi thực tế: minimap rời luồng chính (hiện mỗi lần vẽ là thời gian CPU lấy từ frame game); bản đồ lớn tải lười (giảm
  bundle khởi động).
- Rủi ro và chặn: tree-shaking sai làm phình bundle ⇒ kiểm bằng visualizer trong CI (ngân sách §4); postMessage quá dày ⇒
  giới hạn 10 Hz, chỉ gửi khi pose đổi.

---

## 9. Lộ trình (mỗi giai đoạn có tiêu chí xong — không chuyển bước khi chưa đạt)

| GĐ | Việc | Tiêu chí xong |
|---|---|---|
| **G0** Chuẩn bị | Người dùng chốt §11. Tạo bộ golden + baseline hiệu năng ở shipper (chạy test, **không deploy**) và GTA | Hash golden lưu trong repo nền tảng; số đo baseline ghi vào §12 |
| **G1** Khung repo | `vn-hcm-platform`: workspaces, TS 5.9, Vitest, dependency-cruiser, api-extractor, Changesets, CI, script `pack:vendor` | CI xanh trên repo rỗng có 1 package mẫu |
| **G2** Lõi thuần | Chuyển nguyên văn vào `core`, `formats`, `routing`, `places`, `venues`; đổi phụ thuộc ngược thành port (§5.3); `Route/Instruction` vào `routing` | Golden khớp 100 %; 0 import DOM/Babylon/Node ở L0–L2; test của shipper liên quan (§2.1) chạy trên package |
| **G3** Shipper dùng lõi | Shipper cài tarball; `world/routing.ts` re-export kiểu; `placeCatalog`/`placement`/routing trỏ về package; xoá mã trùng | `npm run test:all` shipper xanh; golden khớp; **chỉ deploy khi người dùng yêu cầu** |
| **G4** Authority + GTA | `@vnhcm/authority` (worker, hàng đợi, timeout); shipper ground-authority dùng nó; GTA thay `worker.mjs` + `port-source.mjs` | GTA trả cùng hash golden; xoá 9 tệp `.mjs` chép; GTA có máy chủ bản đồ cho build tĩnh |
| **G5** Bản đồ 2D + UI | `map2d` (chạy được trong worker) + `map-react` (MapHost); shipper `HcmCityMap` thành adapter mỏng; GTA `ui/navigation` chỉ còn adapter + HUD riêng | Ảnh golden khớp; bỏ shim zustand ở GTA; số tệp UI bản đồ ở GTA ≤ 5 |
| **G6** Minimap worker + mapgen | Minimap OffscreenCanvas ở cả hai game; (tuỳ chọn) chuyển `mapgen` Go vào repo nền tảng | FPS chênh ≤ 1 %; vẽ minimap 0 ms luồng chính; test hợp đồng Go↔TS trong CI |
| **G7** (sau) Thế giới 3D | Sau khi shipper lên Babylon 9: `@vnhcm/atlas` (streamer, XCOL, WaterMask) dùng chung; GTA dựng chi nhánh vào được (mô hình riêng, dùng `venues` + `BranchSource` chung) | Quyết định riêng, lập kế hoạch riêng |

Ước lượng thô (1 người, đã có golden): G1 1 ngày · G2 3–4 ngày · G3 2 ngày · G4 2 ngày · G5 4–5 ngày · G6 2–3 ngày.

---

## 10. Rủi ro và cách chặn

| Rủi ro | Chặn |
|---|---|
| Hồi quy ở shipper production | Golden + test đầy đủ trước khi merge; chỉ deploy khi người dùng yêu cầu, qua pipeline `selfhost deploy` có rollback |
| Lệch phiên bản TS (5.9 vs 7) | Build package bằng TS 5.9; test cả hai trình biên dịch trong CI nền tảng |
| Docker shipper không lấy được package | Tarball vendored (không mạng, không token) |
| Hai game nâng cấp lệch nhau | SemVer, ghim phiên bản chính xác, đầu đọc định dạng giữ một phiên bản cũ |
| "Package chung" thành nơi đổ mọi thứ | Quy tắc tầng + ngoài phạm vi §4; mỗi PR vào nền tảng phải trả lời "game nào cần, vì sao không để ở game" |
| GTA chưa có git remote, lỗi `dubious ownership` | Người dùng chạy `git config --global --add safe.directory E:/game-gta-online` (không tự đổi cấu hình toàn cục) |

---

## 11. Quyết định đã chốt với người dùng (2026-11-30)

| # | Câu hỏi | Chọn |
|---|---|---|
| 1 | Nơi đặt nền tảng | **Repo riêng `vn-hcm-platform`** (GitHub `uongngocson/vn-hcm-platform`). Tạo repo trên GitHub và push lần đầu cần người dùng xác nhận tại thời điểm làm |
| 2 | Phân phối | **Tarball vendored** (`vendor/vnhcm/*.tgz`, `file:` trong `package.json`) — hiện chưa có CI/CD trên GitHub, cách này không cần registry/token và Docker `npm ci` của shipper chạy offline. Kiểm tra chất lượng chạy bằng script cục bộ `npm run verify` (typecheck + test + golden + dependency-cruiser + api-extractor + bench); GitHub Actions là bước tuỳ chọn về sau, cùng lệnh đó |
| 3 | Phạm vi | **Làm đủ G1–G6** trong một đợt, kiểm soát chung |
| 4 | mapgen (Go) | **Chuyển vào repo nền tảng** ở G6 (nơi ghi và nơi đọc định dạng ở cùng chỗ, test hợp đồng Go↔TS chung) |
| 5 | Dịch vụ vào được trong GTA (G7) | **C trước**: hoàn thành G1–G6, GTA chỉ có bản đồ + chỉ đường. G7 làm sau theo hướng **A** (GTA tự dựng toà nhà/nội thất theo từng chương, dùng chung vị trí từ `@vnhcm/venues`) |

---

## 12. Nhật ký thực hiện (cập nhật khi làm)

| Ngày | Giai đoạn | Việc đã làm | Số đo / ghi chú |
|---|---|---|---|
| 2026-11-30 | — | Lập kế hoạch sau khi đọc mã hai repo | Đồ thị phụ thuộc §2.1; chưa sửa mã |
| 2026-11-30 | G0 | Golden chụp từ shipper commit `01e5787978`: 9 bộ / 1 991 ca (CH 800+300 tuyến, bám đường 300, lập tuyến 120, ghim 60, tìm 90, chạm+thẻ 240, gói chi nhánh, dịch vụ gần 80). Tự kiểm tất định: khớp 9/9 | `C:\vn-hcm-platform\golden\` |
| 2026-11-30 | G1 | Repo `C:\vn-hcm-platform` (git cục bộ, chưa push): 8 package, TS 5.9, Vitest, dependency-cruiser, `npm run verify`, `tools/pack-vendor.mjs`, ADR 0001/0002, ARCHITECTURE.md | Tầng điều chỉnh sau khi đọc sâu: **places nằm trên routing + venues** (L3), authority/map2d L4, map-react L5 |
| 2026-11-30 | G2 | Chuyển lõi: core, formats, routing (+ Route chuẩn, readout, điểm dừng), venues (bỏ `classicPoi`; `BRANCH_OPENING`, `BRANCH_CATEGORY`, `data/branches.json`), places (**CityPlaces** tách từ HcmWorld + `CityHooks`, PlaceCatalog, giao thức). Chuyển 28 test của shipper | **Golden @vnhcm/* khớp 9/9 từng bit**; 28/28 test; 0 vi phạm kiến trúc. Lỗi đã biết ghi trong `docs/KNOWN_ISSUES.md` (giờ karaoke/quán đêm, pins 130 ms, nạp CityPlaces 14 s) |
| 2026-11-30 | G3 | Shipper dùng `@vnhcm/{core,formats,routing,venues,places}` từ tarball `vendor/vnhcm` (Dockerfile web/api `COPY vendor` trước `npm ci`). Codemod theo bảng luật: 44 tệp / 130 import; xoá 16 tệp đã chuyển + 2 test trùng; `HcmWorld` = `CityPlaces` + hook (văn phòng hãng, cổng An Sương, trạm sạc, nhiên liệu); `CLASSIC_POI` tách riêng; `world/routing`, `domain/clock`, `domain/rng` dùng cài đặt chung; bộ sinh gói chi nhánh ghi vào `@vnhcm/venues/data` | Typecheck + ESLint sạch; đối chiếu HcmWorld cũ↔mới 9 nhóm / 2 016 ca khớp từng bit (`scripts/hcm-world-equivalence.ts`); hướng dẫn `vn-hcm-platform/docs/ADOPTING.md`. Chưa commit, chưa deploy |
| 2026-11-30 | G3 ✔ | Bộ test đầy đủ shipper | **357 tệp / 3 209 test đạt** (1 bỏ qua có sẵn) |
| 2026-11-30 | G4 | `@vnhcm/authority` (MapService, MapWorker worker_threads + hàng đợi/timeout/tự phục hồi, handler HTTP, giao thức `route`); tối ưu `pins` (lưới đa mức theo hạng) và `search` (chuỗi ghép); GTA: `navigationServer.mjs` dùng authority, xoá worker viết lại + 11 tệp `.mjs` chép + `port-source.mjs`, xoá `readout/gameServices/branchCategories` + kiểu trùng, gói chi nhánh tải lười từ `@vnhcm/venues/data`; phát hành 0.2.0 (Changesets, CHANGELOG), cập nhật tarball cả hai game | pins p95 ≤ 2,5 ms (trước ~130 ms), search p95 15,9 ms (trước 31 ms), golden 9/9; authority 7 test (cả end-to-end qua worker trên dữ liệu thật); GTA: typecheck sạch, 38/38 test, **N2N bản đồ 6/6, 0 lỗi**; shipper 0.2.0: typecheck sạch, 91 test bản đồ/thành phố, đối chiếu HcmWorld 9/9 |
| 2026-11-30 | G5 | `@vnhcm/formats` + overview (`RawOverview`, `parseOverview`, `ROAD_CLASSES`) và `WaterMask`/`waterFromOverview`; `@vnhcm/map2d` (HcmMapData tiêm `baseUrl`/`fetch`, `water` tuỳ chọn, `sharedHcmMapData`; renderHcmMap bảng màu ngày/đêm/`game` + `pixelRatio`; viewport; NavigationCamera); `@vnhcm/map-react` (HcmCityMap qua cổng **MapHost** + useSyncExternalStore, GameServicesPanel, useMapRepaint, Đã lưu theo khoá game, useFocusTrap, CSS `@vnhcm/map-react/hcm-map.css`), gộp sửa lỗi GTA (chờ setWaypoint, chống kết quả tìm kiếm cũ, huỷ quán tính). Phiên bản **0.3.0**. Shipper: codemod 24 tệp / 32 import, adapter `src/ui/map/hcm/mapHost.ts`, xoá 8 tệp trùng. GTA: adapter `ui/navigation/mapSession.ts`, xoá 9 tệp trùng; `@vn/world` WaterMask = `@vnhcm/formats` | Golden **13/13 bộ** (thêm map2d.viewport/clipRing/camera/real.water: 6 740 ca, khớp từng bit với mã gốc shipper). Platform verify: 53 test. Shipper: typecheck, lint, **358 tệp / 3 209 đạt** (1 bỏ qua có sẵn: grsFlightLink cần binary Go), `vite build` đạt (CSS bản đồ vào chunk lười CityMap). GTA: typecheck, 38 test, **N2N bản đồ 6/6, 0 lỗi, ~60 FPS** (trên server mới phải "làm ấm" worker trước: KNOWN_ISSUES #3) |
| 2026-11-30 | G6 (phần 1) | KNOWN_ISSUES #3: gói dẫn xuất **`snap.bin`** (`@vnhcm/formats` SnapPack HCMSN001; vân tay graph + places + `CITY_SNAP_ALGO`), sinh bằng chính `CityPlaces` (`tools/build-snap-pack.ts`, tự kiểm lại từng byte); `CityPlaces({ snap })` thiếu/lệch ⇒ tự tính như cũ. `@vnhcm/authority` tự đọc snap.bin cạnh places; shipper `HcmWorld.load(..., snap)` + `worldLoader` (`HCM_PLACES_SNAP` hoặc snap.bin cạnh `HCM_PLACES`, log nguồn). Phiên bản **0.4.0**; GTA `@vn/world` khai báo `@vnhcm/core` tường minh | Dựng `CityPlaces` **5,7 s → 1,7 s** (song song: 13,7 → 2,3 s); máy chủ shipper nạp thế giới **3,5 s** (trước ~8,3 s). Platform verify 54 test + golden 13/13; shipper typecheck/lint, **3 209 test đạt**; GTA typecheck, 38 test. **Chưa làm**: minimap OffscreenCanvas worker, chuyển mapgen (Go, ~1,3 GB kể cả data/bin) sang platform — xem ghi chú cuối |
