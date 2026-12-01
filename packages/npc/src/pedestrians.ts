/**
 * Người đi bộ quanh người chơi trên toàn TP.HCM (thuần TS, test headless):
 *  - Đường đi = vỉa hè hai bên mỗi đoạn đường của RoadNetwork, đường dạo (pedestrian/footway/living_street) và lối đi
 *    riêng của các khu chi tiết (hẻm Q4…). MỖI tuyến được kiểm tra va chạm thật (Clearance: XCOL + khu chi tiết) và cắt
 *    thành các khoảng thông ⇒ không đi xuyên nhà (N2N 29/11: 11/25 NPC trong khối nhà ở xóm Kênh Tẻ).
 *  - Nối tuyến: đầu mút ≤ 1,2 m nối thẳng; xa hơn (≤ 14 m, vd. qua đường ở nút giao) thì thêm ĐOẠN NỐI thật (cũng kiểm
 *    tra va chạm) ⇒ người đi bộ băng qua liên tục, không "nhảy" vị trí như trước (nối tới 7 m rồi dịch chuyển tức thời).
 *  - Sinh/thu hồi theo tầm nhìn camera (`view`): không xuất hiện/biến mất trước mắt người chơi.
 *  - Độ cao theo mặt vẽ thật (`ground`) ⇒ chân không lún xuống mặt đường.
 *  - Né người chơi (chậm lại, dạt ngang, không dừng hẳn); watchdog chống đứng đơ.
 */
import { SPEED, type Clearance, type RoadNetwork } from '@vn/world';

export interface WalkLine { ax: number; az: number; bx: number; bz: number; y: number; len: number; links: [number[], number[]]; cross?: boolean }
export interface PathSeg { ax: number; az: number; bx: number; bz: number; y: number }
export interface Pedestrian {
  key: string; line: number; s: number; dir: 1 | -1; speed: number; state: 'walk' | 'idle' | 'talk'; timer: number;
  x: number; y: number; z: number; yaw: number; model: number; lateral: number; vx: number; vz: number; alive: boolean;
  /** watchdog chống kẹt: điểm neo và số giây chưa rời khỏi 1 m quanh neo khi đang đi */
  ax?: number; az?: number; stuckT?: number;
  /** lượng dạt ngang đang né người khác (làm mượt) */
  dodgeLat?: number;
}
export interface PedConfig { cap: number; rMin: number; rMax: number; rDespawn: number }
export interface PedView { x: number; z: number; fx: number; fz: number }

const PED_CLASSES = new Set(['pedestrian', 'footway', 'living_street', 'path']);

