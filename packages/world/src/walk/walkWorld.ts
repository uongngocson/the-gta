/**
 * Truy vấn mặt đất & va chạm cho người đi bộ / camera trên toàn TP.HCM (khung cục bộ, mét).
 *
 * Nguồn dữ liệu (theo thứ tự ưu tiên):
 *  1. Vùng override (khu được dựng chi tiết, ví dụ xóm ven Kênh Tẻ Q4): khu tự trả sàn và vật cản của mình;
 *     voxel nhà atlas và mặt nước bên dưới bị bỏ qua trong vùng (nhà atlas đã bị ẩn bằng BuildingMask).
 *  2. XCOL atlas 2,5D 1 m: nhà là cột rắn; ô chưa tải = chặn (người chơi chờ, không bao giờ rơi xuyên thế giới).
 *  3. Mặt nước (sông/kênh/hồ) từ gói bản đồ 2D: không đi xuống nước.
 * Cách làm giống AtlasDrivingWorld của shipper (src/atlas/drivingWorld.ts) nhưng tách khỏi gói đường/venue riêng.
 */
import type { CollisionGrid } from '../collision/collisionGrid';
import type { WaterMask } from '../water/waterMask';

/** mặt đất phẳng của atlas (generator: 0,05–0,06 m) */
export const ATLAS_GROUND_Y = 0.06;
export const STEP_UP = 0.4;

export interface WalkOverride {
  /** vùng do override quản lý (đĩa bán kính r có giao với vùng) */
  covers(x: number, z: number, r: number): boolean;
  /** độ cao sàn cao nhất ≤ y + bước tại (x, z) cho thân bán kính r; null = không đứng được (tường, nước, khối rắn) */
  floor(x: number, z: number, y: number, r: number): number | null;
  /** điểm 3D nằm trong khối rắn (camera, tầm nhìn) */
  solid(x: number, y: number, z: number, r: number): boolean;
}

export class WalkWorld {
  water: WaterMask | null = null;
  readonly overrides: WalkOverride[] = [];
  constructor(readonly grid: CollisionGrid, readonly frameX: number, readonly frameZ: number) {}

  /** nạp voxel quanh điểm (khung cục bộ) */
  want(x: number, z: number, radius = 160): void { this.grid.want(x + this.frameX, z + this.frameZ, radius); }
  /** dữ liệu va chạm quanh điểm đã sẵn sàng */
  ready(x: number, z: number, r = 2): boolean {
    for (const o of this.overrides) if (o.covers(x, z, r)) return true;
    return this.grid.known(x + this.frameX, z + this.frameZ, r);
  }
  /** (x, z) thuộc khu chi tiết dựng tay (sàn/nền riêng — không dùng độ cao mặt đường bản đồ)? */
  detailed(x: number, z: number): boolean { return this.override(x, z, 0) !== null; }
  private override(x: number, z: number, r: number): WalkOverride | null {
    for (const o of this.overrides) if (o.covers(x, z, r)) return o;
    return null;
  }
  private wet(x: number, z: number, r: number): boolean {
    const w = this.water; if (!w) return false;
    return w.contains(x, z) || w.contains(x + r, z) || w.contains(x - r, z) || w.contains(x, z + r) || w.contains(x, z - r);
  }
  /**
   * Sàn đứng được cho thân tròn bán kính r đang ở độ cao y. null = bị chặn.
   * Trong atlas: sàn phẳng, nhà chặn nếu cao hơn bước chân; chưa biết = chặn.
   */
  floor(x: number, z: number, y: number, r: number): number | null {
    const o = this.override(x, z, r);
    if (o) return o.floor(x, z, y, r);
    const top = this.grid.footprint(x + this.frameX, z + this.frameZ, r);
    if (!Number.isFinite(top)) return null;
    if (top > y + STEP_UP) return null;
    if (this.wet(x, z, r)) return null;
    return Math.max(ATLAS_GROUND_Y, top > ATLAS_GROUND_Y + .05 ? top : ATLAS_GROUND_Y);
  }
  /** điểm nằm trong khối rắn (dùng cho camera): nhà atlas cao hơn y, hoặc khối của override */
  solid(x: number, y: number, z: number, r: number): boolean {
    const o = this.override(x, z, r);
    if (o) return o.solid(x, y, z, r);
    if (y < ATLAS_GROUND_Y + .05) return true;
    const h = this.grid.footprint(x + this.frameX, z + this.frameZ, r);
    return Number.isFinite(h) && h > y;
  }
}
