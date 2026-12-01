/**
 * Đóng băng vật liệu tĩnh (Material.freeze): Babylon bỏ qua kiểm tra defines/isReady và cập nhật UBO vật liệu mỗi
 * lượt vẽ — đo trên RX 570: −1,3…1,6 ms CPU/frame ở cảnh khởi đầu. Vật liệu mới được đóng băng sau `delay` giây (đủ để
 * shader biên dịch và mọi tham số ban đầu được đẩy lên GPU).
 *
 * VAT/morph: Babylon chỉ bind thời gian VAT/hệ số morph khi vật liệu chưa đóng băng HOẶC effect/vật liệu đổi so với lượt
 * vẽ trước; scene.resetCachedMaterial() chạy đầu mỗi lượt render ⇒ lượt vẽ đầu tiên của mỗi vật liệu luôn bind lại, các
 * lượt liền sau cùng vật liệu dùng cùng manager (cùng model) ⇒ an toàn.
 * KHÔNG đóng băng vật liệu có `metadata.dynamic` (tự quản lý — đổi uniform liên tục).
 * Đổi tham số của vật liệu đã đóng băng: gọi `material.unfreeze()` rồi đổi — bộ này sẽ tự đóng băng lại sau `delay`.
 * Đổi thứ ảnh hưởng defines toàn cục (tier, số tầng bóng, đèn): gọi `thawAll()`.
 */
import type { Material, Scene } from '@babylonjs/core';

export class MaterialFreezer {
  private seen = new Map<Material, number>();
  private clock = 0; private next = 0;
  constructor(private readonly scene: Scene, private readonly delay = 2, private readonly interval = 1) {}

  update(dt: number): void {
    this.clock += dt;
    if (this.clock < this.next) return;
    this.next = this.clock + this.interval;
    for (const m of this.scene.materials) {
      if (m.isFrozen) { this.seen.delete(m); continue; }
      const t0 = this.seen.get(m);
      if (t0 === undefined) { this.seen.set(m, this.clock); continue; }
      if (this.clock - t0 < this.delay || !MaterialFreezer.freezable(m)) continue;
      m.freeze(); this.seen.delete(m);
    }
    if (this.seen.size > this.scene.materials.length + 64) { const live = new Set(this.scene.materials); for (const m of this.seen.keys()) if (!live.has(m)) this.seen.delete(m); }
  }
  static freezable(m: Material): boolean {
    return !(m.metadata as { dynamic?: boolean } | null)?.dynamic;
  }
  /** mở băng toàn bộ (đổi tier/bóng/đèn); sẽ đóng lại sau `delay` */
  thawAll(): void { for (const m of this.scene.materials) if (m.isFrozen) m.unfreeze(); this.seen.clear(); }
  get frozenCount(): number { return this.scene.materials.filter(m => m.isFrozen).length; }
}
