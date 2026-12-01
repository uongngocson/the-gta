/**
 * Vị trí mặt trời theo thiên văn (công thức NOAA rút gọn) cho TP.HCM: vĩ độ 10,77°B, kinh độ 106,70°Đ, UTC+7.
 * Bóng đổ trong hẻm Quận 4 vào 16:30 cuối tháng 11 có hướng/độ dài giống thật.
 */
const LAT = 10.77 * Math.PI / 180, LON = 106.70, TZ = 7;

export interface SunState { elevation: number; azimuth: number; dir: { x: number; y: number; z: number } }

/** dayOfYear 1..366, hour = giờ địa phương thập phân (16.5 = 16:30) — dir là vector HƯỚNG VỀ mặt trời (x đông, y lên, z bắc) */
export function sunPosition(dayOfYear: number, hour: number): SunState {
  const g = 2 * Math.PI / 365 * (dayOfYear - 1 + (hour - 12) / 24);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const solarMin = hour * 60 + eqTime + 4 * LON - 60 * TZ;
  const ha = (solarMin / 4 - 180) * Math.PI / 180;
  const cosZen = Math.sin(LAT) * Math.sin(decl) + Math.cos(LAT) * Math.cos(decl) * Math.cos(ha);
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZen))), elevation = Math.PI / 2 - zen;
  let az = Math.acos(Math.max(-1, Math.min(1, (Math.sin(LAT) * Math.cos(zen) - Math.sin(decl)) / (Math.cos(LAT) * Math.sin(zen) || 1e-6))));
  az = ha > 0 ? (az + Math.PI) % (2 * Math.PI) : (3 * Math.PI - az) % (2 * Math.PI); // từ bắc, theo chiều kim đồng hồ
  const ce = Math.cos(elevation);
  return { elevation, azimuth: az, dir: { x: Math.sin(az) * ce, y: Math.sin(elevation), z: Math.cos(az) * ce } };
}

export function dayOfYear(d: Date): number { return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5); }
