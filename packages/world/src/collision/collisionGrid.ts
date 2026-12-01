/**
 * XCOL 2,5D của atlas: lưới chiều cao nhà 1 m theo ô 250 m, stream theo nhu cầu. Port TypeScript từ
 * shipper mapgen/viewer/collision-grid.js (giữ nguyên định dạng, thuật toán và bảo đảm):
 * ô chưa tải/lỗi = UNKNOWN (∞) — TUYỆT ĐỐI không coi là trống; hot path không cấp phát.
 * Toạ độ: ENU tuyệt đối (x đông, z = bắc).
 */
export interface CollisionIndex { leaf: number; minX: number; minY: number; nx: number; ny: number; res: number; pattern: string; sparseVersion?: number; occupied?: number[] }
interface Cell { x0: number; y0: number; res: number; w: number; h: number; z: Uint16Array; used: number }
type Slot = Cell | 'loading';

export class CollisionGrid {
  private readonly cells = new Map<number, Slot>();
  private readonly occupied: Uint8Array | null = null;
  private readonly size: number; private readonly width: number; private readonly height: number;
  private queue: { id: number; i: number; j: number; priority: number }[] = [];
  private readonly queued = new Set<number>(); private readonly failures = new Map<number, { attempt: number; at: number }>();
  private active = 0; private tick = 0; private centerI = 0; private centerJ = 0;
  private lastId = -1; private lastCell: Slot | undefined;
  readonly maxActive: number; readonly maxCells: number;

  constructor(readonly ix: CollisionIndex, private readonly fetchBytes: (path: string) => Promise<ArrayBuffer | null>, options: { maxActive?: number; maxCells?: number } = {}) {
    const { leaf, minX, minY, nx, ny, res } = ix;
    if (![leaf, minX, minY, nx, ny, res].every(Number.isFinite) || leaf <= 0 || res <= 0 || !Number.isInteger(nx) || !Number.isInteger(ny) ||
      nx < 1 || ny < 1 || nx * ny > 8_000_000 || Math.abs(leaf / res - Math.round(leaf / res)) > 1e-6 || ix.pattern !== 'tiles/col/{x}_{y}.bin') throw Error('XCOL_INDEX');
    if (ix.sparseVersion !== undefined) {
      if (ix.sparseVersion !== 1 || !Array.isArray(ix.occupied) || ix.occupied.length > nx * ny) throw Error('XCOL_SPARSE');
      const bits = new Uint8Array(Math.ceil(nx * ny / 8)); let previous = -1;
      for (const id of ix.occupied) {
        if (!Number.isSafeInteger(id) || id <= previous || id >= nx * ny) throw Error('XCOL_OCCUPIED');
        bits[id >> 3]! |= 1 << (id & 7); previous = id;
      }
      this.occupied = bits;
    }
    this.size = Math.round(leaf / res); this.width = nx * this.size; this.height = ny * this.size;
    this.maxActive = options.maxActive ?? 4; this.maxCells = options.maxCells ?? 64;
  }
  private id(i: number, j: number): number { return j * this.ix.nx + i; }
  private knownEmpty(id: number): boolean { return this.occupied !== null && !(this.occupied[id >> 3]! & (1 << (id & 7))); }

