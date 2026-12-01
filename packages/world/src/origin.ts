/**
 * Floating origin: gameplay dùng khung cục bộ (mét từ Bến Thành, số double của JS), còn cảnh GPU dùng float32.
 * Ở Vũng Tàu (~80 km) float32 chỉ còn độ chính xác ~8 mm → rung đỉnh/z-fighting. Khi người chơi rời gốc cảnh quá
 * `threshold`, gốc dời theo bước lưới; mọi hệ đăng ký nhận sự kiện và tự dịch (tile atlas, khu chi tiết, nhân vật…).
 */
export type OriginListener = (originX: number, originZ: number, dx: number, dz: number) => void;

export class FloatingOrigin {
  x = 0; z = 0;
  private readonly listeners: OriginListener[] = [];
  constructor(private readonly threshold = 1500, private readonly snap = 500) {}
  onShift(fn: OriginListener): () => void { this.listeners.push(fn); return () => { const i = this.listeners.indexOf(fn); if (i >= 0) this.listeners.splice(i, 1); }; }
  /** đặt gốc ngay (teleport) */
  set(x: number, z: number): void {
    const nx = Math.round(x / this.snap) * this.snap, nz = Math.round(z / this.snap) * this.snap;
    if (nx === this.x && nz === this.z) return;
    const dx = nx - this.x, dz = nz - this.z; this.x = nx; this.z = nz;
    for (const f of this.listeners) f(nx, nz, dx, dz);
  }
  /** gọi mỗi frame với vị trí người chơi (khung cục bộ) */
  update(px: number, pz: number): void {
    if (Math.abs(px - this.x) > this.threshold || Math.abs(pz - this.z) > this.threshold) this.set(px, pz);
  }
}
