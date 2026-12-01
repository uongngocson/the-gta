/**
 * Runtime của game: MỘT engine/scene cho cả phiên (học từ shipper view.ts:1-2), lắp ráp các package dùng chung và
 * nạp chapter như plugin. Thứ tự khởi động (mỗi bước báo tiến độ thật, không giả):
 *   engine → scene/camera/ánh sáng → chỉ mục va chạm + mặt nước → chapter (khu chi tiết, mask) → atlas manifest
 *   → nhân vật + animation → spawn → chờ tile mặt đất + voxel quanh điểm spawn → warm shader → cho điều khiển.
 * Vòng lặp: input → controller (khung cục bộ, double) → animator → camera → floating origin → streaming → render.
 */
import { Scene, SceneInstrumentation, type AbstractEngine, type AbstractMesh } from '@babylonjs/core';
import { createEngine, autoTier, MaterialFreezer, QualityManager, TIERS, type Backend, type QualityTier } from '@vn/engine';
import { AtlasStreamer, BuildingMasks, CollisionGrid, FloatingOrigin, WalkWorld, loadWaterMask, type CollisionIndex, type MaskBox } from '@vn/world';
import { createEnvironment, dayOfYear, type Environment } from '@vn/render';
import { ThirdPersonCamera } from '@vn/camera';
import { InputSystem } from '@vn/input';
import { loadCharacter, PlayerController, type Character } from '@vn/character';
import type { Chapter, ChapterContext, SpawnPoint } from '@vn/chapter-sdk';
import { HCM_FRAME, geoUnproject } from '@vn/shared';
import { LIFE_BUDGETS, WorldLife, type Subtitle } from './WorldLife';

export interface RuntimeStats {
  fps: number; frameMs: number; gpuMs: number; drawCalls: number; activeMeshes: number; triangles: number;
  tilesLoaded: number; tilesVisible: number; tilesPending: number; lastCommitMs: number; xcolCells: number;
  backend: Backend; adapter: string; tier: QualityTier; renderScale: number;
  vehicles: number; peds: number; pedsVisible: number;
  x: number; z: number; lat: number; lon: number; speed: number; hour: number; waiting: boolean; heapMb: number;
}
export interface RuntimeOptions {
  canvas: HTMLCanvasElement; chapter: Chapter; backend?: Backend | 'auto'; tier?: QualityTier | 'auto';
  onProgress(label: string, fraction: number): void;
  onStats?(s: RuntimeStats): void;
  onPause?(): void;
  /** phụ đề hội thoại NPC (null = ẩn) */
  onSubtitle?(s: Subtitle | null): void;
  /** gợi ý tương tác (vd. "E — Nói chuyện với …"), null = ẩn */
  onPrompt?(text: string | null): void;
  settings: { sensitivity: number; invertY: boolean; cameraShake: boolean; npcVoice?: boolean };
}

const ATLAS_BASE = new URL(import.meta.env.VITE_ATLAS_BASE ?? '/atlas/', location.href).href;
const MAP_BASE = new URL('map/', ATLAS_BASE).href;
const MODEL_URL = '/models/humans-100/male-adult-10.glb';
const ANIM_URL = '/assets/generated/anim/male-adult-10.anim.json';

/** điểm dịch chuyển nhanh (khung cục bộ được tính từ WGS84 lúc chạy) — kiểm thử "đi được toàn TP.HCM" */
export const TELEPORTS: { key: string; name: string; lat: number; lon: number }[] = [
  { key: 'Digit1', name: 'Chợ Bến Thành', lat: 10.77234, lon: 106.69825 },
  { key: 'Digit2', name: 'Nhà thờ Đức Bà', lat: 10.77980, lon: 106.69905 },
  { key: 'Digit3', name: 'Phố đi bộ Nguyễn Huệ', lat: 10.77436, lon: 106.70385 },
  { key: 'Digit4', name: 'Landmark 81', lat: 10.79503, lon: 106.72178 },
  { key: 'Digit5', name: 'Chợ Lớn (Q5)', lat: 10.75067, lon: 106.65958 },
  { key: 'Digit6', name: 'Thủ Đức', lat: 10.85007, lon: 106.77180 },
  { key: 'Digit7', name: 'Bãi Sau Vũng Tàu', lat: 10.34590, lon: 107.09390 },
];

