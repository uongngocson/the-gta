/**
 * Hệ toạ độ thế giới TP.HCM — GIỐNG HỆT atlas mapgen và game shipper (C:\game-shiper-online\src\hcm\world\sites.ts).
 *
 * - ENU (mét): x = đông, y = bắc (atlas), gốc tại `HCM_GEO_ORIGIN` (tâm bbox của atlas).
 * - Khung cục bộ của game: x = đông − frameX, z = bắc − frameZ, gốc Bến Thành. Babylon dùng hệ tay trái
 *   (x phải, y lên, z tới) nên z = bắc đúng chiều.
 * - Toạ độ cảnh (scene) còn trừ thêm "floating origin" để giữ độ chính xác float32 ở xa (xem @vn/world/origin).
 */
export const HCM_GEO_ORIGIN: readonly [number, number] = [9.9236382, 107.2040297];
export const HCM_FRAME_LATLON: readonly [number, number] = [10.7725, 106.698];

/** WGS84 → ENU của atlas, giống mapgen geo.Frame. */
export function geoProject(lat: number, lon: number): { x: number; y: number } {
  const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), R = Math.PI / 180;
  const ecef = (la: number, lo: number): [number, number, number] => {
    const p = la * R, l = lo * R, s = Math.sin(p), c = Math.cos(p), n = A / Math.sqrt(1 - E2 * s * s);
    return [n * c * Math.cos(l), n * c * Math.sin(l), n * (1 - E2) * s];
  };
  const [olat, olon] = HCM_GEO_ORIGIN, o = ecef(olat, olon), q = ecef(lat, lon);
  const dx = q[0] - o[0], dy = q[1] - o[1], dz = q[2] - o[2], p = olat * R, l = olon * R;
  return { x: -Math.sin(l) * dx + Math.cos(l) * dy, y: -Math.sin(p) * Math.cos(l) * dx - Math.sin(p) * Math.sin(l) * dy + Math.cos(p) * dz };
}

/** ENU của gốc khung cục bộ (Bến Thành). */
export const HCM_FRAME = geoProject(HCM_FRAME_LATLON[0], HCM_FRAME_LATLON[1]);

/** ENU → WGS84 (Newton, sai số < 1 mm). */
export function geoUnproject(x: number, y: number): { lat: number; lon: number } {
  let [lat, lon] = HCM_FRAME_LATLON;
  for (let i = 0; i < 4; i++) {
    const p = geoProject(lat, lon), mLat = 111_132.954 - 559.822 * Math.cos(2 * lat * Math.PI / 180), mLon = 111_412.84 * Math.cos(lat * Math.PI / 180);
    lat += (y - p.y) / mLat; lon += (x - p.x) / mLon;
  }
  return { lat, lon };
}

/** Toạ độ khung cục bộ (x đông, z bắc, mét từ Bến Thành) của một điểm WGS84. */
export function localFromLatLon(lat: number, lon: number): { x: number; z: number } {
  const p = geoProject(lat, lon);
  return { x: p.x - HCM_FRAME.x, z: p.y - HCM_FRAME.y };
}
