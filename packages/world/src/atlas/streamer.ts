/**
 * Streamer OGC 3D Tiles (quadtree HLOD) của atlas TP.HCM. Port từ shipper (src/drone/map/streamer.ts), giữ các bảo đảm
 * đã được đo/kiểm trên production:
 * - chọn tile theo sai số màn hình (SSE) + frustum; manifest phân trang (pages/r.x.y.json) do server cắt từ tileset.json;
 * - backpressure riêng cho fetch / decode (Web Worker) / GPU upload; tối đa 4 request đồng thời;
 * - tile cha giữ hiển thị tới khi đủ con; preload mặt đất quanh người chơi theo mọi hướng (ground focus);
 * - LRU theo byte; floating origin bằng setOrigin (không dựng lại tile).
 * Khác bản gốc: bỏ phụ thuộc gói đường của game shipper; SSE/ngân sách lấy từ tier chất lượng.
 */
import { Frustum, Plane, type Mesh, type Scene } from '@babylonjs/core';
import { AtlasMaterials, AtlasTileBuild, type AtlasTileHandle } from './materials';
import { AtlasDecoder } from './decoder';
import type { PreparedAtlas } from './prepare';
import type { BuildingMasks } from './buildingMask';

export interface TileDescriptor { boundingVolume: { box: number[] }; geometricError: number; content?: { uri: string }; children?: TileDescriptor[]; childrenPage?: string }
interface Tile {
  d: TileDescriptor; children: Tile[]; pageState: 'none' | 'loading' | 'done';
  state: 'none' | 'loading' | 'fetched' | 'decoding' | 'prepared' | 'ready' | 'failed'; data: ArrayBuffer | null;
  handle: AtlasTileHandle | null; seen: number; required: number; used: number; retry: number; bytes: number;
}
const tile = (d: TileDescriptor): Tile => ({ d, children: (d.children ?? []).map(tile), pageState: d.childrenPage ? 'none' : 'done',
  state: d.content ? 'none' : 'ready', data: null, handle: null, seen: 0, required: 0, used: 0, retry: 0, bytes: 0 });

export interface StreamerBudget { sse: number; queue: number; inflightBytes: number; residentBytes: number; residentTiles: number }
export const DESKTOP_BUDGET: StreamerBudget = { sse: 16, queue: 16, inflightBytes: 48 << 20, residentBytes: 220 << 20, residentTiles: 420 };

export class AtlasStreamer {
  private root: Tile | null = null; private loaded = new Set<Tile>(); private queue = new Map<Tile, number>();
  private fetched: Tile[] = []; private active = 0; private pages = 0; private frame = 0; private dead = false;
  private abort = new AbortController(); private planes = Array.from({ length: 6 }, () => new Plane(0, 0, 0, 0));
  readonly materials: AtlasMaterials; private originX = 0; private originZ = 0;
  private decoder = new AtlasDecoder(); private decoding = 0; private decodingBytes = 0;
  private prepared: { tile: Tile; atlas: PreparedAtlas }[] = [];
  private building: { tile: Tile; build: AtlasTileBuild } | null = null;
  private groundFocus: { x: number; z: number; radius: number } | null = null;
  budget: StreamerBudget = { ...DESKTOP_BUDGET };
  /** mesh mới lên GPU (đăng ký bóng đổ…); `ground` = lớp mặt đất */
  onMesh: (mesh: Mesh, ground: boolean) => void = () => {};
  readonly stats = { loaded: 0, fetching: 0, pending: 0, bytes: 0, lastParseMs: 0, lastDecodeMs: 0, maxCommitMs: 0, commits: 0, failures: 0, metadataPages: 0, visible: 0 };

  constructor(private scene: Scene, readonly baseUrl: string) { this.materials = new AtlasMaterials(scene, baseUrl); }
  setNight(night: number): void { this.materials.setNight(night); }
  enableBuildingMasks(masks: BuildingMasks): void { this.materials.enableBuildingMasks(masks); }