export class GameRuntime {
  engine!: AbstractEngine; scene!: Scene;
  backend: Backend = 'webgl2'; adapter = '';
  private quality!: QualityManager; private env!: Environment;
  /** đóng băng vật liệu tĩnh (−1,5 ms CPU/frame); mở băng khi đổi tier hoặc bật/tắt bóng mặt trời */
  private freezer: MaterialFreezer | null = null; private sunShadow = true;
  private camera!: ThirdPersonCamera; private input = new InputSystem();
  private streamer!: AtlasStreamer; private walk!: WalkWorld; private grid!: CollisionGrid;
  private origin = new FloatingOrigin(1200, 400); private masks = new BuildingMasks(); private maskBoxes: MaskBox[] = [];
  private character!: Character; private player!: PlayerController;
  private districts: Parameters<ChapterContext['registerDistrict']>[0][] = [];
  private abort = new AbortController();
  private paused = false; private disposed = false;
  private doy = dayOfYear(new Date()); private hour = 16.5;
  private statAcc = 0; private frames = 0; private cpuMs = 0;
  private spawn!: SpawnPoint;
  private inst!: SceneInstrumentation;
  private stageT = performance.now();
  private perfOff = new Set<string>();
  private life: WorldLife | null = null;
  private promptText: string | null = null; private promptClock = 0;

  constructor(private readonly opts: RuntimeOptions) {
    if (import.meta.env.DEV) (window as unknown as { __vn: GameRuntime }).__vn = this; // chỉ dev/QA
  }

