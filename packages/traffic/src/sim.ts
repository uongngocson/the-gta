/**
 * Mô phỏng giao thông TP.HCM quanh người chơi (thuần TypeScript, không phụ thuộc Babylon → test headless).
 *
 * Thuật toán:
 *  - Tác nhân chạy dọc ĐOẠN đường của RoadNetwork theo chiều ±1, lệch sang PHẢI (luật Việt Nam): ô tô ở giữa nửa
 *    đường, xe máy sát lề (đặc trưng giao thông Sài Gòn), xe buýt/tải lệch như ô tô.
 *  - Bám xe: Intelligent Driver Model (Treiber 2000) với khoảng cách an toàn theo loại xe; xe phía trước tìm trong
 *    "làn" (đoạn, chiều, dải ngang ±1,2 m) và xuyên sang đoạn kế tiếp đã chọn sẵn.
 *  - Nút giao: chọn đoạn kế ưu tiên đi thẳng; nút ≥ 3 nhánh có "khoá" thời gian ngắn — xe khác nhường (giảm ùn).
 *  - Người chơi/NPC đứng trong làn phía trước = xe dừng (IDM với leader vận tốc 0).
 *  - Sinh trong vành [rMin, rMax] quanh người chơi, xoá ngoài rDespawn hoặc khi ô đường bị thu hồi.
 * Dữ liệu dạng mảng cố định (typed array), không cấp phát trong vòng lặp.
 */
import type { Clearance } from '@vn/world';
import { BIKE_CLASSES, CAR_CLASSES, SPEED, type RoadNetwork, type RoadSeg } from '@vn/world';

export const KIND_SCOOTER = 0, KIND_CAR = 1, KIND_BUS = 2, KIND_TRUCK = 3;
export interface VehicleType { kind: number; model: number; length: number; width: number }
export interface TrafficConfig { cap: number; rMin: number; rMax: number; rDespawn: number; density: number }
export interface Pedestrianish { x: number; z: number; r: number }

export const WHY_FREE = 0, WHY_LEADER = 1, WHY_NEXT = 2, WHY_YIELD = 3, WHY_OBSTACLE = 4;
const IDM = { a: [2.2, 1.6, .9, 1.1], b: 3.2, T: [.9, 1.4, 1.8, 1.7], s0: [1.2, 2.2, 3, 3] };

export class TrafficSim {
  readonly cap: number;
  count = 0;
  readonly seg: Int32Array; readonly gen: Int32Array; readonly dir: Int8Array; readonly s: Float32Array; readonly v: Float32Array; readonly v0: Float32Array;
  readonly kind: Uint8Array; readonly model: Uint16Array; readonly len: Float32Array; readonly lat: Float32Array; readonly next: Int32Array; readonly id: Uint32Array;
  /** chẩn đoán: lý do ràng buộc tốc độ (WHY_*) và số giây đứng yên liên tục — dùng cho QA/gỡ kẹt */
  readonly why: Uint8Array; readonly still: Float32Array;
  /** quãng đường tích luỹ (m) — góc lăn bánh xe */
  readonly odo: Float32Array;
  /** đường cong qua nút: làn sắp vào (nlat) và làn vừa rời (pseg/pdir/plat; pseg = −1 khi đã ra khỏi cung) */
  readonly nlat: Float32Array; readonly pseg: Int32Array; readonly pdir: Int8Array; readonly plat: Float32Array;
  /** đầu ra cho renderer (khung cục bộ) */
  readonly x: Float32Array; readonly y: Float32Array; readonly z: Float32Array; readonly yaw: Float32Array;
  private rng: () => number;
  private serial = 1;
  private nodeLock = new Map<number, { until: number; owner: number }>();
  private time = 0;
  private near: number[] = [];
  private buckets = new Map<number, number[]>();
  private tmp = { x: 0, z: 0 };
  /** người/NPC chặn đường (cập nhật bởi runtime mỗi frame) */
  obstacles: Pedestrianish[] = [];
  /** kiểm tra va chạm đoạn đường (null = không kiểm tra — test headless): đoạn xuyên khối nhà không được chạy vào */
  clearance: Clearance | null = null;
  /** camera (khung cục bộ): sinh/thu hồi xe NGOÀI tầm nhìn — không xuất hiện/biến mất trước mắt */
  view: { x: number; z: number; fx: number; fz: number } | null = null;
  /** tầm vẽ xe (khớp TrafficRenderer.drawDistance) */
  visibleRange = 400;
  inView(x: number, z: number, range = this.visibleRange): boolean {
    const v = this.view; if (!v) return false;
    const dx = x - v.x, dz = z - v.z, d = Math.hypot(dx, dz);
    if (d > range) return false;
    if (d < 12) return true;
    return (dx * v.fx + dz * v.fz) / d > .25;
  }
  /** đoạn thông (không xuyên nhà)? undefined = chưa có dữ liệu va chạm */
  private segClear(id: number): boolean | undefined {
    const cl = this.clearance; if (!cl) return true;
    const g = this.net.segs[id]!; if (g.bridge) return true; // cầu: mặt nước bên dưới không phải vật cản
    return cl.clear(`d:${id}:${g.gen}`, g.ax, g.az, g.bx, g.bz, g.y + .5, Math.min(1, g.halfWidth * .5), 1.5);
  }