export class PedestrianSim {
  readonly peds: Pedestrian[] = [];
  lines: WalkLine[] = [];
  extra: PathSeg[] = [];
  /** kiểm tra va chạm tuyến (null = không kiểm tra — test headless) */
  clearance: Clearance | null = null;
  /** camera hiện tại (khung cục bộ) cho sinh/thu hồi ngoài tầm nhìn */
  view: PedView | null = null;
  /** độ cao mặt đất vẽ tại (x, z) (null = dùng độ cao tuyến) */
  ground: ((x: number, z: number, y: number) => number | null) | null = null;
  /** điểm (x, z) bị khối đặc chiếm? — chặn phần dạt ngang đâm vào tường hẻm hẹp (tuyến chỉ được kiểm tra ở tim) */
  solid: ((x: number, z: number, y: number) => boolean) | null = null;
  /** tầm người đi bộ còn được VẼ — trong tầm này và trong nón nhìn thì không sinh/thu hồi */
  visibleRange = 200;
  private builtVersion = -1; private builtClear = -1; private builtX = 1e9; private builtZ = 1e9; private builtAt = -1e9;
  private clock = 0; private frame = 0;
  private near: number[] = [];
  private rng: () => number;
  private serial = 0;
  constructor(readonly net: RoadNetwork, readonly cfg: PedConfig, readonly models: number, seed = 777) {
    let t = seed >>> 0; this.rng = () => { t = (t + 0x6d2b79f5) >>> 0; let r = Math.imul(t ^ (t >>> 15), t | 1); r ^= r + Math.imul(r ^ (r >>> 7), r | 61); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  }
  /** (x, z) trong nón nhìn của camera (±70°) và trong tầm `range`? */
  inView(x: number, z: number, range = this.visibleRange): boolean {
    const v = this.view; if (!v) return false;
    const dx = x - v.x, dz = z - v.z, d = Math.hypot(dx, dz);
    if (d > range) return false;
    if (d < 4) return true;
    return (dx * v.fx + dz * v.fz) / d > .34;
  }

  /** dựng lại lối đi khi mạng đường đổi, có kết quả va chạm mới, hoặc người chơi đi xa khỏi vùng đã dựng */
  private rebuild(px: number, pz: number): void {
    const cl = this.clearance, moved = Math.hypot(px - this.builtX, pz - this.builtZ);
    const stale = this.builtVersion !== this.net.version || moved > 40 || (cl !== null && cl.version !== this.builtClear && this.clock - this.builtAt > 1);
    if (!stale) return;
    this.builtVersion = this.net.version; this.builtClear = cl?.version ?? -1; this.builtX = px; this.builtZ = pz; this.builtAt = this.clock;
    const lines: WalkLine[] = [], R = this.cfg.rDespawn + 60;
    // cắt tuyến theo khoảng thông; chưa có dữ liệu va chạm ⇒ tạm bỏ (sẽ dựng lại khi có)
    const add = (key: string, ax: number, az: number, bx: number, bz: number, y: number) => {
      const len = Math.hypot(bx - ax, bz - az); if (len <= 1.5) return;
      if (!cl) { lines.push({ ax, az, bx, bz, y, len, links: [[], []] }); return; }
      const runs = cl.runs(key, ax, az, bx, bz, y + .3, .25); if (!runs) return;
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      for (let k = 0; k < runs.length; k += 2) {
        const s0 = runs[k]!, s1 = runs[k + 1]!; if (s1 - s0 < 2) continue;
        lines.push({ ax: ax + ux * s0, az: az + uz * s0, bx: ax + ux * s1, bz: az + uz * s1, y, len: s1 - s0, links: [[], []] });
      }
    };
    for (const id of this.net.near(px, pz, R, this.near)) {
      const g = this.net.segs[id]!; if (!g.alive) continue;
      if (PED_CLASSES.has(g.cls)) { add(`p:${id}:${g.gen}`, g.ax, g.az, g.bx, g.bz, g.y); continue; }
      if (g.sidewalk < .8 || g.bridge) continue;
      const off = g.halfWidth + g.sidewalk * .5;
      // lùi hai đầu khỏi lòng đường cắt ngang (đường không thẳng hàng tại nút) — góc phố được nối bằng đoạn qua đường
      const t0 = this.trim(g.nodeA, id, g.ux, g.uz), t1 = this.trim(g.nodeB, id, -g.ux, -g.uz);
      if (g.len - t0 - t1 < 2) continue;
      const ax = g.ax + g.ux * t0, az = g.az + g.uz * t0, bx = g.bx - g.ux * t1, bz = g.bz - g.uz * t1;
      for (const side of [1, -1]) add(`w:${id}:${g.gen}:${side}:${t0.toFixed(1)}:${t1.toFixed(1)}`, ax + g.uz * off * side, az - g.ux * off * side, bx + g.uz * off * side, bz - g.ux * off * side, g.sidewalkY);
    }
    this.extra.forEach((e, k) => { if (Math.hypot((e.ax + e.bx) / 2 - px, (e.az + e.bz) / 2 - pz) < R) add(`x:${k}`, e.ax, e.az, e.bx, e.bz, e.y); });
    this.link(lines, cl);
    const old = this.lines;
    this.lines = lines;
    for (const p of this.peds) this.reattach(p, old);
  }
  /** nối đầu mút: ≤ 1,2 m nối thẳng; ≤ 14 m thêm đoạn nối (qua đường) nếu thông — tối đa 2 đoạn nối mỗi đầu */
  private link(lines: WalkLine[], cl: Clearance | null): void {
    const base = lines.length, grid = new Map<number, number[]>();
    const cell = (x: number, z: number) => Math.floor(x / 8) * 73856093 ^ Math.floor(z / 8) * 19349663;
    const ex = (c: number) => { const l = lines[c >> 1]!; return c & 1 ? l.bx : l.ax; }, ez = (c: number) => { const l = lines[c >> 1]!; return c & 1 ? l.bz : l.az; };
    for (let c = 0; c < base * 2; c++) { const k = cell(ex(c), ez(c)), a = grid.get(k); if (a) a.push(c); else grid.set(k, [c]); }
    const made = new Set<number>(), cand: [number, number][] = [];
    for (let me = 0; me < base * 2; me++) {
      const i = me >> 1, x = ex(me), z = ez(me); cand.length = 0;
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (const o of grid.get(cell(x + dx * 8, z + dz * 8)) ?? []) {
        if (o >> 1 === i) continue; const d = Math.hypot(ex(o) - x, ez(o) - z); if (d <= 14) cand.push([o, d]);
      }
      cand.sort((a, b) => a[1] - b[1]);
      let connectors = 0;
      for (const [o, d] of cand) {
        if (d <= 1.2) { lines[i]!.links[me & 1]!.push(o); continue; }
        if (connectors >= 2) continue;
        const pair = Math.min(me, o) * 1048576 + Math.max(me, o); if (made.has(pair)) { connectors++; continue; }
        const ox = ex(o), oz = ez(o), y = lines[i]!.y, oy = lines[o >> 1]!.y;
        const key = `c:${Math.round(x * 2)}:${Math.round(z * 2)}:${Math.round(ox * 2)}:${Math.round(oz * 2)}`;
        if (cl && cl.clear(key, x, z, ox, oz, Math.max(y, oy) + .3, .25, .8) !== true) continue; // không có Clearance (test) ⇒ coi như thông
        made.add(pair); connectors++;
        const c = lines.length;
        lines.push({ ax: x, az: z, bx: ox, bz: oz, y: (y + oy) / 2, len: d, links: [[me], [o]], cross: true });
        lines[i]!.links[me & 1]!.push(c * 2); lines[o >> 1]!.links[o & 1]!.push(c * 2 + 1);
      }
    }
  }
  /** khoảng lùi đầu tuyến vỉa hè tại nút: bề rộng lớn nhất của các đường KHÔNG thẳng hàng gặp tại nút (ux,uz = hướng rời nút) */
  private trim(node: number, self: number, ux: number, uz: number): number {
    const n = this.net.nodes[node]; if (!n) return 0;
    let t = 0;
    for (const o of n.segs) {
      if (o === self) continue; const g = this.net.segs[o]; if (!g?.alive) continue;
      const ox = g.nodeA === node ? g.ux : -g.ux, oz = g.nodeA === node ? g.uz : -g.uz;
      const c = ux * ox + uz * oz; if (c < -.9) continue; // nối thẳng hàng
      const sinA = Math.sqrt(Math.max(.05, 1 - c * c));
      t = Math.max(t, Math.min(25, (g.halfWidth + g.sidewalk) / sinA));
    }
    return t;
  }
  private reattach(p: Pedestrian, old: WalkLine[]): void {
    let best = -1, bd = 1.5, bs = 0;
    this.lines.forEach((l, i) => {
      const t = Math.max(0, Math.min(l.len, ((p.x - l.ax) * (l.bx - l.ax) + (p.z - l.az) * (l.bz - l.az)) / l.len));
      const qx = l.ax + (l.bx - l.ax) * t / l.len, qz = l.az + (l.bz - l.az) * t / l.len, d = Math.hypot(qx - p.x, qz - p.z);
      if (d < bd) { bd = d; best = i; bs = t; }
    });
    if (best >= 0) { p.line = best; p.s = p.dir > 0 ? bs : this.lines[best]!.len - bs; return; }
    // tuyến cũ không còn: đang trong tầm nhìn thì giữ tuyến cũ (không nối ⇒ tới đầu thì quay lại), ngoài tầm thì thu hồi
    const ol = old[p.line];
    if (ol && this.inView(p.x, p.z)) { p.line = this.lines.length; this.lines.push({ ...ol, links: [[], []] }); }
    else p.alive = false;
  }

  update(dt: number, px: number, pz: number, playerR = .35): void {
    dt = Math.min(dt, .1); this.clock += dt; this.frame++;
    this.rebuild(px, pz);
    const { rMin, rMax, rDespawn, cap } = this.cfg;
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i]!, d = Math.hypot(p.x - px, p.z - pz);
      // thu hồi ngoài tầm nhìn; đang nhìn thấy thì chỉ khi đã quá tầm vẽ
      if (!p.alive || (d > rDespawn && (!this.inView(p.x, p.z) || d > this.visibleRange))) { p.alive = false; this.peds.splice(i, 1); } // trong tầm nhìn: chỉ khi đã quá tầm vẽ (≈ 8 px)
    }
    let tries = 8;
    while (this.peds.length < cap && this.lines.length && tries-- > 0) {
      const li = Math.floor(this.rng() * this.lines.length), l = this.lines[li]!; if (l.cross) continue;
      const s = this.rng() * l.len, x = l.ax + (l.bx - l.ax) * s / l.len, z = l.az + (l.bz - l.az) * s / l.len, d = Math.hypot(x - px, z - pz);
      if (d < rMin || d > rMax || this.inView(x, z)) continue; // không sinh trước mắt người chơi
      const dir = this.rng() < .5 ? 1 : -1;
      this.peds.push({ key: `ped:${Math.round(x)}:${Math.round(z)}:${this.serial++}`, line: li, s: dir > 0 ? s : l.len - s, dir, speed: 1.05 + this.rng() * .45, state: 'walk', timer: 4 + this.rng() * 20,
        x, y: this.ground?.(x, z, l.y) ?? l.y, z, yaw: Math.atan2((l.bx - l.ax) * dir, (l.bz - l.az) * dir), model: Math.floor(this.rng() * this.models), lateral: .2 + this.rng() * .5, vx: 0, vz: 0, alive: true });
    }
    this.avoid();
    for (let i = 0; i < this.peds.length; i++) this.stepPed(this.peds[i]!, dt, px, pz, i);
  }
  /**
   * Tránh va chạm cục bộ giữa người đi bộ (O(n²), n ≤ 64 ⇒ ~4k phép thử, < 0,05 ms): người phía trước cùng chiều và
   * chậm hơn trong 1,6 m ⇒ đi theo tốc độ người đó; người ngược chiều/chắn ngang trong 0,9 m ⇒ dạt thêm sang phải.
   * Kết hợp quy tắc đi bên phải (lateral > 0 theo hướng đi) ⇒ hai dòng người ngược chiều không xuyên qua nhau.
   */
  private readonly follow = new Float32Array(256); private readonly dodge = new Float32Array(256);
  private avoid(): void {
    const ps = this.peds, n = Math.min(ps.length, 256);
    for (let i = 0; i < n; i++) { this.follow[i] = 1e9; this.dodge[i] = 0; }
    for (let i = 0; i < n; i++) {
      const a = ps[i]!; if (a.state !== 'walk') continue;
      const va = Math.hypot(a.vx, a.vz); if (va < .1) continue;
      const fx = a.vx / va, fz = a.vz / va;
      for (let j = 0; j < n; j++) {
        if (j === i) continue; const b = ps[j]!, dx = b.x - a.x, dz = b.z - a.z;
        if (dx * dx + dz * dz > 2.6) continue;
        const ahead = dx * fx + dz * fz, side = dx * fz - dz * fx; // side > 0: b ở bên phải a
        if (ahead <= 0 || ahead > 1.6) continue;
        const vb = (b.vx * fx + b.vz * fz);
        if (Math.abs(side) < .55 && vb > .2) this.follow[i] = Math.min(this.follow[i]!, Math.max(.3, vb)); // đi sau
        else if (Math.abs(side) < .9 && vb <= .2) this.dodge[i] = Math.max(this.dodge[i]!, (.9 - Math.abs(side)) * (side > 0 ? -1 : 1) + (side > 0 ? 0 : .3)); // né
      }
    }
  }
  private stepPed(p: Pedestrian, dt: number, px: number, pz: number, idx: number): void {
    const l = this.lines[p.line]; if (!l) { p.alive = false; return; }
    p.timer -= dt;
    if (p.state === 'talk') { p.vx = p.vz = 0; p.yaw = Math.atan2(px - p.x, pz - p.z); return; }
    if (p.state === 'idle') { p.vx = p.vz = 0; if (p.timer <= 0) { p.state = 'walk'; p.timer = 8 + this.rng() * 25; } return; }
    if (p.timer <= 0) { if (!l.cross) { p.state = 'idle'; p.timer = 2 + this.rng() * 6; return; } p.timer = 1; } // không đứng giữa lòng đường
    // watchdog: đang "đi" mà quanh quẩn trong 1 m quá 6 s ⇒ quay đầu; ngoài tầm nhìn thì thu hồi (sinh lại nơi khác)
    if (p.ax === undefined || (p.x - p.ax) ** 2 + (p.z - p.az!) ** 2 > 1) { p.ax = p.x; p.az = p.z; p.stuckT = 0; }
    else if ((p.stuckT = (p.stuckT ?? 0) + dt) > 6) {
      if (!this.inView(p.x, p.z)) { p.alive = false; return; }
      p.dir = (-p.dir) as 1 | -1; p.s = Math.max(0, l.len - p.s); p.stuckT = 0;
    }
    // né người chơi: chỉ khi người chơi ở PHÍA TRƯỚC — chậm lại (không dừng hẳn) và dạt sang bên tới 1,2 m để vòng qua
    const dxp = px - p.x, dzp = pz - p.z, dp = Math.hypot(dxp, dzp);
    const f0x = (l.bx - l.ax) / l.len * p.dir, f0z = (l.bz - l.az) / l.len * p.dir;
    let speed = p.speed * (l.cross ? 1.15 : 1); // qua đường đi nhanh hơn chút
    if (dp < 3 && dxp * f0x + dzp * f0z > 0) speed *= Math.max(.35, Math.min(1, (dp - .5) / 1.7));
    if (idx < 256 && this.follow[idx]! < speed) speed += (this.follow[idx]! - speed) * Math.min(1, dt * 4);
    p.s += speed * dt;
    if (p.s >= l.len) {
      const opts = l.links[p.dir > 0 ? 1 : 0];
      if (opts.length) {
        const pick = opts[Math.floor(this.rng() * opts.length)]!, j = pick >> 1, e2 = pick & 1;
        p.line = j; p.dir = e2 === 0 ? 1 : -1; p.s = Math.min(p.s - l.len, this.lines[j]!.len);
      } else { p.dir = (-p.dir) as 1 | -1; p.s = 0; }
    }
    const L = this.lines[p.line]!, along = p.dir > 0 ? p.s : L.len - p.s;
    const ux = (L.bx - L.ax) / L.len, uz = (L.bz - L.az) / L.len, fx = ux * p.dir, fz = uz * p.dir;
    // dạt ngang: đoạn qua đường đi thẳng giữa vạch; tuyến thường dạt theo `lateral` (vào dần ở hai đầu ⇒ khớp đoạn nối)
    const edge = Math.min(1, Math.min(along, L.len - along) / 1.5);
    // né người khác: làm mượt lượng dạt (không giật ngang)
    p.dodgeLat = (p.dodgeLat ?? 0) + ((idx < 256 ? this.dodge[idx]! : 0) - (p.dodgeLat ?? 0)) * Math.min(1, dt * 3);
    let lat = (L.cross ? 0 : p.lateral * edge) + p.dodgeLat;
    if (dp < 3) lat += Math.sign((dxp * fz - dzp * fx) || 1) * -1.2 * (1 - dp / 3); // dạt sang phía ngược người chơi
    let nx = L.ax + ux * along + fz * lat, nz = L.az + uz * along - fx * lat;
    if (lat !== 0 && this.solid?.(nx, nz, L.y)) { nx = L.ax + ux * along; nz = L.az + uz * along; p.lateral *= .5; } // tường sát: về tim tuyến
    p.vx = (nx - p.x) / Math.max(dt, 1e-3); p.vz = (nz - p.z) / Math.max(dt, 1e-3);
    p.x = nx; p.z = nz;
    // độ cao theo mặt vẽ thật (lấy mẫu so le mỗi 3 frame) — không lún xuống mặt đường / lơ lửng
    if (!this.ground) p.y = L.y;
    else if ((this.frame + idx) % 3 === 0) p.y = this.ground(nx, nz, L.y) ?? L.y;
    const targetYaw = Math.atan2(fx, fz), d = Math.atan2(Math.sin(targetYaw - p.yaw), Math.cos(targetYaw - p.yaw));
    p.yaw += d * Math.min(1, dt * 6);
  }
  /** người gần nhất phía trước người chơi trong tầm (cho tương tác E) */
  nearest(x: number, z: number, r: number, yaw?: number): Pedestrian | null {
    let best: Pedestrian | null = null, bd = r;
    for (const p of this.peds) {
      const d = Math.hypot(p.x - x, p.z - z); if (d >= bd) continue;
      if (yaw !== undefined && d > .8 && (Math.sin(yaw) * (p.x - x) + Math.cos(yaw) * (p.z - z)) / d < .2) continue;
      best = p; bd = d;
    }
    return best;
  }
  /** chặn khi bước đi làm GẦN HƠN một người đang ở sát; bước ra xa luôn được phép (chống kẹt) */
  blockedMove(fx: number, fz: number, tx: number, tz: number, r: number): boolean {
    const rr = (r + .28) ** 2;
    for (const p of this.peds) {
      const dTo = (p.x - tx) ** 2 + (p.z - tz) ** 2; if (dTo >= rr) continue;
      if (dTo < (p.x - fx) ** 2 + (p.z - fz) ** 2) return true;
    }
    return false;
  }
  blocked(x: number, z: number, r: number): boolean { for (const p of this.peds) if ((p.x - x) ** 2 + (p.z - z) ** 2 < (r + .28) ** 2) return true; return false; }
  obstacles(out: { x: number; z: number; r: number }[]): void { out.length = 0; for (const p of this.peds) out.push({ x: p.x, z: p.z, r: .35 }); }
}
void SPEED;
