/**
 * Xóm ven Kênh Tẻ — Quận 4 (hư cấu hoá trên vị trí thật).
 *
 * Vị trí lấy từ dữ liệu atlas/OSM (khảo sát 29/11/2026, gói roads-20261120 + map-20261121):
 *  - Đường Tôn Thất Thuyết (secondary, nửa rộng 3,3 m + vỉa hè 3,5 m) chạy từ (637,5; −2138,7) tới (729,0; −2130,6)
 *    trong khung cục bộ (gốc Bến Thành) — ngay bờ bắc Kênh Tẻ, gần các hẻm 183A–183D Tôn Thất Thuyết.
 *  - Hai hẻm dịch vụ thật ở x ≈ 639 và x ≈ 729 giới hạn hai đầu khu.
 *  - Bờ kênh (polygon nước của gói bản đồ) cách tim đường v = 39 m (đầu tây) → 44,5 m (đầu đông).
 * Khu được dựng lại thành xóm lao động/nhà sàn ven kênh: đây là nội dung game hư cấu, không mô tả nhà thật nào.
 *
 * Khung KHU: u dọc đường (về phía đông), v vuông góc về phía kênh (nam). Hình học dựng trong không gian
 * X = u, Z = −v (để trục Z vẫn là hướng bắc), rồi một node xoay/tịnh tiến đặt khu vào khung cục bộ.
 */
/** hướng đường từ dữ liệu: (637,5; −2138,7) → (729,0; −2130,6), chuẩn hoá chính xác */
const ROAD_DX = 729.0 - 637.5, ROAD_DZ = -2130.6 + 2138.7, ROAD_L = Math.hypot(ROAD_DX, ROAD_DZ);
export const SITE = {
  /** gốc khu trên tim đường Tôn Thất Thuyết (khung cục bộ) */
  originX: 683.25, originZ: -2134.65,
  /** hướng u (đơn vị) trong khung cục bộ: (cos φ, sin φ) */
  ux: ROAD_DX / ROAD_L, uz: ROAD_DZ / ROAD_L,
  uMin: -42, uMax: 43,
  /** mép sau vỉa hè phía nam (nửa rộng 3,3 + vỉa hè 3,5) */
  sidewalkEdge: 6.8,
  /** bờ kênh theo u (đo từ polygon nước) */
  bank: (u: number): number => 41.75 + 0.0598 * u,
  seed: 0x0b4ce7e,
} as const;

/** khung KHU → khung cục bộ của thế giới */
export function siteToLocal(u: number, v: number): { x: number; z: number } {
  return { x: SITE.originX + u * SITE.ux + v * SITE.uz, z: SITE.originZ + u * SITE.uz - v * SITE.ux };
}
/** khung cục bộ → khung KHU */
export function localToSite(x: number, z: number): { u: number; v: number } {
  const dx = x - SITE.originX, dz = z - SITE.originZ;
  return { u: dx * SITE.ux + dz * SITE.uz, v: dx * SITE.uz - dz * SITE.ux };
}
/** góc rotation.y của node khu trong Babylon: (X, Z) khu → (x, z) cục bộ */
export const SITE_YAW = -Math.atan2(SITE.uz, SITE.ux);

/* ------------------------------- bố cục ------------------------------- */
/** hẻm dọc (N–S): tâm u, bề rộng, chạy từ vỉa hè tới đâu */
export interface Alley { name: string; u: number; width: number; vFrom: number; vTo: number }
/** hẻm ngang (E–W): tâm v, bề rộng */
export interface Lane { name: string; v: number; width: number; uFrom: number; uTo: number }

export const ROW_A = { v0: 7.4, v1: 18.0 };   // nhà phố mặt tiền Tôn Thất Thuyết (2–4 tầng)
export const LANE_1: Lane = { name: 'Hẻm 183/7', v: 18.75, width: 1.5, uFrom: -42, uTo: 43 };
export const ROW_B = { v0: 19.5, v1: 29.2 };  // nhà trong hẻm (1–3 tầng, chắp vá)
export const LANE_2: Lane = { name: 'Đường ven kênh', v: 30.1, width: 1.8, uFrom: -42, uTo: 43 };
export const ROW_C = { v0: 31.0 };            // nhà sàn: nửa trên bờ, nửa chìa ra mặt kênh
/** nhà sàn chìa ra quá bờ kênh tối đa (m) */
export const STILT_REACH = 9.5;

export const ALLEYS: readonly Alley[] = [
  { name: 'Hẻm 183/3', u: -23.5, width: 1.6, vFrom: SITE.sidewalkEdge, vTo: LANE_2.v },
  { name: 'Hẻm 183', u: 1.2, width: 2.6, vFrom: SITE.sidewalkEdge, vTo: LANE_2.v },
  { name: 'Hẻm 183/11', u: 25.5, width: 1.5, vFrom: SITE.sidewalkEdge, vTo: LANE_2.v },
];
/** cầu tàu gỗ ở cuối hẻm chính, chìa ra kênh — nơi nhân vật bắt đầu */
export const JETTY = { u: 1.2, width: 2.8, vFrom: LANE_2.v + LANE_2.width / 2, reach: 7.5, deckY: 0.42 };
/** sàn đi lại: bê tông hẻm hơi cao hơn mặt đất atlas để không z-fighting */
export const PAVE_Y = 0.12;
/** mặt nước kênh (atlas vẽ nước ~0) và mực sàn nhà sàn */
export const WATER_Y = 0.0, STILT_FLOOR_Y = 0.42;
