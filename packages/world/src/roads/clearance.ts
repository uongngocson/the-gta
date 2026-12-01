/**
 * Kiểm tra "đường thông" của tuyến đi bộ / đoạn đường xe chạy trên dữ liệu va chạm thật (XCOL atlas + khu chi tiết):
 * dữ liệu đường (OSM/roads pack) và footprint nhà (Google/Microsoft ML) lệch nhau, nhất là ở hẻm và ở khu Q4 dựng thủ
 * công — nếu không kiểm tra, NPC và xe đi xuyên nhà (N2N 29/11: 11/25 NPC, 4/44 xe trong khối nhà ở xóm Kênh Tẻ).
 *
 * Kết quả mỗi tuyến = các khoảng THÔNG [s0, s1] dọc tuyến (lấy mẫu mỗi `step` m, bán kính `r`). Tính lười, có cache theo
 * khoá, xử lý theo ngân sách thời gian mỗi frame (không giật). Mẫu chưa có dữ liệu va chạm ⇒ chưa kết luận, thử lại sau.
 */
export type SolidProbe = (x: number, z: number, y: number, r: number) => boolean | null; // true = đặc, null = chưa biết

interface Job { key: string; ax: number; az: number; bx: number; bz: number; y: number; r: number; step: number; retryAt: number }

export class Clearance {
  private done = new Map<string, Float32Array>();
  private queued = new Map<string, Job>();
  private order: Job[] = [];
  private clock = 0;
  /** tăng mỗi khi có kết quả mới — sim dùng để biết khi nào dựng lại */
  version = 0;
  constructor(private readonly probe: SolidProbe, private readonly maxEntries = 60000) {}

  /** khoảng thông của tuyến; undefined = chưa tính (đã xếp hàng) */
  runs(key: string, ax: number, az: number, bx: number, bz: number, y: number, r: number, step = .8): Float32Array | undefined {
    const d = this.done.get(key); if (d) return d;
    if (!this.queued.has(key)) { const j = { key, ax, az, bx, bz, y, r, step, retryAt: 0 }; this.queued.set(key, j); this.order.push(j); }
    return undefined;
  }
  /** cả tuyến thông suốt? undefined = chưa biết */
  clear(key: string, ax: number, az: number, bx: number, bz: number, y: number, r: number, step = 1.5): boolean | undefined {
    const runs = this.runs(key, ax, az, bx, bz, y, r, step); if (!runs) return undefined;
    const len = Math.hypot(bx - ax, bz - az);
    return runs.length === 2 && runs[0]! <= .01 && runs[1]! >= len - .01;
  }
  /** xử lý hàng đợi trong `budgetMs` */
  process(dt: number, budgetMs = .6): void {
    this.clock += dt;
    if (!this.order.length) return;
    const t0 = performance.now(); let changed = false, n = this.order.length;
    while (this.order.length && n-- > 0 && performance.now() - t0 < budgetMs) {
      const j = this.order.shift()!;
      if (j.retryAt > this.clock) { this.order.push(j); continue; }
      const res = this.evaluate(j);
      if (!res) { j.retryAt = this.clock + 1.5; this.order.push(j); continue; }
      this.queued.delete(j.key); this.done.set(j.key, res); changed = true;
    }
    if (this.order.length > 8000) { for (const j of this.order.splice(0, this.order.length - 8000)) this.queued.delete(j.key); }
    if (this.done.size > this.maxEntries) { let k = this.done.size - this.maxEntries; for (const key of this.done.keys()) { this.done.delete(key); if (--k <= 0) break; } }
    if (changed) this.version++;
  }
  private evaluate(j: Job): Float32Array | null {
    const len = Math.hypot(j.bx - j.ax, j.bz - j.az), n = Math.max(1, Math.ceil(len / j.step));
    const out: number[] = []; let start = -1;
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * len, x = j.ax + (j.bx - j.ax) * (i / n), z = j.az + (j.bz - j.az) * (i / n);
      const solid = this.probe(x, z, j.y, j.r);
      if (solid === null) return null;
      if (!solid && start < 0) start = s;
      if (solid && start >= 0) { out.push(start, Math.max(start, s - j.step * .5)); start = -1; }
    }
    if (start >= 0) out.push(start, len);
    return new Float32Array(out);
  }
  get pending(): number { return this.order.length; }
}