  constructor(readonly net: RoadNetwork, readonly types: VehicleType[], readonly cfg: TrafficConfig, seed = 1234567) {
    const n = this.cap = cfg.cap;
    this.seg = new Int32Array(n); this.gen = new Int32Array(n); this.dir = new Int8Array(n); this.s = new Float32Array(n); this.v = new Float32Array(n); this.v0 = new Float32Array(n);
    this.kind = new Uint8Array(n); this.model = new Uint16Array(n); this.len = new Float32Array(n); this.lat = new Float32Array(n); this.next = new Int32Array(n); this.id = new Uint32Array(n);
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n); this.yaw = new Float32Array(n);
    this.why = new Uint8Array(n); this.still = new Float32Array(n); this.odo = new Float32Array(n);
    this.nlat = new Float32Array(n); this.pseg = new Int32Array(n); this.pdir = new Int8Array(n); this.plat = new Float32Array(n);
    let t = seed >>> 0; this.rng = () => { t = (t + 0x6d2b79f5) >>> 0; let r = Math.imul(t ^ (t >>> 15), t | 1); r ^= r + Math.imul(r ^ (r >>> 7), r | 61); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  }

  private allows(kind: number, s: RoadSeg, id = -1): boolean {
    return s.drivable && (kind === KIND_SCOOTER ? BIKE_CLASSES : CAR_CLASSES).has(s.cls) && (id < 0 || this.segClear(id) !== false);
  }
  private lateralFor(kind: number, s: RoadSeg): number {
    const hw = s.halfWidth;
    if (kind === KIND_SCOOTER) return Math.max(.8, hw - .9 - this.rng() * Math.min(1.6, hw * .35));
    return Math.max(1.1, Math.min(hw - 1.4, hw * .5));
  }
  /** chọn loại xe theo lớp đường: hẻm/đường nhỏ gần như toàn xe máy; trục chính có ô tô, buýt, tải */
  private pickType(s: RoadSeg): number {
    const big = CAR_CLASSES.has(s.cls) && s.halfWidth >= 3.2, main = /primary|secondary|trunk|motorway/.test(s.cls);
    const r = this.rng(), pScooter = !big ? 1 : main ? .62 : .78;
    const want = r < pScooter ? KIND_SCOOTER : r < pScooter + (main ? .3 : .2) ? KIND_CAR : r < .97 ? (main ? KIND_BUS : KIND_CAR) : KIND_TRUCK;
    let list = this.types.map((t, i) => [t, i] as const).filter(([t]) => t.kind === want);
    // thiếu loại mong muốn (vd. mẫu xe máy dựng lỗi): chọn đều trong các loại đang có — KHÔNG dồn về model 0
    if (!list.length) list = this.types.map((t, i) => [t, i] as const);
    return list[Math.floor(this.rng() * list.length)]?.[1] ?? 0;
  }

  update(dt: number, px: number, pz: number): void {
    dt = Math.min(dt, .1); this.time += dt;
    this.despawn(px, pz);
    this.spawn(px, pz);
    this.step(dt);
  }