  async start(): Promise<void> {
    // tiến độ + đo thời gian từng bước (console) để tối ưu thời gian vào game
    let last = '';
    const p = (label: string, f: number) => {
      const now = performance.now(), key = label.replace(/\s*\(.*\)$/, '');
      if (key !== last) { if (last) console.info(`[boot] ${last}: ${(now - this.stageT).toFixed(0)} ms`); last = key; this.stageT = now; }
      this.opts.onProgress(label, f);
    };
    p('Khởi tạo đồ hoạ (WebGPU)', .02);
    const er = await createEngine(this.opts.canvas, { prefer: this.opts.backend ?? 'auto' });
    this.engine = er.engine; this.backend = er.backend; this.adapter = er.adapter;
    if (er.fallbackReason) console.info('[engine] WebGL2:', er.fallbackReason);
    const tier = this.opts.tier && this.opts.tier !== 'auto' ? this.opts.tier : autoTier(er.adapter);
    const scene = this.scene = new Scene(this.engine);
    scene.skipPointerMovePicking = true; scene.skipPointerDownPicking = true; scene.skipPointerUpPicking = true;
    scene.constantlyUpdateMeshUnderPointer = false; scene.autoClearDepthAndStencil = true;
    this.quality = new QualityManager(this.engine, tier, this.opts.canvas);
    this.inst = new SceneInstrumentation(scene); this.inst.captureFrameTime = false;
    // chế độ Tự động: quá tải kéo dài (đã hạ hết độ phân giải) ⇒ hạ một tier; không tự nâng lại trong phiên
    if (!this.opts.tier || this.opts.tier === 'auto') this.quality.onTierAdvice = dir => {
      const order: QualityTier[] = ['low', 'medium', 'high', 'ultra'], i = order.indexOf(this.quality.tier);
      if (dir < 0 && i > 0) { this.setTier(order[i - 1]!); console.info(`[quality] hạ tier → ${order[i - 1]}`); }
    };
    this.camera = new ThirdPersonCamera(scene);
    Object.assign(this.camera, { sensitivity: this.opts.settings.sensitivity, invertY: this.opts.settings.invertY, shake: this.opts.settings.cameraShake });
    // QA A/B: tắt từng tính năng để đo chi phí (chỉ dev/qa; người chơi không chạm tới)
    try { if (import.meta.env.DEV || location.search.includes('qa')) for (const f of (localStorage.getItem('vn.perf') ?? '').split(',').filter(Boolean)) this.perfOff.add(f); } catch { /* bỏ qua */ }
    const cfg0 = this.quality.config;
    this.env = createEnvironment(scene, this.camera.camera, { ...cfg0, ssao: cfg0.ssao && !this.perfOff.has('ssao') });
    if (this.perfOff.has('post')) { this.env.pipeline.dispose(); }
    this.hour = this.opts.chapter.manifest.startHour;
    this.env.setTime(this.doy, this.hour);

    p('Tải chỉ mục va chạm & mặt nước TP.HCM', .08);
    const signal = this.abort.signal;
    const [index, water] = await Promise.all([
      fetch(new URL('collision.json', ATLAS_BASE), { signal }).then(r => { if (!r.ok) throw Error('ATLAS_COLLISION_UNAVAILABLE'); return r.json() as Promise<CollisionIndex>; }),
      loadWaterMask(MAP_BASE, signal),
    ]);
    this.grid = new CollisionGrid(index, async path => { const r = await fetch(new URL(path, ATLAS_BASE), { signal }); return r.ok ? r.arrayBuffer() : null; }, { maxActive: 4, maxCells: 64 });
    this.walk = new WalkWorld(this.grid, HCM_FRAME.x, HCM_FRAME.y);
    this.walk.water = water;

    // atlas: tạo trước để gắn mask TRƯỚC tile đầu tiên (không biên dịch lại shader khi đang chơi)
    this.streamer = new AtlasStreamer(scene, ATLAS_BASE);
    this.streamer.budget.sse = this.quality.config.atlasSse;
    this.streamer.enableBuildingMasks(this.masks);
    // chỉ tile chi tiết (lá ≈ 250 m) đổ bóng: tile HLOD xa không nằm trong tầm bóng nhưng vẫn tốn lượt duyệt mỗi tầng CSM
    this.streamer.onMesh = (m, ground) => {
      if (ground) return;
      const e = m.getBoundingInfo().boundingBox.extendSize;
      if (Math.max(e.x, e.z) < 200) this.env.addCaster(m as AbstractMesh);
    };

    p('Dựng chương', .15);
    const ctx: ChapterContext = {
      scene, textureSize: tier === 'ultra' ? 2048 : tier === 'low' ? 512 : 1024, detailDistance: this.quality.config.detailDist,
      progress: (l, f) => p(l, .15 + f * .4),
      registerDistrict: d => { this.districts.push(d); this.walk.overrides.push(d.collision); this.maskBoxes.push(...d.masks); this.masks.set(this.maskBoxes); d.addShadowCasters(this.env.shadows); },
      assetUrl: path => `/${path.replace(/^models\//, 'models/')}`,
    };
    this.spawn = await this.opts.chapter.load(ctx, signal);

    p('Tải bản đồ 3D TP.HCM', .58);
    await this.streamer.prepare();
    p('Nạp nhân vật', .64);
    this.character = await loadCharacter(scene, MODEL_URL, ANIM_URL);
    for (const m of this.character.meshes) this.env.addCaster(m);
    const a = this.character.animator;
    this.player = new PlayerController({ walk: a.walkSpeed, jog: a.runSpeed * 1.12, sprint: a.runSpeed * 1.75 });
    this.place(this.spawn.x, this.spawn.y, this.spawn.z, this.spawn.yaw);

    // đời sống đô thị: giao thông + người đi bộ + NPC (có thể tắt khi QA đo hiệu năng)
    if (!this.perfOff.has('life')) {
      p('Nạp xe cộ & người dân', .66);
      const life = this.life = new WorldLife(scene, ATLAS_BASE, HCM_FRAME.x, HCM_FRAME.y, { ...LIFE_BUDGETS[tier] }, !!this.opts.settings.npcVoice, { traffic: !this.perfOff.has('traffic'), crowd: !this.perfOff.has('crowd'), chars: !this.perfOff.has('chars') });
      life.onSubtitle = s => this.opts.onSubtitle?.(s);
      await life.load(this.districts.flatMap(d => d.paths ?? []), m => this.env.addCaster(m), f => p('Nạp xe cộ & người dân', .66 + f * .04), 0x51ce ^ Math.floor(Date.now() / 864e5), m => this.env.removeCaster(m));
      await life.prime(this.spawn.x, this.spawn.z);
      life.attachWorld(this.walk);
    }
    p('Tải khu vực quanh bạn', .7);
    const t0 = performance.now();
    this.engine.runRenderLoop(this.frame);
    while (!this.disposed && performance.now() - t0 < 30000) {
      // đủ để chơi: va chạm quanh điểm spawn + tile lá mặt đất quanh đó đã lên GPU (tile xa tiếp tục stream khi chơi)
      const ready = this.walk.ready(this.spawn.x, this.spawn.z, 2) && this.streamer.groundReady(HCM_FRAME.x + this.spawn.x, HCM_FRAME.y + this.spawn.z, 60);
      p(`Tải khu vực quanh bạn (${this.streamer.stats.loaded} ô)`, .7 + Math.min(.22, this.streamer.stats.loaded / 60 * .22));
      if (ready) break;
      await new Promise(r => setTimeout(r, 120));
    }
    p('Biên dịch shader', .94);
    await scene.whenReadyAsync();
    if (this.life) { // vẽ thật vài frame với các mẫu khởi động (ANGLE dựng chương trình GPU ở lượt vẽ đầu) rồi trả lại
      for (let i = 0; i < 3; i++) await new Promise<void>(r => scene.onAfterRenderObservable.addOnce(() => r()));
      this.life.endWarmup();
    }
    p('Sẵn sàng', 1);
    this.input.attach(this.opts.canvas);
    this.camera.snapBehind(this.spawn.yaw);
  }


