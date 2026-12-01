/**
 * Nạp mặt nước toàn TP.HCM từ gói bản đồ 2D (map/overview.json: polygon sông/kênh/hồ + sông dạng tuyến có bề rộng),
 * đổi sang khung cục bộ bằng @vnhcm/formats waterFromOverview — cùng mã với shipper. Parse trong lúc màn hình tải, chạy một lần.
 */
import { parseOverview, waterFromOverview, type WaterMask } from '@vnhcm/formats';

export async function loadWaterMask(mapBaseUrl: string, signal?: AbortSignal): Promise<WaterMask> {
  const r = await fetch(new URL('overview.json', mapBaseUrl), { signal });
  if (!r.ok) throw Error('MAP_OVERVIEW_UNAVAILABLE');
  let overview;
  try { overview = parseOverview(await r.json()); } catch { throw Error('MAP_OVERVIEW_FORMAT'); }
  return waterFromOverview(overview);
}
