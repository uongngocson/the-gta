/**
 * Dữ liệu bản đồ 2D TP.HCM của GTA: một thể hiện @vnhcm/map2d HcmMapData dùng chung cho bản đồ lớn và minimap.
 * Mặt nước va chạm thuộc runtime (@vn/world loadWaterMask) nên ở đây không dựng WaterMask.
 */
import { sharedHcmMapData, type HcmMapData } from '@vnhcm/map2d';

export function hcmMapData(): HcmMapData {
  return sharedHcmMapData(new URL(import.meta.env.VITE_ATLAS_BASE ?? '/atlas/', location.origin).href);
}