  /** mặt đất cho người chơi: WalkWorld + vật cản động (xe đang chạy, người đi bộ) */
  private readonly ground = {
    ready: (x: number, z: number, r?: number) => this.walk.ready(x, z, r),
    floor: (x: number, z: number, y: number, r: number) => {
      if (this.life?.blockedMove(this.player.x, this.player.z, x, z, r)) return null;
      const f = this.walk.floor(x, z, y, r); if (f === null || !this.life) return f;
      // mặt nhựa/vỉa hè VẼ cao hơn lưới va chạm vài cm ⇒ đặt chân lên mặt vẽ (không lún)
      const s = this.walk.detailed(x, z) ? null : this.life.surfaceAt(x, z); return s !== null && s > f && s - f < .25 ? s : f;
    },
  };
  /** đặt người chơi (khung cục bộ) + dời floating origin + camera sau lưng */
  place(x: number, y: number, z: number, yaw: number): void {
    this.player.place(x, y, z, yaw);
    this.origin.set(x, z);
    this.applyOrigin();
    this.camera.snapBehind(yaw);
  }
  private applyOrigin(): void {
    const ox = this.origin.x, oz = this.origin.z;
    this.streamer.setOrigin(HCM_FRAME.x + ox, HCM_FRAME.y + oz);
    this.masks.setOrigin(ox, oz);
    for (const d of this.districts) d.setOrigin(ox, oz);
  }
  /** dịch chuyển tới toạ độ WGS84: tìm chỗ đứng hợp lệ gần nhất khi dữ liệu va chạm đã tải */
  async teleport(lat: number, lon: number): Promise<void> {
    const { geoProject } = await import('@vn/shared');
    const e = geoProject(lat, lon), x = e.x - HCM_FRAME.x, z = e.y - HCM_FRAME.y;
    this.player.place(x, 0.06, z, this.player.yaw); this.origin.set(x, z); this.applyOrigin();
    this.walk.want(x, z, 120);
    const t0 = performance.now();
    while (performance.now() - t0 < 10000 && !this.walk.ready(x, z, 3)) await new Promise(r => setTimeout(r, 100));
    for (let r = 0; r < 120; r += 2) for (let k = 0; k < 16; k++) {
      const px = x + Math.cos(k / 16 * Math.PI * 2) * r, pz = z + Math.sin(k / 16 * Math.PI * 2) * r;
      const f = this.walk.floor(px, pz, 0.5, .35);
      if (f !== null && this.walk.floor(px, pz, 0.5, .9) !== null) { this.place(px, f, pz, this.camera.yaw); return; }
    }
  }
  setPaused(p: boolean): void {
    this.paused = p; this.input.context = p ? 'ui' : 'gameplay';
    if (p) this.input.releasePointer();
  }
  updateSettings(s: RuntimeOptions['settings']): void { Object.assign(this.camera, { sensitivity: s.sensitivity, invertY: s.invertY, shake: s.cameraShake }); }
  setTier(t: QualityTier): void { this.quality.setTier(t); this.env.applyTier(TIERS[t]); this.streamer.budget.sse = TIERS[t].atlasSse; this.freezer?.thawAll(); }
  get tier(): QualityTier { return this.quality.tier; }