  async prepare(): Promise<void> {
    const response = await fetch(new URL('manifest.json', this.baseUrl), { signal: this.abort.signal });
    if (!response.ok) throw Error('ATLAS_UNAVAILABLE');
    const m = await response.json() as { root: TileDescriptor }; this.validate(m.root); this.root = tile(m.root);
  }
  private validate(d: TileDescriptor): void {
    if (!d?.boundingVolume || d.boundingVolume.box?.length !== 12 || !d.boundingVolume.box.every(Number.isFinite) || !Number.isFinite(d.geometricError) || d.geometricError < 0) throw Error('ATLAS_TILE_METADATA');
    if (d.content && (!/^tiles\/[A-Za-z0-9_./-]+\.glb$/.test(d.content.uri) || d.content.uri.includes('..'))) throw Error('ATLAS_TILE_URI');
    for (const c of d.children ?? []) this.validate(c);
  }
  /** origin = toạ độ ENU tuyệt đối tương ứng với gốc cảnh (khung cục bộ + floating origin) */
  setOrigin(x: number, z: number): void {
    if (x === this.originX && z === this.originZ) return; this.originX = x; this.originZ = z;
    for (const t of this.loaded) t.handle?.setOrigin(x, z);
    this.building?.build.handle.setOrigin(x, z);
  }
  /** ENU tuyệt đối: nạp mặt đất quanh người chơi theo mọi hướng (cả phía sau camera) */
  setGroundFocus(x: number, z: number, radius = 220): void {
    const f = this.groundFocus ??= { x: 0, z: 0, radius: 220 };
    f.x = x; f.z = z; f.radius = Math.max(80, Math.min(450, radius));
  }
  /** Đã có tile lá quanh điểm (ENU) — dùng cho cổng "sẵn sàng" khi spawn/teleport */
  groundReady(x: number, z: number, radius: number): boolean {
    if (!this.root) return false;
    let ok = false;
    const walk = (t: Tile): void => {
      const b = t.d.boundingVolume.box;
      if (Math.abs(x - b[0]!) > Math.abs(b[3]!) + radius || Math.abs(z - b[1]!) > Math.abs(b[7]!) + radius) return;
      if (!t.children.length && t.d.content) { if (t.state === 'ready') ok = true; return; }
      for (const c of t.children) walk(c);
    };
    walk(this.root);
    return ok;
  }
  private visible(t: Tile): boolean {
    const b = t.d.boundingVolume.box, x = b[0]! - this.originX, y = b[2]!, z = b[1]! - this.originZ;
    for (const p of this.planes) if (p.normal.x * x + p.normal.y * y + p.normal.z * z + p.d < -(Math.abs(p.normal.x * b[3]!) + Math.abs(p.normal.y * b[11]!) + Math.abs(p.normal.z * b[7]!))) return false;
    return true;
  }
  private distance(t: Tile): number {
    const p = this.scene.activeCamera!.globalPosition, b = t.d.boundingVolume.box;
    return Math.hypot(Math.max(0, Math.abs(p.x - b[0]! + this.originX) - Math.abs(b[3]!)),
      Math.max(0, Math.abs(p.y - b[2]!) - Math.abs(b[11]!)), Math.max(0, Math.abs(p.z - b[1]! + this.originZ) - Math.abs(b[7]!)));
  }
  private request(t: Tile, priority: number): void {
    t.required = this.frame;
    if (t.state === 'failed' && performance.now() > t.retry) t.state = 'none';
    if (t.state === 'none') this.queue.set(t, Math.max(this.queue.get(t) ?? -Infinity, priority));
  }
  private loadPage(t: Tile): void {
    if (this.pages >= 2 || t.pageState !== 'none' || !t.d.childrenPage) return;
    const path = t.d.childrenPage; if (!/^pages\/r(?:\.[0-7]){0,24}\.json$/.test(path)) throw Error('ATLAS_PAGE_URI');
    t.pageState = 'loading'; this.pages++;
    void fetch(new URL(path, this.baseUrl), { signal: this.abort.signal }).then(async r => {
      if (!r.ok) throw Error('ATLAS_PAGE_UNAVAILABLE'); const p = await r.json() as { children: TileDescriptor[] };
      if (this.dead) return; if (!Array.isArray(p.children) || p.children.length > 8) throw Error('ATLAS_PAGE_SIZE');
      for (const d of p.children) this.validate(d); t.children = p.children.map(tile); t.pageState = 'done'; this.stats.metadataPages++;
    }).catch(() => { if (!this.dead) { t.pageState = 'none'; this.stats.failures++; } }).finally(() => this.pages--);
  }
  private fetchTile(t: Tile): void {
    t.state = 'loading'; this.active++;
    void fetch(new URL(t.d.content!.uri, this.baseUrl), { signal: this.abort.signal }).then(async r => {
      if (!r.ok) throw Error('ATLAS_TILE_UNAVAILABLE'); const buffer = await r.arrayBuffer();
      if (this.dead) return; if (buffer.byteLength > 64 * 1024 * 1024) throw Error('ATLAS_TILE_SIZE');
      t.data = buffer; t.bytes = buffer.byteLength; t.state = 'fetched'; this.fetched.push(t);
    }).catch(() => { if (!this.dead) { t.state = 'failed'; t.retry = performance.now() + 5000; this.stats.failures++; } }).finally(() => this.active--);
  }
  hideAll(): void { for (const t of this.loaded) t.handle?.root.setEnabled(false); }

