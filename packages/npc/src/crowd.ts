/**
 * Hiển thị đám đông: mỗi người đi bộ trong tầm được gán một bản nhân bản (CharacterLibrary) lấy từ pool theo model;
 * ra khỏi tầm thì trả về pool (không huỷ/tạo lại → không giật, không rác GC).
 *
 * Ngân sách (đo trên RX 570 — skinned + bóng CSM là phần đắt nhất của đời sống đô thị):
 *  - Animation theo khoảng cách: ≤ 12 m mỗi frame, 12–30 m cách 1 frame, xa hơn cách 2 frame (bỏ cập nhật animator
 *    thì Babylon cũng không tính lại ma trận xương ⇒ tiết kiệm cả CPU skinning).
 *  - Bóng CSM thật chỉ cho `realShadows` người gần nhất (≤ 10 m); mọi người khác có bóng tiếp xúc (blob) vẽ bằng MỘT
 *    thin instance — không thêm lượt vẽ skinned vào 3 tầng bóng.
 *  - Đang nói chuyện: nhép miệng theo VoiceProvider (xương hàm Bip01 MJaw).
 *  - LOD lai: chỉ `maxVisible` người gần nhất trong `skinnedDistance` dùng bản skinned; mọi người còn lại trong
 *    `visibleDistance` vẽ bằng VAT (texture animation nướng sẵn, thin instances — gần như 0 CPU).
 */
import { Color3, DynamicTexture, Mesh, MeshBuilder, StandardMaterial, type AbstractMesh, type Scene } from '@babylonjs/core';
import type { CharacterInstance, CharacterLibrary, HumanMeta } from '@vn/character';
import type { PedestrianSim, Pedestrian } from './pedestrians';
import { VatCrowd } from './vatCrowd';

export interface ShadowHooks { add(m: AbstractMesh): void; remove(m: AbstractMesh): void }

export class CrowdRenderer {
  private free = new Map<number, CharacterInstance[]>();
  private bound = new Map<Pedestrian, CharacterInstance>();
  private casting = new Set<CharacterInstance>();
  private pending = new Set<Pedestrian>();
  private frame = 0;
  private near: Pedestrian[] = [];
  private blob: Mesh; private blobBuf: Float32Array;
  visibleDistance = 200; // = PedestrianSim.visibleRange: VAT rẻ ⇒ vẽ tới tầm thu hồi, không bao giờ "tắt phụt" trước mắt
  /** QA: ghi khoá người đã vẽ trong frame (N2N kiểm tra biến mất) */
  trackDrawn = false; readonly drawn = new Set<string>();
  skinnedDistance = 12;
  realShadows = 2;
  private vat: VatCrowd | null = null;
  private phase = new Map<string, number>();
  shadows: ShadowHooks | null = null;