  private last = performance.now();
  private readonly frame = (): void => {
    if (this.disposed) return;
    const now = performance.now(), dt = Math.min(.1, (now - this.last) / 1000); this.last = now;
    const cpu0 = performance.now();
    if (this.player && this.character) this.tick(dt);
    this.scene.render();
    const cpu = performance.now() - cpu0;
    this.quality.update(dt * 1000, cpu);
    this.cpuMs += cpu; this.frames++; this.statAcc += dt;
    if (this.statAcc >= .5 && this.opts.onStats) this.emitStats();
  };

  private tick(dt: number): void {
    const inp = this.input.poll();
    for (const a of inp.actions) {
      if (a === 'pause') { this.setPaused(true); this.opts.onPause?.(); }
      else if (a === 'shoulder') this.camera.swapShoulder();
      else if (a === 'timeForward') this.hour = (this.hour + 1) % 24;
      else if (a === 'timeBack') this.hour = (this.hour + 23) % 24;
      else if (a === 'interact' && this.life) this.life.interact(this.player.x, this.player.z, this.player.yaw, this.hour);
    }
    if (!this.paused) {
      this.camera.look(inp.lookX, inp.lookY);
      this.player.update(dt, { x: inp.moveX, y: inp.moveY, walk: inp.walk, sprint: inp.sprint }, this.camera.yaw, this.ground);
      // thời gian trong game: 1 phút thật = 1 giờ? Không — M1 giữ chậm: 1 giây thật = 2 giây trong game
      this.hour = (this.hour + dt * 2 / 3600) % 24;
    }
    const pl = this.player, ox = this.origin.x, oz = this.origin.z;
    const lookYaw = Math.atan2(Math.sin(this.camera.yaw - pl.yaw), Math.cos(this.camera.yaw - pl.yaw));
    this.character.animator.update(this.paused ? 0 : dt, pl.speed, pl.turnRate, pl.accel, Math.abs(lookYaw) < 2 ? lookYaw : 0);
    const root = this.character.root;
    root.position.set(pl.x - ox, pl.visualY, pl.z - oz);
    root.rotation.y = pl.yaw;
    this.camera.update(dt, { x: pl.x, y: pl.visualY, z: pl.z, yaw: pl.yaw, speed: pl.speed, sprinting: pl.speed > this.player.gait.jog + .4 }, this.walk, ox, oz);
    // floating origin
    const before = this.origin.x + this.origin.z * 1e6;
    this.origin.update(pl.x, pl.z);
    if (this.origin.x + this.origin.z * 1e6 !== before) this.applyOrigin();
    // streaming quanh người chơi (toạ độ ENU tuyệt đối cho atlas)
    this.streamer.setGroundFocus(HCM_FRAME.x + pl.x, HCM_FRAME.y + pl.z, 240 + pl.speed * 20);
    if (!this.perfOff.has('atlas')) this.streamer.update(dt);
    this.walk.want(pl.x, pl.z, 150);
    if (this.life) {
      const cam = this.camera.worldPosition(ox, oz);
      this.life.update(this.paused ? 0 : dt, pl.x, pl.z, ox, oz, cam.x, cam.z, Math.sin(this.camera.yaw), Math.cos(this.camera.yaw));
      // gợi ý tương tác (4 lần/giây, chỉ gửi khi đổi)
      this.promptClock += dt;
      if (this.promptClock > .25) {
        this.promptClock = 0;
        const t = this.life.conversation.current ? null : this.life.talkable(pl.x, pl.z, pl.yaw);
        const text = t ? `E — Nói chuyện với ${t.profile.name} (${t.profile.occupation})` : null;
        if (text !== this.promptText) { this.promptText = text; this.opts.onPrompt?.(text); }
      }
    }
    this.env.setTime(this.doy, this.hour);
    if (this.perfOff.has('shadows')) this.env.sun.shadowEnabled = false;
    if (this.env.sun.shadowEnabled !== this.sunShadow) { this.sunShadow = this.env.sun.shadowEnabled; this.freezer?.thawAll(); } // đổi define SHADOW
    if (!this.perfOff.has('freeze')) (this.freezer ??= new MaterialFreezer(this.scene)).update(dt);
    this.streamer.setNight(this.env.night);
    for (const d of this.districts) { d.setNight(this.env.night); d.updateDetail(pl.x, pl.z, this.quality.config.detailDist); }
  }