  private despawn(px: number, pz: number): void {
    const { rDespawn } = this.cfg;
    for (let i = 0; i < this.count; i++) {
      const g = this.net.segs[this.seg[i]!];
      const d = Math.hypot(this.x[i]! - px, this.z[i]! - pz), seen = this.inView(this.x[i]!, this.z[i]!);
      // gỡ kẹt cuối cùng: xe đứng yên > 20 s được thu hồi — chỉ khi KHÔNG nằm trong tầm nhìn (không biến mất trước mắt)
      const jammed = this.still[i]! > 20 && !seen;
      // đoạn hoá ra xuyên khối nhà (dữ liệu va chạm vừa tới): thu hồi khi khuất mắt
      const walled = !seen && this.segClear(this.seg[i]!) === false;
      // mất dữ liệu đường (ô bị dỡ) thì buộc phải bỏ; ra xa thì chỉ bỏ khi khuất hoặc đã quá tầm vẽ
      if (!g || !g.alive || g.gen !== this.gen[i] || (d > rDespawn && (!seen || d > this.visibleRange)) || jammed || walled) { this.remove(i); i--; }
    }
  }
  private remove(i: number): void {
    const j = --this.count; if (i === j) return;
    for (const a of [this.seg, this.gen, this.dir, this.s, this.v, this.v0, this.kind, this.model, this.len, this.lat, this.next, this.id, this.x, this.y, this.z, this.yaw, this.why, this.still, this.odo, this.nlat, this.pseg, this.pdir, this.plat]) (a as Float32Array)[i] = (a as Float32Array)[j]!;
  }
  private spawn(px: number, pz: number): void {
    const { rMin, rMax, density } = this.cfg;
    const target = Math.min(this.cap, Math.round(this.cap * density));
    let attempts = 6;
    while (this.count < target && attempts-- > 0) {
      const a = this.rng() * Math.PI * 2, r = rMin + this.rng() * (rMax - rMin), cx = px + Math.cos(a) * r, cz = pz + Math.sin(a) * r;
      const near = this.net.near(cx, cz, 40, this.near);
      if (!near.length) continue;
      const id = near[Math.floor(this.rng() * near.length)]!, g = this.net.segs[id]!;
      if (!g.alive || !g.drivable || g.len < 8 || this.segClear(id) !== true) continue;
      const t = this.pickType(g), type = this.types[t]!;
      if (!this.allows(type.kind, g)) continue;
      const dir = this.rng() < .5 ? 1 : -1, s = 2 + this.rng() * (g.len - 4);
      const lat = this.lateralFor(type.kind, g);
      // không đè lên xe khác
      this.net.pointAt(id, dir > 0 ? s : g.len - s, dir > 0 ? lat : -lat, this.tmp);
      // không sinh trước mắt người chơi (trong nón nhìn và trong tầm vẽ)
      let clear = Math.hypot(this.tmp.x - px, this.tmp.z - pz) > rMin * .8 && !this.inView(this.tmp.x, this.tmp.z);
      for (let k = 0; k < this.count && clear; k++) if (Math.abs(this.x[k]! - this.tmp.x) + Math.abs(this.z[k]! - this.tmp.z) < 8) clear = false;
      if (!clear) continue;
      const i = this.count++;
      this.seg[i] = id; this.gen[i] = g.gen; this.dir[i] = dir; this.s[i] = s; this.kind[i] = type.kind; this.model[i] = t; this.len[i] = type.length; this.lat[i] = lat;
      this.v0[i] = (SPEED[g.cls] ?? 7) * (type.kind === KIND_SCOOTER ? .85 + this.rng() * .3 : type.kind === KIND_CAR ? .9 + this.rng() * .2 : .8);
      this.v[i] = this.v0[i]! * .6; this.next[i] = -1; this.id[i] = this.serial++; this.why[i] = WHY_FREE; this.still[i] = 0; this.odo[i] = this.rng() * 10; this.pseg[i] = -1;
      this.place(i);
    }
  }
  /** nút cuối theo chiều chạy */
  private endNode(i: number): number { const g = this.net.segs[this.seg[i]!]!; return this.dir[i]! > 0 ? g.nodeB : g.nodeA; }

