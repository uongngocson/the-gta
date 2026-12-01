/**
 * Mạng đường toàn TP.HCM cho giao thông và người đi bộ, stream theo ô 1 km quanh người chơi từ gói roads (mapgen,
 * cùng dữ liệu game shipper dùng: lớp đường, nửa bề rộng lòng đường, vỉa hè, cao độ mặt đường, tên đường).
 *
 * Đồ thị: nút = đầu mút đoạn (làm tròn 5 cm, đầu mút trùng nhau giữa các ô nên nối liền qua ranh giới ô),
 * cạnh = đoạn thẳng. Slot đoạn có `gen` để tác nhân phát hiện đoạn đã bị thu hồi (ô xa bị xoá) mà không cần quét.
 * Chỉ mục lưới 64 m cho truy vấn lân cận (spawn, va chạm). Toạ độ: khung cục bộ (mét, gốc Bến Thành).
 */
export type RoadClass = 'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary' | 'unclassified' | 'residential' | 'living_street'
  | 'service' | 'pedestrian' | 'footway' | 'path' | 'steps' | 'cycleway' | 'track' | 'busway' | string;

export interface RoadSeg {
  gen: number; alive: boolean; cell: string;
  ax: number; az: number; bx: number; bz: number; len: number; ux: number; uz: number;
  halfWidth: number; sidewalk: number; y: number; sidewalkY: number; drivable: boolean; cls: RoadClass; name: string;
  nodeA: number; nodeB: number; bridge: boolean;
}
export interface RoadNode { x: number; z: number; segs: number[] }

interface RawSeg { a: [number, number]; b: [number, number]; halfWidth?: number; sidewalkWidth?: number; surfaceY?: number; sidewalkY?: number; drivable?: boolean; class?: string; name?: string; bridge?: boolean }

const CELL = 1024, GRID = 64;
/** lớp cho phép ô tô; xe máy được đi thêm service/track */
export const CAR_CLASSES = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'busway']);
export const BIKE_CLASSES = new Set([...CAR_CLASSES, 'service', 'track']);
/** tốc độ mong muốn (m/s) theo lớp đường — đô thị Việt Nam */
export const SPEED: Record<string, number> = { motorway: 22, motorway_link: 14, trunk: 14, trunk_link: 11, primary: 12, primary_link: 10, secondary: 11, secondary_link: 9, tertiary: 10, tertiary_link: 8, unclassified: 8, residential: 7, living_street: 4, service: 5, track: 4, busway: 11 };

export class RoadNetwork {
  readonly segs: RoadSeg[] = [];
  readonly nodes: RoadNode[] = [];
  private nodeKey = new Map<string, number>();
  private free: number[] = [];
  private cells = new Map<string, { segs: number[]; used: number }>();
  private loading = new Set<string>();
  private grid = new Map<number, number[]>();
  private tick = 0;
  /** tăng mỗi khi đồ thị đổi */
  version = 0;
  constructor(private readonly baseUrl: string, private readonly frameX: number, private readonly frameZ: number, private readonly maxCells = 25) {}

  /** nạp các ô trong bán kính quanh (x, z) khung cục bộ */
  want(x: number, z: number, radius: number): void {
    this.tick++;
    const ex = x + this.frameX, ez = z + this.frameZ;
    for (let cy = Math.floor((ez - radius) / CELL); cy <= Math.floor((ez + radius) / CELL); cy++)
      for (let cx = Math.floor((ex - radius) / CELL); cx <= Math.floor((ex + radius) / CELL); cx++) {
        const key = `${cx}_${cy}`, c = this.cells.get(key);
        if (c) { c.used = this.tick; continue; }
        if (this.loading.has(key) || this.loading.size >= 3) continue;
        this.loading.add(key);
        void fetch(new URL(`roads/${key}.json`, this.baseUrl)).then(r => (r.ok ? r.json() as Promise<RawSeg[]> : [])).catch(() => [] as RawSeg[])
          .then(raw => { this.addCell(key, raw); }).finally(() => this.loading.delete(key));
      }
    if (this.cells.size > this.maxCells) this.evict();
  }
  get pending(): number { return this.loading.size; }
  ready(x: number, z: number): boolean { return this.cells.has(`${Math.floor((x + this.frameX) / CELL)}_${Math.floor((z + this.frameZ) / CELL)}`); }