  private emitStats(): void {
    const s = this.streamer.stats, pl = this.player, g = geoUnproject(HCM_FRAME.x + pl.x, HCM_FRAME.y + pl.z);
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    this.opts.onStats!({
      fps: this.frames / this.statAcc, frameMs: this.statAcc * 1000 / this.frames, gpuMs: this.quality.gpuMs,
      drawCalls: this.inst.drawCallsCounter.current,
      activeMeshes: this.scene.getActiveMeshes().length, triangles: Math.round(this.scene.getActiveIndices() / 3),
      ...(() => { const l = this.life?.stats(); return { vehicles: l?.vehicles ?? 0, peds: l?.peds ?? 0, pedsVisible: l?.pedsVisible ?? 0 }; })(),
      tilesLoaded: s.loaded, tilesVisible: s.visible, tilesPending: s.pending, lastCommitMs: s.maxCommitMs, xcolCells: this.grid.residentCells,
      backend: this.backend, adapter: this.adapter, tier: this.quality.tier, renderScale: this.quality.renderScale,
      x: pl.x, z: pl.z, lat: g.lat, lon: g.lon, speed: pl.speed, hour: this.hour, waiting: pl.waiting,
      heapMb: mem ? mem.usedJSHeapSize / 1048576 : 0,
    });
    s.maxCommitMs = 0; this.statAcc = 0; this.frames = 0; this.cpuMs = 0;
  }

  /** Read-only UI adapter. Returns game coordinates, never scene/floating-origin coordinates. */
  getNavigationPose(): { x: number; z: number; yaw: number; speed: number; hour: number } | null {
    if (this.disposed || !this.player) return null;
    const p = this.player;
    return { x: p.x, z: p.z, yaw: p.yaw, speed: p.speed, hour: this.hour };
  }
  resize(): void { this.engine?.resize(); this.quality?.applyScaling(); }

  dispose(): void {
    if (this.disposed) return; this.disposed = true; this.abort.abort();
    this.input.dispose();
    this.engine?.stopRenderLoop();
    this.opts.chapter.unload();
    this.life?.dispose();
    this.character?.dispose(); this.streamer?.dispose(); this.env?.dispose(); this.quality?.dispose();
    this.scene?.dispose(); this.engine?.dispose();
  }
}