  /** yêu cầu nạp các ô quanh (x, z) trong bán kính (ENU) */
  want(x: number, z: number, radius: number): void {
    const ix = this.ix, now = performance.now(); this.tick++;
    this.centerI = Math.floor((x - ix.minX) / ix.leaf); this.centerJ = Math.floor((z - ix.minY) / ix.leaf);
    const i0 = Math.max(0, Math.floor((x - radius - ix.minX) / ix.leaf)), i1 = Math.min(ix.nx - 1, Math.floor((x + radius - ix.minX) / ix.leaf));
    const j0 = Math.max(0, Math.floor((z - radius - ix.minY) / ix.leaf)), j1 = Math.min(ix.ny - 1, Math.floor((z + radius - ix.minY) / ix.leaf));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const id = this.id(i, j), failure = this.failures.get(id);
      if (this.knownEmpty(id) || this.cells.has(id) || this.queued.has(id) || (failure && now < failure.at) || this.queue.length >= 64) continue;
      this.queued.add(id); this.queue.push({ id, i, j, priority: (i - this.centerI) ** 2 + (j - this.centerJ) ** 2 });
    }
    if (this.queue.length) { this.queue.sort((a, b) => a.priority - b.priority); this.pump(); }
  }
  private pump(): void {
    while (this.active < this.maxActive && this.queue.length) {
      const { id, i, j } = this.queue.shift()!;
      this.active++; this.cells.set(id, 'loading');
      void Promise.resolve().then(() => this.fetchBytes(this.ix.pattern.replace('{x}', String(i)).replace('{y}', String(j)))).then(buf => {
        const cell = buf && CollisionGrid.decode(buf);
        if (!cell || cell.w !== this.size || cell.h !== this.size || Math.abs(cell.res - this.ix.res) > 1e-6 ||
          Math.abs(cell.x0 - (this.ix.minX + i * this.ix.leaf)) > 1e-4 || Math.abs(cell.y0 - (this.ix.minY + j * this.ix.leaf)) > 1e-4) throw Error('XCOL_TILE');
        cell.used = this.tick; this.cells.set(id, cell); this.failures.delete(id); this.lastId = -1; this.evict();
      }).catch(() => {
        this.cells.delete(id); this.lastId = -1;
        const attempt = Math.min(5, (this.failures.get(id)?.attempt ?? 0) + 1);
        this.failures.set(id, { attempt, at: performance.now() + Math.min(30000, 500 * 2 ** attempt) });
      }).finally(() => { this.active--; this.queued.delete(id); this.pump(); });
    }
  }
  private evict(): void {
    while (this.cells.size > this.maxCells + this.maxActive) {
      let oldest = Infinity, victim = -1;
      for (const [id, c] of this.cells) {
        if (c === 'loading') continue;
        const i = id % this.ix.nx, j = Math.floor(id / this.ix.nx);
        if (Math.abs(i - this.centerI) <= 2 && Math.abs(j - this.centerJ) <= 2) continue;
        if (c.used < oldest) { oldest = c.used; victim = id; }
      }
      if (victim < 0) return;
      this.cells.delete(victim); this.lastId = -1;
    }
  }
  static decode(buf: ArrayBuffer): Cell | null {
    if (buf.byteLength < 32) return null;
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x4C4F4358 || dv.getUint8(4) !== 1) return null;
    const x0 = dv.getFloat64(8, true), y0 = dv.getFloat64(16, true), res = dv.getFloat32(24, true), w = dv.getUint16(28, true), h = dv.getUint16(30, true);
    if (![x0, y0, res].every(Number.isFinite) || res <= 0 || !w || !h || buf.byteLength !== 32 + 2 * w * h) return null;
    return { x0, y0, res, w, h, z: new Uint16Array(buf, 32), used: 0 };
  }
  /** chiều cao nhà tại voxel (u, v): 0 = trống, NaN = chưa biết */
  private cellHeight(u: number, v: number): number {
    if (u < 0 || v < 0 || u >= this.width || v >= this.height) return 0;
    const i = Math.floor(u / this.size), j = Math.floor(v / this.size), id = this.id(i, j);
    if (this.knownEmpty(id)) return 0;
    let c: Slot | undefined;
    if (id === this.lastId) c = this.lastCell;
    else { c = this.cells.get(id); this.lastId = id; this.lastCell = c; }
    if (!c || c === 'loading') return NaN;
    c.used = this.tick;
    return c.z[(v - j * this.size) * c.w + u - i * this.size]! / 10;
  }
  heightAt(x: number, z: number): number { return this.cellHeight(Math.floor((x - this.ix.minX) / this.ix.res), Math.floor((z - this.ix.minY) / this.ix.res)); }
  /** chiều cao lớn nhất dưới đĩa tròn; ∞ nếu có voxel chưa biết */
  footprint(x: number, z: number, radius: number): number {
    const { minX, minY, res } = this.ix;
    let top = 0;
    for (let v = Math.floor((z - radius - minY) / res); v <= Math.floor((z + radius - minY) / res); v++) {
      for (let u = Math.floor((x - radius - minX) / res); u <= Math.floor((x + radius - minX) / res); u++) {
        const dx = Math.max(minX + u * res - x, 0, x - minX - (u + 1) * res);
        const dz = Math.max(minY + v * res - z, 0, z - minY - (v + 1) * res);
        if (dx * dx + dz * dz > radius * radius) continue;
        const h = this.cellHeight(u, v); if (!Number.isFinite(h)) return Infinity;
        if (h > top) top = h;
      }
    }
    return top;
  }
  /** ô dữ liệu quanh điểm đã sẵn sàng (không còn UNKNOWN) */
  known(x: number, z: number, radius: number): boolean { return Number.isFinite(this.footprint(x, z, radius)); }
  get residentCells(): number { return this.cells.size; }
}