  constructor(private readonly scene: Scene, private readonly lib: CharacterLibrary, readonly models: HumanMeta[], private readonly maxVisible: number, private readonly total = maxVisible) {
    // bóng tiếp xúc: quad nằm ngang, texture gradient tròn, nhân bóng bằng alpha
    const tex = new DynamicTexture('pedBlobTex', { width: 64, height: 64 }, scene, true), ctx = tex.getContext() as CanvasRenderingContext2D;
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64); tex.hasAlpha = true; tex.update();
    const mat = new StandardMaterial('pedBlobMat', scene);
    mat.diffuseTexture = tex; mat.useAlphaFromDiffuseTexture = true; mat.disableLighting = true; mat.emissiveColor = Color3.Black();
    mat.zOffset = -2; mat.backFaceCulling = false; mat.disableDepthWrite = true;
    this.blob = MeshBuilder.CreateGround('pedBlob', { width: .9, height: .9 }, scene);
    this.blob.material = mat; this.blob.isPickable = false; this.blob.alwaysSelectAsActiveMesh = true;
    this.blobBuf = new Float32Array(Math.max(maxVisible, total) * 16);
    this.blob.thinInstanceSetBuffer('matrix', this.blobBuf, 16, false); this.blob.thinInstanceCount = 0;
  }

  /** tạo sẵn vài bản mỗi model (màn tải) */
  async warm(perModel: number): Promise<void> {
    for (let m = 0; m < this.models.length; m++) for (let k = 0; k < perModel; k++) this.release(m, await this.create(m));
  }
  /**
   * Khởi động shader trong màn tải: bật mọi bản skinned trong pool dưới đất + tạm làm caster bóng, và VAT 1 người/model,
   * để `scene.whenReadyAsync()` biên dịch đủ biến thể. Bản pool đang tắt thì whenReadyAsync bỏ qua ⇒ lần đầu một NPC
   * model đó tới gần sẽ biên dịch shader giữa lúc chơi (đo N2N: khung 117–131 ms). Gọi `endWarmup()` sau khi sẵn sàng.
   */
  warmup(): void {
    // alwaysSelectAsActiveMesh: dưới đất thì bị frustum cull ⇒ không có lượt vẽ thật; ANGLE/D3D11 chỉ dựng chương trình
    // GPU ở lượt vẽ đầu tiên (đo: giật ~110 ms lần đầu một NPC skinned hiện gần dù effect đã biên dịch)
    for (const l of this.free.values()) for (const inst of l) {
      inst.root.position.set(0, -500, 0); inst.setEnabled(true); this.setCasting(inst, true);
      for (const m of inst.meshes) m.alwaysSelectAsActiveMesh = true;
    }
    this.vat?.warmup();
  }
  endWarmup(): void {
    for (const l of this.free.values()) for (const inst of l) {
      inst.setEnabled(false); this.setCasting(inst, false);
      for (const m of inst.meshes) m.alwaysSelectAsActiveMesh = false;
    }
  }
  /** nướng VAT cho mọi model (màn tải); lỗi ⇒ giữ chế độ chỉ-skinned */
  async bakeFar(): Promise<void> {
    if (this.total <= this.maxVisible) return;
    try {
      const v = new VatCrowd(this.scene, this.total);
      for (let m = 0; m < this.models.length; m++) await v.add(this.lib, this.models[m]!, m);
      this.vat = v;
    } catch (e) { console.warn('[crowd] VAT lỗi, dùng skinned', e); this.vat = null; }
  }
  private phaseOf(p: Pedestrian): number {
    let v = this.phase.get(p.key);
    if (v === undefined) { let h = 2166136261; for (let i = 0; i < p.key.length; i++) h = Math.imul(h ^ p.key.charCodeAt(i), 16777619); v = (h >>> 0) / 4294967296; this.phase.set(p.key, v); if (this.phase.size > 4096) this.phase.clear(); }
    return v;
  }
  private async create(m: number): Promise<CharacterInstance> {
    return this.lib.instantiate(this.models[m]!, `npc_${m}_${Math.random().toString(36).slice(2, 7)}`);
  }
  private release(m: number, inst: CharacterInstance): void {
    inst.setEnabled(false); this.setCasting(inst, false);
    const l = this.free.get(m) ?? []; l.push(inst); this.free.set(m, l);
  }
  private setCasting(inst: CharacterInstance, on: boolean): void {
    if (on === this.casting.has(inst) || !this.shadows) return;
    if (on) { this.casting.add(inst); for (const m of inst.meshes) this.shadows.add(m); }
    else { this.casting.delete(inst); for (const m of inst.meshes) this.shadows.remove(m); }
  }

  update(dt: number, sim: PedestrianSim, originX: number, originZ: number, camX: number, camZ: number, mouth: (key: string) => number): void {
    this.frame++;
    const vis2 = this.visibleDistance ** 2, sk2 = (this.vat ? this.skinnedDistance : this.visibleDistance) ** 2;
    // trả bản skinned khi ra xa (trễ 1,3× để không đổi qua lại ở biên); người đang nói chuyện luôn giữ bản skinned
    for (const [p, inst] of this.bound) if (!p.alive || (p.state !== 'talk' && (p.x - camX) ** 2 + (p.z - camZ) ** 2 > sk2 * 1.3)) { this.bound.delete(p); this.release(p.model, inst); }
    // gán bản cho người gần nhất trong tầm (mảng tái dùng, không cấp phát)
    const near = this.near; near.length = 0;
    for (const p of sim.peds) if (!this.bound.has(p) && (p.x - camX) ** 2 + (p.z - camZ) ** 2 < sk2) near.push(p);
    if (near.length > 1) near.sort((a, b) => ((a.x - camX) ** 2 + (a.z - camZ) ** 2) - ((b.x - camX) ** 2 + (b.z - camZ) ** 2));
    for (const p of near) {
      if (this.bound.size >= this.maxVisible) break;
      const inst = this.free.get(p.model)?.pop();
      if (inst) { this.bound.set(p, inst); inst.setEnabled(true); }
      else if (!this.pending.has(p) && this.pending.size < 1) { this.pending.add(p); void this.create(p.model).then(i => { this.pending.delete(p); this.release(p.model, i); }); }
    }
    // bóng CSM cho vài người gần nhất; blob cho mọi người
    let rank = 0, b = 0;
    const order = [...this.bound].sort((x, y) => ((x[0].x - camX) ** 2 + (x[0].z - camZ) ** 2) - ((y[0].x - camX) ** 2 + (y[0].z - camZ) ** 2));
    if (this.trackDrawn) this.drawn.clear();
    for (const [p, inst] of order) {
      if (this.trackDrawn) this.drawn.add(p.key);
      const d2 = (p.x - camX) ** 2 + (p.z - camZ) ** 2;
      this.setCasting(inst, rank++ < this.realShadows && d2 < 100);
      inst.root.position.set(p.x - originX, p.y, p.z - originZ);
      inst.root.rotation.y = p.yaw;
      const o = b++ * 16, buf = this.blobBuf;
      buf[o] = 1; buf[o + 5] = 1; buf[o + 10] = 1; buf[o + 15] = 1;
      buf[o + 12] = p.x - originX; buf[o + 13] = p.y + .02; buf[o + 14] = p.z - originZ;
      const every = d2 < 144 ? 1 : d2 < 900 ? 2 : 3;
      if ((this.frame + (p.model % every)) % every) continue;
      const speed = p.state === 'walk' ? Math.hypot(p.vx, p.vz) : 0;
      inst.animator.update(dt * every, Math.min(speed, 2), 0, 0, 0);
      if (p.state === 'talk') inst.animator.setMouth(mouth(p.key));
    }
    // người xa: VAT (mọi người chưa có bản skinned, kể cả khi pool tạm hết)
    const vat = this.vat;
    if (vat) {
      vat.begin(dt);
      const buf = this.blobBuf, cap = buf.length / 16;
      for (const p of sim.peds) {
        if (!p.alive || this.bound.has(p)) continue;
        const d2 = (p.x - camX) ** 2 + (p.z - camZ) ** 2; if (d2 > vis2) continue;
        const speed = p.state === 'walk' ? Math.hypot(p.vx, p.vz) : 0;
        if (!vat.push(p.model, p.x - originX, p.y, p.z - originZ, p.yaw, speed, this.phaseOf(p))) continue;
        if (this.trackDrawn) this.drawn.add(p.key);
        if (b < cap && d2 < 1600) {
          const o = b++ * 16;
          buf[o] = 1; buf[o + 5] = 1; buf[o + 10] = 1; buf[o + 15] = 1;
          buf[o + 12] = p.x - originX; buf[o + 13] = p.y + .02; buf[o + 14] = p.z - originZ;
        }
      }
      vat.end();
    }
    this.blob.thinInstanceCount = b;
    if (b) this.blob.thinInstanceBufferUpdated('matrix');
    this.blob.setEnabled(b > 0);
  }
  get visible(): number { return this.bound.size + (this.vat?.count ?? 0); }
  get skinned(): number { return this.bound.size; }
  dispose(): void {
    for (const i of this.bound.values()) i.dispose(); for (const l of this.free.values()) for (const i of l) i.dispose();
    this.bound.clear(); this.free.clear(); this.blob.dispose(false, true); this.vat?.dispose(); this.vat = null;
  }
}
