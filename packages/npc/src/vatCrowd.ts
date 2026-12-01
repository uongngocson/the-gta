/**
 * Đám đông xa bằng VAT (Baked Vertex Animation Texture): với mỗi model, ma trận xương của mọi frame idle + walk được
 * NƯỚNG vào một texture float; mọi người cùng model ở xa vẽ trong MỘT lượt (thin instances), GPU tự lấy mẫu
 * animation theo tham số từng người (frame đầu/cuối, pha, fps) ⇒ CPU gần như 0, không skinning trên CPU, không
 * cập nhật skeleton. Người ở gần vẫn dùng bản skinned đầy đủ (trộn animation, nhép miệng, bóng CSM).
 *
 * Thin instance: Babylon áp ma trận thể hiện TRƯỚC ma trận thế giới của mesh (v·I·W). Mesh skinned glTF còn mang phép
 * đổi hệ tay ở W, nên đặt người tại D cần I = W·D·W⁻¹.
 */
import { BakedVertexAnimationManager, Matrix, RawTexture, Texture, Constants, type Mesh, type Scene } from '@babylonjs/core';
import type { CharacterLibrary, HumanMeta } from '@vn/character';

interface VatModel {
  meshes: Mesh[]; W: Matrix[]; Winv: Matrix[]; mats: Float32Array[]; settings: Float32Array; n: number;
  idle: [number, number]; walk: [number, number]; walkSpeed: number; fps: number; manager: BakedVertexAnimationManager;
}
const D = Matrix.Identity(), T = Matrix.Identity(), R = Matrix.Identity();

export class VatCrowd {
  private models: (VatModel | null)[] = [];
  private time = 0;
  constructor(private readonly scene: Scene, private readonly cap: number) {}

  /** nướng một model (màn tải). fps nướng 20 — đủ mượt ở khoảng cách xa, texture nhỏ */
  async add(lib: CharacterLibrary, meta: HumanMeta, index: number, fps = 20): Promise<void> {
    const inst = await lib.instantiate(meta, `vat_${meta.id}`);
    const a = inst.animator, skel = inst.skeletons[0], meshes = inst.meshes as Mesh[];
    const idle = a.clipInfo('idle'), walk = a.clipInfo('walk');
    if (!skel || !idle || !walk || !meshes.length) { inst.dispose(); this.models[index] = null; return; }
    const nodes = inst.root.getDescendants(false);
    const frames: number[] = [], idleN = Math.max(2, Math.round(idle.duration * fps)), walkN = Math.max(2, Math.round(walk.duration * fps));
    const per = (skel.bones.length + 1) * 16, data = new Float32Array(per * (idleN + walkN));
    let f = 0;
    const bake = (clip: string, n: number, dur: number) => {
      for (let k = 0; k < n; k++, f++) {
        a.poseAt(clip, (k / n) * dur);
        inst.root.computeWorldMatrix(true); for (const t of nodes) (t as { computeWorldMatrix?: (f: boolean) => void }).computeWorldMatrix?.(true);
        skel.prepare(true);
        data.set(skel.getTransformMatrices(meshes[0]!).subarray(0, per), f * per); frames.push(f);
      }
    };
    bake('idle', idleN, idle.duration); bake('walk', walkN, walk.duration);
    const tex = RawTexture.CreateRGBATexture(data, (skel.bones.length + 1) * 4, f, this.scene, false, false, Texture.NEAREST_NEAREST, Constants.TEXTURETYPE_FLOAT);
    const manager = new BakedVertexAnimationManager(this.scene); manager.texture = tex;
    const W: Matrix[] = [], Winv: Matrix[] = [], mats: Float32Array[] = [];
    const settings = new Float32Array(this.cap * 4);
    for (const m of meshes) {
      m.computeWorldMatrix(true);
      W.push(m.getWorldMatrix().clone()); Winv.push(Matrix.Invert(m.getWorldMatrix()));
      const buf = new Float32Array(this.cap * 16); mats.push(buf);
      m.bakedVertexAnimationManager = manager;
      m.thinInstanceSetBuffer('matrix', buf, 16, false);
      m.thinInstanceRegisterAttribute('bakedVertexAnimationSettingsInstanced', 4);
      m.thinInstanceSetBuffer('bakedVertexAnimationSettingsInstanced', settings, 4, false);
      m.thinInstanceCount = 0; m.alwaysSelectAsActiveMesh = true; m.receiveShadows = true; m.isPickable = false;
    }
    // xương đã nướng: cắt liên kết với node (nếu không, Skeleton.prepare mỗi frame chép lại vị trí ⇒ đánh dấu bẩn ⇒ tính
    // lại toàn bộ ma trận + upload texture xương cho mỗi model — vô ích vì shader đọc VAT) rồi bỏ các node xương thừa.
    for (const bone of skel.bones) bone.linkTransformNode(null);
    for (const t of nodes) if (!(t as Mesh).getTotalVertices && (t as Mesh).getChildMeshes(false).length === 0) t.dispose();
    skel.prepare(true);
    inst.setEnabled(true);
    this.models[index] = { meshes, W, Winv, mats, settings, n: 0, idle: [0, idleN - 1], walk: [idleN, idleN + walkN - 1], walkSpeed: walk.nativeSpeed, fps, manager };
  }
  /** khởi động shader (xem TrafficRenderer.warmup): 1 người dưới đất cho mỗi model; begin/end đầu tiên trả lại */
  warmup(): void { this.begin(0); for (let i = 0; i < this.models.length; i++) this.push(i, 0, -500, 0, 0, 0, 0); this.end(); }
  begin(dt: number): void { this.time += dt; for (const m of this.models) if (m) { m.n = 0; m.manager.time = this.time; } }
  /** thêm một người xa: model, vị trí cảnh, yaw, tốc độ (0 = đứng), pha (0..1) */
  push(model: number, x: number, y: number, z: number, yaw: number, speed: number, phase: number): boolean {
    const v = this.models[model]; if (!v || v.n >= this.cap) return false;
    const i = v.n++;
    Matrix.RotationYToRef(yaw, R); Matrix.TranslationToRef(x, y, z, T); R.multiplyToRef(T, D);
    for (let k = 0; k < v.meshes.length; k++) {
      // I = W·D·W⁻¹
      v.W[k]!.multiplyToRef(D, T); T.multiplyToRef(v.Winv[k]!, R); R.copyToArray(v.mats[k]!, i * 16);
    }
    const walking = speed > .15, r = walking ? v.walk : v.idle, len = (r[1] - r[0] + 1) / v.fps;
    v.settings[i * 4] = r[0]; v.settings[i * 4 + 1] = r[1];
    v.settings[i * 4 + 2] = phase * len; // pha lệch (giây)
    v.settings[i * 4 + 3] = v.fps * (walking ? Math.min(2, speed / Math.max(.3, v.walkSpeed)) : 1);
    return true;
  }
  end(): void {
    for (const v of this.models) if (v) for (const m of v.meshes) {
      m.thinInstanceCount = v.n; m.setEnabled(v.n > 0);
      if (v.n) { m.thinInstanceBufferUpdated('matrix'); m.thinInstanceBufferUpdated('bakedVertexAnimationSettingsInstanced'); }
    }
  }
  get count(): number { return this.models.reduce((s, m) => s + (m?.n ?? 0), 0); }
  dispose(): void { for (const v of this.models) if (v) { v.manager.dispose(); for (const m of v.meshes) m.dispose(); } this.models = []; }
}
