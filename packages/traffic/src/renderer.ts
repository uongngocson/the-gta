/**
 * Hiển thị giao thông bằng THIN INSTANCES: mỗi model xe = vài mesh (đã gộp theo vật liệu ở pipeline) vẽ mọi xe cùng
 * model trong một lượt. Ma trận ghi thẳng vào Float32Array cố định (không cấp phát mỗi frame).
 *  - Ô tô/buýt/tải: LOD0 trong `lodDistance`, LOD1 (≈ 4–13k tam giác) ở xa.
 *  - Xe máy có người lái: người lái (rig Bip01, tư thế "ride" retarget) được NƯỚNG xương vào đỉnh, gộp với xe và mũ
 *    bảo hiểm thành MỘT mẫu tĩnh → hàng trăm xe máy không tốn skinning; vài tổ hợp (màu xe × người lái × màu mũ).
 */
import { Color3, LoadAssetContainerAsync, Mesh, MeshBuilder, PBRMaterial, TransformNode, Vector3, type AbstractMesh, type Material, type Scene } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import type { CharacterLibrary, HumanMeta } from '@vn/character';
import { markWheels, WheelSpinPlugin } from './wheelSpin';
import { KIND_BUS, KIND_CAR, KIND_SCOOTER, KIND_TRUCK, type TrafficSim, type VehicleType } from './sim';

export interface VehicleEntry { id: string; cls: string; file: string; lod1?: string; size: number[]; weight?: number }
export interface VehicleIndex { vehicles: VehicleEntry[]; scooters: VehicleEntry[] }
interface Template { lod0: Mesh[]; lod1: Mesh[]; buf0: Float32Array; buf1: Float32Array; spin0: Float32Array; spin1: Float32Array; radius: number; n0: number; n1: number }

const HELMET = ['#c62828', '#f5f5f5', '#1565c0', '#212121', '#f9a825', '#2e7d32'];

/** tải GLB, bake phép biến đổi (gồm chuyển hệ tay phải→trái của glTF) vào đỉnh, trả mesh gốc thế giới */
async function loadStatic(scene: Scene, url: string, tag: string): Promise<Mesh[]> {
  const c = await LoadAssetContainerAsync(url, scene);
  c.addAllToScene();
  // chặn vật liệu khúc xạ/truyền sáng: Babylon sẽ dựng opaqueSceneTexture (render lại cả cảnh mỗi frame)
  for (const mat of c.materials) if (mat instanceof PBRMaterial && (mat.subSurface.isRefractionEnabled || mat.subSurface.isTranslucencyEnabled)) {
    mat.subSurface.isRefractionEnabled = false; mat.subSurface.isTranslucencyEnabled = false; mat.alpha = Math.min(mat.alpha, .35);
  }
  const out: Mesh[] = [];
  for (const m of c.meshes) {
    if (!(m instanceof Mesh) || !m.getTotalVertices()) continue;
    m.computeWorldMatrix(true); m.setParent(null); m.bakeCurrentTransformIntoVertices();
    m.name = `${tag}_${out.length}`; m.isPickable = false; m.receiveShadows = true; m.alwaysSelectAsActiveMesh = true;
    out.push(m);
  }
  for (const m of c.meshes) if (!out.includes(m as Mesh)) m.dispose();
  for (const t of c.transformNodes) t.dispose();
  return out;
}

/**
 * LOD1 được sinh từ LOD0 (cùng UV, cùng tên vật liệu) ⇒ dùng lại vật liệu + texture của LOD0 và huỷ bộ trùng:
 * đo N2N: mỗi mẫu xe tiết kiệm 10–25 texture 1024² (~50–130 MB VRAM) và số trạng thái vật liệu khi vẽ.
 */
function shareMaterials(lod0: Mesh[], lod1: Mesh[]): void {
  const byName = new Map<string, Material>();
  for (const m of lod0) if (m.material) byName.set(m.material.name, m.material);
  const drop = new Set<Material>();
  for (const m of lod1) {
    const own = m.material, shared = own ? byName.get(own.name) : undefined;
    if (own && shared && own !== shared) { m.material = shared; drop.add(own); }
  }
  for (const mat of drop) if (!lod1.some(m => m.material === mat)) mat.dispose(true, true);
}

export class TrafficRenderer {
  private templates: Template[] = [];
  readonly types: VehicleType[] = [];
  lodDistance = 45;
  /** xe ngoài tầm này hoặc phía sau camera không được gửi lên GPU (cắt theo từng xe, rẻ hơn culling theo mesh) */
  drawDistance = 400;
  /** QA: id xe đã vẽ trong frame (N2N kiểm tra biến mất) */
  trackDrawn = false; readonly drawn = new Set<number>();

