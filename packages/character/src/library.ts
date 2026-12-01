/**
 * Thư viện nhân vật dùng chung (người chơi, NPC đi bộ, người lái xe máy): mỗi model nạp MỘT lần thành AssetContainer
 * (Draco + KTX2 giải nén trong worker), nhân bản rẻ bằng instantiateModelsToScene (chia sẻ geometry/material/texture,
 * mỗi bản có skeleton riêng). File animation chọn theo nhóm tư thế nghỉ (tools/retarget/crowd.mjs).
 */
import { LoadAssetContainerAsync, TransformNode, type AbstractMesh, type AssetContainer, type Scene, type Skeleton } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { LocomotionAnimator, type AnimFile } from './animation';

export interface HumanMeta { id: string; file: string; gender: string; age: string; region: string; outfit: string; tris: number }
export interface CharacterInstance {
  modelId: string; root: TransformNode; animator: LocomotionAnimator; meshes: AbstractMesh[]; skeletons: Skeleton[];
  setEnabled(on: boolean): void; dispose(): void;
}

export class CharacterLibrary {
  private containers = new Map<string, Promise<AssetContainer>>();
  private anims = new Map<string, Promise<AnimFile>>();
  private footOffset = new Map<string, number>();
  private animIndex: Promise<{ models: Record<string, string> }>;
  constructor(private readonly scene: Scene, private readonly baseUrl = '/assets/optimized/', private readonly animBase = '/assets/generated/anim/') {
    this.animIndex = fetch(`${animBase}index.json`).then(r => r.json());
  }
  private container(meta: HumanMeta): Promise<AssetContainer> {
    let p = this.containers.get(meta.id);
    if (!p) { p = LoadAssetContainerAsync(this.baseUrl + meta.file, this.scene).then(CharacterLibrary.stripMorphs); this.containers.set(meta.id, p); }
    return p;
  }
  private anim(modelId: string): Promise<AnimFile> {
    return this.animIndex.then(ix => {
      const f = ix.models[modelId]; if (!f) throw Error(`ANIM_GROUP_MISSING:${modelId}`);
      let p = this.anims.get(f); if (!p) { p = fetch(this.animBase + f).then(r => r.json() as Promise<AnimFile>); this.anims.set(f, p); }
      return p;
    });
  }
  /**
   * Gỡ morph target (blend shape khuôn mặt của bộ model gốc): game không dùng (nhép miệng bằng xương hàm), nhưng
   * Babylon nhân bản morph cho MỖI bản NPC và lấy mẫu texture morph trong vertex shader ⇒ đo: ~250 MB VRAM thừa
   * cho đám đông + vertex shader nặng hơn. Gỡ ở container ⇒ mọi bản nhân bản sạch.
   */
  private static stripMorphs(c: AssetContainer): AssetContainer {
    for (const m of c.meshes) if (m.morphTargetManager) { const mtm = m.morphTargetManager; m.morphTargetManager = null; mtm.dispose(); }
    for (const mtm of [...c.morphTargetManagers]) { mtm.dispose(); }
    c.morphTargetManagers.length = 0;
    // tóc/mi/viền vải "opacity": alpha-blend ⇒ alpha-test (không sắp xếp trong suốt mỗi frame, ghi depth, không lỗi
    // thứ tự vẽ giữa nhiều NPC; cạnh vẫn mịn nhờ MSAA)
    for (const mat of c.materials) {
      const pm = mat as unknown as { transparencyMode: number | null; alphaCutOff: number; needAlphaBlending(): boolean };
      if (typeof pm.alphaCutOff === 'number' && (pm.transparencyMode === 2 || pm.transparencyMode === 3 || (pm.transparencyMode === null && pm.needAlphaBlending()))) { pm.transparencyMode = 1; pm.alphaCutOff = .45; }
    }
    return c;
  }
  /** nạp trước (màn tải) để lần nhân bản đầu không giật */
  async preload(metas: HumanMeta[]): Promise<void> { await Promise.all(metas.map(m => Promise.all([this.container(m), this.anim(m.id)]))); }
  async instantiate(meta: HumanMeta, name: string): Promise<CharacterInstance> {
    const [c, anim] = await Promise.all([this.container(meta), this.anim(meta.id)]);
    const inst = c.instantiateModelsToScene(n => n, false, { doNotInstantiate: true });
    const root = new TransformNode(name, this.scene), gltfRoot = inst.rootNodes[0] as TransformNode;
    gltfRoot.parent = root;
    const nodes = new Map<string, TransformNode>();
    for (const r of inst.rootNodes) for (const t of (r as TransformNode).getDescendants(false)) if (t instanceof TransformNode) nodes.set(t.name, t);
    const animator = new LocomotionAnimator(anim, n => nodes.get(n) ?? null);
    const meshes = (gltfRoot.getChildMeshes(false) as AbstractMesh[]).filter(m => m.getTotalVertices() > 0);
    for (const m of meshes) { m.isPickable = false; m.receiveShadows = true; m.alwaysSelectAsActiveMesh = false; }
    for (const g of inst.animationGroups) g.dispose();
    // gót chạm đất: đo một lần mỗi model ở tư thế nghỉ rồi dùng lại
    let foot = this.footOffset.get(meta.id);
    if (foot === undefined) {
      let minY = Infinity;
      for (const m of meshes) { m.refreshBoundingInfo({ applySkeleton: true, applyMorph: false }); minY = Math.min(minY, m.getBoundingInfo().boundingBox.minimumWorld.y); }
      foot = Number.isFinite(minY) ? -minY : 0; this.footOffset.set(meta.id, foot);
    }
    gltfRoot.position.y = foot;
    return {
      modelId: meta.id, root, animator, meshes, skeletons: inst.skeletons,
      setEnabled: on => root.setEnabled(on),
      // KHÔNG huỷ vật liệu/texture: chúng thuộc AssetContainer dùng chung cho mọi bản nhân bản cùng model
      dispose: () => { root.dispose(false, false); for (const s of inst.skeletons) s.dispose(); },
    };
  }
}