  private node(x: number, z: number): number {
    const k = `${Math.round(x * 20)},${Math.round(z * 20)}`;
    let i = this.nodeKey.get(k);
    if (i === undefined) { i = this.nodes.length; this.nodes.push({ x, z, segs: [] }); this.nodeKey.set(k, i); }
    return i;
  }
  private addCell(key: string, raw: RawSeg[]): void {
    if (this.cells.has(key)) return;
    const ids: number[] = [];
    for (const r of raw) {
      if (!Array.isArray(r.a) || !Array.isArray(r.b)) continue;
      const ax = r.a[0] - this.frameX, az = r.a[1] - this.frameZ, bx = r.b[0] - this.frameX, bz = r.b[1] - this.frameZ;
      const len = Math.hypot(bx - ax, bz - az); if (len < .2) continue;
      const id = this.free.pop() ?? this.segs.length;
      const nodeA = this.node(ax, az), nodeB = this.node(bx, bz);
      const prev = this.segs[id];
      this.segs[id] = { gen: (prev?.gen ?? 0) + 1, alive: true, cell: key, ax, az, bx, bz, len, ux: (bx - ax) / len, uz: (bz - az) / len,
        halfWidth: r.halfWidth ?? 3, sidewalk: r.sidewalkWidth ?? 0, y: r.surfaceY ?? .1, sidewalkY: r.sidewalkY ?? .06,
        drivable: r.drivable !== false, cls: r.class ?? 'residential', name: r.name ?? '', nodeA, nodeB, bridge: !!r.bridge };
      this.nodes[nodeA]!.segs.push(id); this.nodes[nodeB]!.segs.push(id);
      for (const g of this.gridKeys(this.segs[id]!)) { const l = this.grid.get(g); if (l) l.push(id); else this.grid.set(g, [id]); }
      ids.push(id);
    }
    this.cells.set(key, { segs: ids, used: this.tick });
    this.version++;
  }
  private *gridKeys(s: RoadSeg): Generator<number> {
    const x0 = Math.floor(Math.min(s.ax, s.bx) / GRID), x1 = Math.floor(Math.max(s.ax, s.bx) / GRID);
    const z0 = Math.floor(Math.min(s.az, s.bz) / GRID), z1 = Math.floor(Math.max(s.az, s.bz) / GRID);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) yield x * 73856093 ^ z * 19349663;
  }
  private evict(): void {
    let oldest: string | null = null, used = Infinity;
    for (const [k, c] of this.cells) if (c.used < used) { used = c.used; oldest = k; }
    if (!oldest) return;
    for (const id of this.cells.get(oldest)!.segs) {
      const s = this.segs[id]!; s.alive = false;
      for (const n of [s.nodeA, s.nodeB]) { const l = this.nodes[n]!.segs, i = l.indexOf(id); if (i >= 0) l.splice(i, 1); }
      for (const g of this.gridKeys(s)) { const l = this.grid.get(g); if (l) { const i = l.indexOf(id); if (i >= 0) l.splice(i, 1); } }
      this.free.push(id);
    }
    this.cells.delete(oldest); this.version++;
  }
  /** các đoạn có ô lưới giao hình vuông bán kính r quanh (x, z) */
  near(x: number, z: number, r: number, out: number[]): number[] {
    out.length = 0;
    // đánh dấu bằng tem (không cấp phát Set mỗi lần gọi — hàm này chạy nhiều lần mỗi frame)
    const stamp = ++this.stampId, mark = this.mark;
    for (let gz = Math.floor((z - r) / GRID); gz <= Math.floor((z + r) / GRID); gz++)
      for (let gx = Math.floor((x - r) / GRID); gx <= Math.floor((x + r) / GRID); gx++) {
        const l = this.grid.get(gx * 73856093 ^ gz * 19349663); if (!l) continue;
        for (let k = 0; k < l.length; k++) { const id = l[k]!; if (mark[id] !== stamp) { mark[id] = stamp; out.push(id); } }
      }
    return out;
  }
  /**
   * Độ cao mặt VẼ của đường/vỉa hè tại (x, z): trong lòng đường ⇒ surfaceY, trong dải vỉa hè ⇒ sidewalkY, ngoài ⇒ null.
   * Lưới va chạm XCOL thấp hơn mặt đường vẽ vài cm ⇒ dùng để đặt chân nhân vật đúng mặt nhựa (không lún).
   */
  surfaceAt(x: number, z: number): number | null {
    let best: number | null = null, bestD = 1e9;
    for (const id of this.near(x, z, 1, this.tmpNear)) {
      const g = this.segs[id]!; if (!g.alive) continue;
      const t = (x - g.ax) * g.ux + (z - g.az) * g.uz; if (t < -g.halfWidth || t > g.len + g.halfWidth) continue;
      const lat = Math.abs((x - g.ax) * g.uz - (z - g.az) * g.ux);
      if (lat <= g.halfWidth) { if (lat < bestD) { bestD = lat; best = g.y; } }
      else if (g.sidewalk > 0 && lat <= g.halfWidth + g.sidewalk && best === null) best = g.sidewalkY;
    }
    return best;
  }
  private tmpNear: number[] = [];
  private mark: number[] = []; private stampId = 0;
  /** điểm trên đoạn (s mét từ A) dịch ngang `lateral` (dương = bên phải theo chiều A→B) */
  pointAt(id: number, s: number, lateral: number, out: { x: number; z: number }): { x: number; z: number } {
    const g = this.segs[id]!;
    out.x = g.ax + g.ux * s + g.uz * lateral; out.z = g.az + g.uz * s - g.ux * lateral;
    return out;
  }
  /** đoạn kế tiếp khi tới nút `node` từ đoạn `from` — ưu tiên đi thẳng; lọc bằng `allow`; không có thì quay đầu */
  next(from: number, node: number, rand: number, allow: (s: RoadSeg, id: number) => boolean): number {
    const f = this.segs[from]!, n = this.nodes[node]!;
    const inX = node === f.nodeB ? f.ux : -f.ux, inZ = node === f.nodeB ? f.uz : -f.uz;
    let total = 0; const cand: [number, number][] = [];
    for (const id of n.segs) {
      if (id === from) continue;
      const s = this.segs[id]!; if (!s.alive || !allow(s, id)) continue;
      const ox = s.nodeA === node ? s.ux : -s.ux, oz = s.nodeA === node ? s.uz : -s.uz;
      const w = Math.max(.05, (inX * ox + inZ * oz + 1.15) ** 2); cand.push([id, w]); total += w;
    }
    if (!cand.length) return from;
    let r = rand * total;
    for (const [id, w] of cand) { r -= w; if (r <= 0) return id; }
    return cand[cand.length - 1]![0];
  }
}