  private constructor(private readonly scene: Scene, private readonly cap: number) {}

  static async create(scene: Scene, o: { index: VehicleIndex; baseUrl: string; characters: CharacterLibrary; riders: HumanMeta[]; cap: number; maxCarModels: number; riderCombos: number; seed: number; onProgress?: (f: number) => void }): Promise<TrafficRenderer> {
    const r = new TrafficRenderer(scene, o.cap);
    let rand = o.seed >>> 0; const rnd = () => { rand = (Math.imul(rand ^ (rand >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; return rand / 4294967296; };
    // chọn bộ model ô tô theo tỉ trọng lớp, bảo đảm có buýt/van/tải
    const byCls = new Map<string, VehicleEntry[]>();
    for (const v of o.index.vehicles) { const l = byCls.get(v.cls) ?? []; l.push(v); byCls.set(v.cls, l); }
    const chosen: VehicleEntry[] = [];
    for (const must of ['bus', 'van', 'truck', 'minibus', 'suv']) { const l = byCls.get(must); if (l?.length) chosen.push(l[Math.floor(rnd() * l.length)]!); }
    const cars = [...(byCls.get('car') ?? [])].sort(() => rnd() - .5);
    while (chosen.length < o.maxCarModels && cars.length) chosen.push(cars.pop()!);
    let done = 0; const total = chosen.length + o.riderCombos;
    for (const v of chosen) {
      const [lod0, lod1] = await Promise.all([loadStatic(scene, o.baseUrl + v.file, `veh_${v.id}`), v.lod1 ? loadStatic(scene, o.baseUrl + v.lod1, `veh_${v.id}_lod1`) : Promise.resolve([])]);
      if (lod1.length) shareMaterials(lod0, lod1);
      r.addTemplate(lod0, lod1.length ? lod1 : lod0);
      r.types.push({ kind: v.cls === 'bus' ? KIND_BUS : v.cls === 'truck' ? KIND_TRUCK : KIND_CAR, model: r.templates.length - 1, length: v.size[2] ?? 4.5, width: v.size[0] ?? 1.9 });
      o.onProgress?.(++done / total);
    }
    // xe máy + người lái
    for (let k = 0; k < o.riderCombos && o.index.scooters.length && o.riders.length; k++) {
      const sc = o.index.scooters[k % o.index.scooters.length]!, rider = o.riders[Math.floor(rnd() * o.riders.length)]!;
      const mesh = await r.buildRiderTemplate(o.baseUrl + sc.file, o.characters, rider, HELMET[k % HELMET.length]!, k);
      if (mesh) { r.addTemplate([mesh], [mesh]); r.types.push({ kind: KIND_SCOOTER, model: r.templates.length - 1, length: sc.size[2] ?? 1.9, width: .7 }); }
      o.onProgress?.(++done / total);
    }
    return r;
  }
  /**
   * Khởi động shader: bật mọi mẫu với 1 thể hiện đặt sâu dưới đất để `scene.whenReadyAsync()` của màn tải biên dịch
   * đúng mọi biến thể (thin instance, MultiMaterial của xe máy + người lái). Mẫu có 0 thể hiện bị tắt nên nếu không làm,
   * lần đầu một mẫu lọt vào tầm nhìn sẽ biên dịch shader giữa lúc chơi (giật ~100 ms). `update()` đầu tiên trả về bình thường.
   */
  warmup(): void {
    for (const t of this.templates) for (const [ms, buf] of [[t.lod0, t.buf0], [t.lod1, t.buf1]] as const) {
      buf.fill(0, 0, 16); buf[0] = 1; buf[5] = 1; buf[10] = 1; buf[15] = 1; buf[13] = -500;
      for (const m of ms) { m.thinInstanceCount = 1; m.thinInstanceBufferUpdated('matrix'); m.setEnabled(true); }
    }
  }

  private addTemplate(lod0: Mesh[], lod1: Mesh[]): void {
    const buf0 = new Float32Array(this.cap * 16), buf1 = lod1 === lod0 ? buf0 : new Float32Array(this.cap * 16);
    const spin0 = new Float32Array(this.cap), spin1 = lod1 === lod0 ? spin0 : new Float32Array(this.cap);
    // bánh xe lăn trong vertex shader (không thêm lượt vẽ): phát hiện bánh theo hình học trên từng LOD
    const w0 = markWheels(lod0), w1 = lod1 === lod0 ? w0 : markWheels(lod1);
    const setup = (ms: Mesh[], buf: Float32Array, spin: Float32Array, wheels: boolean) => {
      for (const m of ms) {
        m.thinInstanceSetBuffer('matrix', buf, 16, false);
        if (wheels && m.isVerticesDataPresent('wheelHub')) {
          m.thinInstanceRegisterAttribute('wheelSpin', 1); m.thinInstanceSetBuffer('wheelSpin', spin, 1, false);
          if (m.material) { const mats = m.material.getClassName() === 'MultiMaterial' ? (m.material as unknown as { subMaterials: (Material | null)[] }).subMaterials : [m.material]; for (const mat of mats) if (mat) WheelSpinPlugin.attach(mat); }
        }
        m.thinInstanceCount = 0; m.geometry?.clearCachedData();
      }
    };
    setup(lod0, buf0, spin0, w0.hubs > 0);
    if (lod1 !== lod0) setup(lod1, buf1, spin1, w1.hubs > 0);
    this.templates.push({ lod0, lod1, buf0, buf1, spin0, spin1, radius: w0.radius || w1.radius || .3, n0: 0, n1: 0 });
  }
  /** số mẫu có bánh lăn (QA) */
  get wheelTemplates(): number { return this.templates.filter(t => t.lod0.some(m => m.isVerticesDataPresent('wheelHub'))).length; }

  /** người lái tư thế "ride" + mũ bảo hiểm + xe → một mesh tĩnh (nướng skinning) */
  private async buildRiderTemplate(scooterUrl: string, chars: CharacterLibrary, rider: HumanMeta, helmetColor: string, k: number): Promise<Mesh | null> {
    const scene = this.scene, bike = await loadStatic(scene, scooterUrl, `scooter_${k}`);
    const inst = await chars.instantiate(rider, `rider_${k}`);
    inst.animator.applyPose('ride');
    const nodes = new Map<string, TransformNode>(); for (const t of inst.root.getDescendants(false)) if (t instanceof TransformNode) nodes.set(t.name, t);
    inst.root.computeWorldMatrix(true); for (const t of nodes.values()) t.computeWorldMatrix(true);
    // đặt hông lên yên (yên tay ga ≈ 0,8 m, lùi 0,2 m sau tâm xe)
    const pelvis = nodes.get('Bip01 Pelvis'), head = nodes.get('Bip01 Head');
    if (pelvis) { const p = pelvis.getAbsolutePosition(); inst.root.position.addInPlace(new Vector3(-p.x, .86 - p.y, -.22 - p.z)); }
    inst.root.computeWorldMatrix(true); for (const t of nodes.values()) t.computeWorldMatrix(true);
    const parts: Mesh[] = [];
    for (const s of inst.skeletons) s.prepare(true);
    for (const m of inst.meshes) {
      if (!(m instanceof Mesh)) continue;
      const skel = m.skeleton;
      const copy = m.clone(`rider_${k}_${parts.length}`, null, true, false)!;
      copy.makeGeometryUnique();
      if (skel) { copy.skeleton = skel; copy.applySkeleton(skel); copy.skeleton = null; copy.removeVerticesData('matricesIndices'); copy.removeVerticesData('matricesWeights'); copy.removeVerticesData('matricesIndicesExtra'); copy.removeVerticesData('matricesWeightsExtra'); }
      copy.computeWorldMatrix(true); copy.setParent(null); copy.bakeCurrentTransformIntoVertices();
      parts.push(copy);
    }
    // mũ bảo hiểm nửa cầu ở đầu
    if (head) {
      const hp = head.getAbsolutePosition(), helmet = MeshBuilder.CreateSphere(`helmet_${k}`, { diameter: .3, segments: 10, slice: .55 }, scene);
      helmet.position.set(hp.x, hp.y + .02, hp.z - .01); helmet.scaling.set(1, 1.05, 1.12);
      const hm = new PBRMaterial(`helmetMat_${k}`, scene); hm.albedoColor = Color3.FromHexString(helmetColor).toLinearSpace(); hm.roughness = .25; hm.metallic = 0; hm.clearCoat.isEnabled = true;
      helmet.material = hm; helmet.computeWorldMatrix(true); helmet.bakeCurrentTransformIntoVertices(); parts.push(helmet);
    }
    inst.dispose();
    // MergeMeshes yêu cầu cùng bộ thuộc tính đỉnh: giữ position/normal/uv (tangent tính trong shader khi thiếu)
    for (const m of [...parts, ...bike]) {
      for (const kind of m.getVerticesDataKinds()) if (!['position', 'normal', 'uv'].includes(kind)) m.removeVerticesData(kind);
      if (!m.isVerticesDataPresent('uv')) m.setVerticesData('uv', new Float32Array(m.getTotalVertices() * 2), false);
      if (!m.isVerticesDataPresent('normal')) m.createNormals(false);
    }
    // cùng chiều mặt cấp mesh (glTF dùng chiều ngược của MeshBuilder): đảo thứ tự tam giác + gán cùng giá trị ⇒ hình như cũ
    const target = bike[0]?.sideOrientation ?? parts[0]?.sideOrientation;
    for (const m of [...parts, ...bike]) if (target !== undefined && m.sideOrientation !== target) { m.flipFaces(false); m.sideOrientation = target; }
    let merged: Mesh | null = null;
    try { merged = Mesh.MergeMeshes([...parts, ...bike], true, true, undefined, false, true); }
    catch (e) { console.warn('[traffic] gộp mẫu người lái lỗi:', (e as Error).message); }
    if (!merged) {
      console.warn('[traffic] không dựng được mẫu xe máy + người lái', [...parts, ...bike].map(m => `${m.name}:${m.getTotalVertices()}v:${m.getVerticesDataKinds().join('/')}:${m.material?.name}`).join(' | '));
      for (const m of [...parts, ...bike]) m.dispose();
      return null;
    }
    merged.name = `rider_scooter_${k}`; merged.isPickable = false; merged.receiveShadows = true; merged.alwaysSelectAsActiveMesh = true;
    return merged;
  }

  /** ghi ma trận thể hiện từ mô phỏng (toạ độ cảnh = cục bộ − origin) */
  update(sim: TrafficSim, originX: number, originZ: number, camX: number, camZ: number, fwdX = 0, fwdZ = 0): void {
    for (const t of this.templates) { t.n0 = 0; t.n1 = 0; }
    if (this.trackDrawn) this.drawn.clear();
    const lod2 = this.lodDistance * this.lodDistance, draw2 = this.drawDistance * this.drawDistance;
    for (let i = 0; i < sim.count; i++) {
      const t = this.templates[sim.model[i]!]; if (!t) continue;
      const x = sim.x[i]!, z = sim.z[i]!, dx = x - camX, dz = z - camZ, d2 = dx * dx + dz * dz;
      // cắt theo từng xe: quá xa, hoặc sau lưng camera (chừa bán kính xe + góc nhìn ngang ~ 100°)
      if (d2 > draw2 || (d2 > 144 && dx * fwdX + dz * fwdZ < -Math.sqrt(d2) * .25)) continue;
      if (this.trackDrawn) this.drawn.add(sim.id[i]!);
      const far = d2 > lod2 && t.lod1 !== t.lod0;
      const buf = far ? t.buf1 : t.buf0, n = far ? t.n1++ : t.n0++, o = n * 16;
      (far ? t.spin1 : t.spin0)[n] = (sim.odo[i]! / t.radius) % 6.283185307179586;
      const c = Math.cos(sim.yaw[i]!), s = Math.sin(sim.yaw[i]!);
      // Babylon RotationY(yaw) · Translation, dạng hàng (row-major)
      buf[o] = c; buf[o + 1] = 0; buf[o + 2] = -s; buf[o + 3] = 0;
      buf[o + 4] = 0; buf[o + 5] = 1; buf[o + 6] = 0; buf[o + 7] = 0;
      buf[o + 8] = s; buf[o + 9] = 0; buf[o + 10] = c; buf[o + 11] = 0;
      buf[o + 12] = x - originX; buf[o + 13] = sim.y[i]!; buf[o + 14] = z - originZ; buf[o + 15] = 1;
    }
    for (const t of this.templates) {
      for (const m of t.lod0) { m.thinInstanceCount = t.n0; if (t.n0) { m.thinInstanceBufferUpdated('matrix'); if (m.isVerticesDataPresent('wheelSpin')) m.thinInstanceBufferUpdated('wheelSpin'); } m.setEnabled(t.n0 > 0); }
      if (t.lod1 !== t.lod0) for (const m of t.lod1) { m.thinInstanceCount = t.n1; if (t.n1) { m.thinInstanceBufferUpdated('matrix'); if (m.isVerticesDataPresent('wheelSpin')) m.thinInstanceBufferUpdated('wheelSpin'); } m.setEnabled(t.n1 > 0); }
    }
  }
  /**
   * Không đưa xe vào bản đồ bóng CSM: thin instance không cắt theo từng thể hiện trong pass bóng ⇒ MỖI tầng vẽ
   * toàn bộ xe (đo: tam giác/frame ×4, FPS −60%). Bóng gầm xe sẽ do decal/AO giả rẻ đảm nhiệm (lộ trình).
   */
  casters(): AbstractMesh[] { return []; }
  dispose(): void { for (const t of this.templates) { for (const m of t.lod0) m.dispose(); if (t.lod1 !== t.lod0) for (const m of t.lod1) m.dispose(); } this.templates = []; }
}