  private step(dt: number): void {
    // xếp xe theo làn (đoạn × chiều) để tìm xe phía trước — O(n log n) mỗi frame với n ≤ vài trăm
    if (this.buckets.size > 4096) this.buckets.clear(); // đi xa: bỏ làn cũ, tránh map phình mãi
    this.buckets.forEach(l => (l.length = 0));
    for (let i = 0; i < this.count; i++) {
      const k = this.seg[i]! * 2 + (this.dir[i]! > 0 ? 1 : 0);
      let l = this.buckets.get(k); if (!l) this.buckets.set(k, (l = [])); l.push(i);
    }
    this.buckets.forEach(l => l.sort((a, b) => this.s[a]! - this.s[b]!));
    for (let i = 0; i < this.count; i++) {
      const g = this.net.segs[this.seg[i]!]!, kind = this.kind[i]!;
      if (this.next[i]! < 0) {
        const nx = this.net.next(this.seg[i]!, this.endNode(i), this.rng(), (s, id) => this.allows(kind, s, id));
        this.next[i] = nx; this.nlat[i] = nx === this.seg[i] ? this.lat[i]! : this.lateralFor(kind, this.net.segs[nx]!);
      }
      // khoảng cách tới xe trước cùng làn
      let gap = 1e9, vl = 0, why = WHY_FREE;
      const lane = this.buckets.get(this.seg[i]! * 2 + (this.dir[i]! > 0 ? 1 : 0))!, me = lane.indexOf(i);
      for (let k = me + 1; k < lane.length; k++) {
        const j = lane[k]!; if (Math.abs(this.lat[j]! - this.lat[i]!) > 1.3 && (kind === KIND_SCOOTER || this.kind[j] === KIND_SCOOTER)) continue; // xe máy lách song song
        gap = this.s[j]! - this.s[i]! - (this.len[i]! + this.len[j]!) / 2; vl = this.v[j]!; why = WHY_LEADER; break;
      }
      const remain = g.len - this.s[i]!;
      if (gap > remain) {
        // nhìn sang đoạn kế: xe đầu làn của đoạn đó (đi ra từ cùng nút)
        const nx = this.next[i]!, ng = this.net.segs[nx];
        let exitClear = true;
        if (ng && nx !== this.seg[i]) {
          const node = this.endNode(i), ndir = ng.nodeA === node ? 1 : 0, l2 = this.buckets.get(nx * 2 + ndir);
          if (l2?.length) {
            const j = l2[0]!, g2 = remain + this.s[j]! - (this.len[i]! + this.len[j]!) / 2;
            if (g2 < gap) { gap = g2; vl = this.v[j]!; why = WHY_NEXT; }
            // "không chặn hộp": lối ra phải còn chỗ cho cả thân xe + khoảng an toàn thì mới được giành nút
            exitClear = this.s[j]! - this.len[j]! / 2 > this.len[i]! + IDM.s0[kind]! || this.v[j]! > 1.5;
          }
        }
        // nút giao bận: nhường. Chỉ xe có lối ra trống mới giữ quyền qua nút ⇒ xe đang chờ lối ra không khoá người khác
        // (vòng chờ lẫn nhau — N2N 29/11: 12 xe đứng yên ở nút 3–4 nhánh). Chờ nhường quá 8 s thì đi chậm qua.
        const node = this.endNode(i), deg = this.net.nodes[node]?.segs.length ?? 0;
        if (deg >= 3 && remain < 9) {
          const lock = this.nodeLock.get(node);
          if (lock && lock.until > this.time && lock.owner !== this.id[i] && this.still[i]! < 8) { if (remain - 1.5 < gap) { gap = remain - 1.5; vl = 0; why = WHY_YIELD; } }
          else if (remain < 4 && exitClear) this.nodeLock.set(node, { until: this.time + (kind === KIND_SCOOTER ? .5 : 1.4), owner: this.id[i]! });
          else if (lock && lock.owner === this.id[i] && !exitClear) lock.until = 0; // nhả quyền khi lối ra tắc
        }
      }
      // người chơi / NPC trước mũi xe
      const hx = this.net.segs[this.seg[i]!]!, fx = this.dir[i]! > 0 ? hx.ux : -hx.ux, fz = this.dir[i]! > 0 ? hx.uz : -hx.uz;
      for (const o of this.obstacles) {
        const dx = o.x - this.x[i]!, dz = o.z - this.z[i]!, ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
        if (ahead > 0 && ahead < 25 && side < o.r + (kind === KIND_SCOOTER ? .45 : kind === KIND_CAR ? 1 : 1.35)) { const d = ahead - this.len[i]! / 2 - o.r; if (d < gap) { gap = d; vl = 0; why = WHY_OBSTACLE; } }
      }
      // IDM
      const v = this.v[i]!, v0 = deg3Slow(this.v0[i]!, remain, this.net.nodes[this.endNode(i)]?.segs.length ?? 0);
      const a = IDM.a[kind]!, T = IDM.T[kind]!, s0 = IDM.s0[kind]!;
      const sStar = s0 + Math.max(0, v * T + v * (v - vl) / (2 * Math.sqrt(a * IDM.b)));
      let acc = a * (1 - (v / Math.max(.1, v0)) ** 4 - (gap < 1e8 ? (sStar / Math.max(.1, gap)) ** 2 : 0));
      acc = Math.max(-9, acc);
      this.v[i] = Math.max(0, v + acc * dt);
      this.odo[i] = (this.odo[i]! + this.v[i]! * dt) % 10000;
      this.why[i] = why; this.still[i] = this.v[i]! < .05 ? this.still[i]! + dt : 0;
      this.s[i] = this.s[i]! + this.v[i]! * dt;
      // sang đoạn kế
      if (this.s[i]! >= g.len) {
        const node = this.endNode(i), nx = this.next[i]!, ng = this.net.segs[nx]!;
        const over = this.s[i]! - g.len;
        // nhớ làn vừa rời để vẽ nửa sau của cung qua nút
        this.pseg[i] = this.seg[i]!; this.pdir[i] = this.dir[i]!; this.plat[i] = this.lat[i]!;
        if (nx === this.seg[i]) this.dir[i] = (-this.dir[i]!) as 1 | -1; // quay đầu ở ngõ cụt (vẽ bằng cung chữ U)
        else { this.seg[i] = nx; this.gen[i] = ng.gen; this.dir[i] = ng.nodeA === node ? 1 : -1; this.v0[i] = (SPEED[ng.cls] ?? 7) * (kind === KIND_SCOOTER ? .95 : .95); }
        this.lat[i] = this.nlat[i]!;
        this.s[i] = Math.min(over, Math.max(0, ng.len - .1)); this.next[i] = -1;
      }
      this.place(i);
    }
  }
  /** điểm trên làn (đoạn id, chiều dir, lệch lat) cách đầu làn s mét */
  private lane(id: number, dir: number, lat: number, s: number, out: { x: number; z: number }): void {
    const g = this.net.segs[id]!; this.net.pointAt(id, dir > 0 ? s : g.len - s, dir > 0 ? lat : -lat, out);
  }
  /** nửa độ dài cung qua nút: ngắn hơn ở đoạn ngắn, xe máy cua gắt hơn */
  private turnHalf(kind: number, la: number, lb: number, latA: number, latB: number): number {
    // phải vượt độ lệch làn (làn sát lề đường lớn lệch tới ~6 m) nếu không đường cong tự cắt ⇒ xe quay ngoắt
    return Math.min(Math.max(kind === KIND_SCOOTER ? 4 : 6.5, Math.max(Math.abs(latA), Math.abs(latB)) + 3), la * .45, lb * .45);
  }
  private readonly P0 = { x: 0, z: 0 }; private readonly P1 = { x: 0, z: 0 }; private readonly P2 = { x: 0, z: 0 }; private readonly Q = { x: 0, z: 0 };
  /**
   * Đặt xe: đi thẳng theo làn; trong ±d quanh nút thì đi theo Bezier bậc 2 nối làn vào → làn ra (điểm điều khiển = giữa
   * hai đầu làn tại nút) ⇒ vị trí & hướng liên tục, vào cua mượt như lái thật; quay đầu ngõ cụt thành cung chữ U.
   */
  private place(i: number): void {
    const id = this.seg[i]!, g = this.net.segs[id]!, d = this.dir[i]!, s = this.s[i]!, lat = this.lat[i]!, kind = this.kind[i]!;
    let a = -1, ad = 0, alat = 0, b = -1, bd = 0, blat = 0, t = -1, h = 0;
    const nx = this.next[i]!, remain = g.len - s;
    if (nx >= 0 && this.net.segs[nx]?.alive) {
      const ng = this.net.segs[nx]!; h = this.turnHalf(kind, g.len, ng.len, lat, this.nlat[i]!);
      if (remain < h) { a = id; ad = d; alat = lat; b = nx; bd = nx === id ? -d : (ng.nodeA === this.endNode(i) ? 1 : -1); blat = this.nlat[i]!; t = (h - remain) / (2 * h); }
    }
    if (t < 0 && this.pseg[i]! >= 0) {
      const pg = this.net.segs[this.pseg[i]!];
      if (pg?.alive) { h = this.turnHalf(kind, pg.len, g.len, this.plat[i]!, lat); if (s < h) { a = this.pseg[i]!; ad = this.pdir[i]!; alat = this.plat[i]!; b = id; bd = d; blat = lat; t = (h + s) / (2 * h); } }
      if (t < 0) this.pseg[i] = -1;
    }
    if (t >= 0) {
      // Bezier bậc 3: P0 (làn vào, cách nút h) → P3 (làn ra, cách nút h); điểm điều khiển dọc HƯỚNG làn ⇒ tiếp tuyến
      // liên tục ở hai đầu (không bẻ lái tức thời); quay đầu: hai điểm điều khiển cùng phía ⇒ cung chữ U
      const ga = this.net.segs[a]!, gb = this.net.segs[b]!, P0 = this.P0, P1 = this.P1, P2 = this.P2, Q = this.Q;
      this.lane(a, ad, alat, ga.len - h, P0); this.lane(b, bd, blat, h, Q);
      const ix = ad > 0 ? ga.ux : -ga.ux, iz = ad > 0 ? ga.uz : -ga.uz, ox = bd > 0 ? gb.ux : -gb.ux, oz = bd > 0 ? gb.uz : -gb.uz, k = h * .55;
      P1.x = P0.x + ix * k; P1.z = P0.z + iz * k; P2.x = Q.x - ox * k; P2.z = Q.z - oz * k;
      const u = 1 - t, b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
      this.x[i] = b0 * P0.x + b1 * P1.x + b2 * P2.x + b3 * Q.x; this.z[i] = b0 * P0.z + b1 * P1.z + b2 * P2.z + b3 * Q.z;
      const tx = u * u * (P1.x - P0.x) + 2 * u * t * (P2.x - P1.x) + t * t * (Q.x - P2.x), tz = u * u * (P1.z - P0.z) + 2 * u * t * (P2.z - P1.z) + t * t * (Q.z - P2.z);
      if (tx * tx + tz * tz > 1e-8) this.yaw[i] = Math.atan2(tx, tz);
      this.y[i] = ga.y + (gb.y - ga.y) * t;
      return;
    }
    this.lane(id, d, lat, s, this.Q);
    this.x[i] = this.Q.x; this.z[i] = this.Q.z; this.y[i] = g.y;
    this.yaw[i] = Math.atan2(d > 0 ? g.ux : -g.ux, d > 0 ? g.uz : -g.uz);
  }
  /** vật cản cho người chơi: hình tròn theo trục xe (xe dài = 2–4 vòng tròn) */
  blocked(x: number, z: number, r: number): boolean {
    for (let i = 0; i < this.count; i++) {
      const dx = x - this.x[i]!, dz = z - this.z[i]!; if (dx * dx + dz * dz > 100) continue;
      const fx = Math.sin(this.yaw[i]!), fz = Math.cos(this.yaw[i]!), along = Math.max(-this.len[i]! / 2, Math.min(this.len[i]! / 2, dx * fx + dz * fz));
      const w = this.kind[i] === KIND_SCOOTER ? .4 : this.kind[i] === KIND_CAR ? .95 : 1.3;
      if (Math.hypot(dx - fx * along, dz - fz * along) < w + r) return true;
    }
    return false;
  }
}
/** gần nút giao nhiều nhánh: giảm tốc mong muốn (rẽ/quan sát) */
function deg3Slow(v0: number, remain: number, deg: number): number { return deg >= 3 && remain < 14 ? Math.min(v0, 3 + remain * .45) : v0; }