  update(dt: number): void {
    if (!this.root || this.dead || !this.scene.activeCamera) return;
    this.frame++; const camera = this.scene.activeCamera;
    camera.getViewMatrix(); camera.getProjectionMatrix();
    Frustum.GetPlanesToRef(camera.getTransformationMatrix(), this.planes);
    const k = this.scene.getEngine().getRenderHeight() / (2 * Math.tan(camera.fov / 2));
    this.visit(this.root, k, this.budget.sse);
    if (this.groundFocus) this.preloadGround(this.root);
    let visible = 0;
    for (const t of this.loaded) { const on = t.seen === this.frame; t.handle?.root.setEnabled(on); if (on) { t.used = this.frame; visible++; } }
    this.stats.visible = visible;
    for (const t of this.queue.keys()) if (t.required < this.frame - 1) this.queue.delete(t);
    let retainedBytes = this.decodingBytes + (this.building?.tile.bytes ?? 0);
    for (const t of this.fetched) retainedBytes += t.bytes;
    for (const p of this.prepared) retainedBytes += p.atlas.bytes;
    while (this.active < 4 && this.active + this.fetched.length + this.decoding + this.prepared.length < this.budget.queue && retainedBytes < this.budget.inflightBytes) {
      let best: Tile | undefined, priority = -Infinity;
      for (const [t, p] of this.queue) if (p > priority) { best = t; priority = p; }
      if (!best) break; this.queue.delete(best); this.fetchTile(best);
    }
    if (this.fetched.length && !this.decoding && this.prepared.length < 2) {
      const t = this.fetched.shift()!;
      if (t.required < this.frame - 120) { t.data = null; t.state = 'none'; }
      else {
        const buffer = t.data!; t.data = null; t.state = 'decoding'; this.decoding++; this.decodingBytes = buffer.byteLength;
        void this.decoder.decode(buffer).then(({ atlas, decodeMs }) => {
          if (this.dead) return; this.stats.lastDecodeMs = decodeMs;
          if (t.required < this.frame - 120) { t.state = 'none'; return; }
          t.state = 'prepared'; t.bytes = atlas.bytes; this.prepared.push({ tile: t, atlas });
        }).catch(() => { if (!this.dead) { t.state = 'failed'; t.retry = performance.now() + 10000; this.stats.failures++; } }).finally(() => { this.decoding--; this.decodingBytes = 0; });
      }
    }
    if (!this.building && this.prepared.length) {
      const p = this.prepared.shift()!;
      if (p.tile.required < this.frame - 120) p.tile.state = 'none';
      else this.building = { tile: p.tile, build: new AtlasTileBuild(p.atlas, this.scene, this.materials, new URL(p.tile.d.content!.uri, this.baseUrl).href, this.originX, this.originZ, this.onMesh) };
    }
    if (this.building && this.building.tile.required < this.frame - 120) {
      this.building.build.dispose(); this.building.tile.state = 'none'; this.building = null;
    }
    if (this.building) {
      const start = performance.now(), { tile: t, build } = this.building;
      try {
        // frame trễ → chỉ một primitive; ngân sách upload ≤ 2 ms
        if (build.step(dt > .02 ? 1 : 2, dt > .02 ? 1 : 3)) {
          t.handle = build.handle; t.state = 'ready'; this.loaded.add(t); this.stats.bytes += t.bytes; this.building = null;
        }
      } catch { t.state = 'failed'; t.retry = performance.now() + 10000; this.stats.failures++; this.building = null; }
      this.stats.lastParseMs = performance.now() - start; this.stats.commits++;
      this.stats.maxCommitMs = Math.max(this.stats.maxCommitMs, this.stats.lastParseMs);
    }
    if (this.stats.bytes > this.budget.residentBytes || this.loaded.size > this.budget.residentTiles) {
      let removed = 0;
      for (const t of this.loaded) {
        if (removed >= 3) break;
        if (t.required >= this.frame - 2 || t.seen >= this.frame - 2 || t.used >= this.frame - 120) continue;
        t.handle?.root.dispose(); t.handle = null; t.state = 'none'; this.loaded.delete(t); this.stats.bytes -= t.bytes; removed++;
      }
    }
    this.stats.loaded = this.loaded.size; this.stats.fetching = this.active; this.stats.pending = this.fetched.length + this.decoding + this.prepared.length + (this.building ? 1 : 0);
  }
  private visit(t: Tile, k: number, limit: number): void {
    if (!this.visible(t)) return; t.required = this.frame;
    const sse = t.d.geometricError * k / Math.max(1, this.distance(t));
    if (sse > limit) {
      if (t.pageState === 'none') this.loadPage(t);
      if (t.children.length) {
        let ready = true;
        for (const c of t.children) if (this.visible(c)) { c.required = this.frame; if (c.state !== 'ready') { ready = false; this.request(c, sse + 1000 / Math.max(1, this.distance(c))); } }
        if (ready) { for (const c of t.children) this.visit(c, k, limit); return; }
        if (this.groundFocus && this.groundDistance(t) <= this.groundFocus.radius && t.children.some(c => c.state === 'ready' && this.groundDistance(c) <= this.groundFocus!.radius)) {
          for (const c of t.children) this.visit(c, k, limit); return;
        }
        if (t.state !== 'ready' || !t.d.content) for (const c of t.children) this.visit(c, k, limit);
      }
    }
    if (t.state === 'ready' && t.d.content) t.seen = this.frame;
    else { if (t.d.content) this.request(t, sse); this.showResident(t); }
  }
  private showResident(t: Tile): void {
    for (const c of t.children) {
      if (!this.visible(c)) continue;
      if (c.state === 'ready' && c.d.content) { c.seen = this.frame; c.required = this.frame; } else this.showResident(c);
    }
  }
  private preloadGround(t: Tile): void {
    const f = this.groundFocus!, d = this.groundDistance(t);
    if (d > f.radius) return;
    if (t.pageState === 'none') this.loadPage(t);
    if (t.d.content) this.request(t, 1_000_000 - d);
    for (const c of t.children) this.preloadGround(c);
  }
  private groundDistance(t: Tile): number {
    const f = this.groundFocus!, b = t.d.boundingVolume.box;
    return Math.hypot(Math.max(0, Math.abs(f.x - b[0]!) - Math.abs(b[3]!)), Math.max(0, Math.abs(f.z - b[1]!) - Math.abs(b[7]!)));
  }
  dispose(): void {
    if (this.dead) return; this.dead = true; this.abort.abort(); this.decoder.dispose();
    this.building?.build.dispose(); this.building = null; this.prepared.length = 0;
    for (const t of this.loaded) t.handle?.root.dispose(); this.loaded.clear(); this.fetched.length = 0; this.queue.clear(); this.materials.dispose(); this.root = null;
  }
}
