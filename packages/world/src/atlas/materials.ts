/**
 * Vật liệu + dựng tile atlas trên GPU. Port từ shipper (src/drone/map/glb.ts), bỏ các plugin mặt đường riêng của game
 * shipper (paving/ground replacement — sẽ thay bằng lớp mặt đường chi tiết của @vn/world sau), giữ:
 * - 15 vật liệu PBR dùng chung theo TÊN cho toàn thành phố (không tạo vật liệu mỗi tile → ít shader, ít state change);
 * - polygon offset theo lớp mặt đất chống z-fighting ở tầm nhìn 4–6 km;
 * - dựng tile từng phần (≤ 2 ms/frame) để không giật khi stream.
 */
import { BoundingInfo, Color3, Mesh, PBRMaterial, Texture, TransformNode, Vector3, VertexData, type Scene } from '@babylonjs/core';
import type { GlbDoc } from './decode';
import type { PreparedAtlas } from './prepare';
import { BuildingMaskPlugin, type BuildingMasks } from './buildingMask';

export const ATLAS_GROUND_LAYER: Readonly<Record<string, number>> = { ground: 0, green: 1, water: 1, sidewalk: 2, road: 3, marking: 4 };
const GROUND_TOP = 7;
export function groundOffset(m: { zOffset: number; zOffsetUnits: number }, layer: number): void { m.zOffset = GROUND_TOP - layer; m.zOffsetUnits = GROUND_TOP - layer; }

/** Tinh chỉnh vật liệu atlas cho ánh sáng IBL/PBR của game (atlas gốc được cân cho đèn hemi đơn giản). */
const LOOK: Record<string, { roughness?: number; metallic?: number; albedo?: number; clearCoat?: number }> = {
  road: { roughness: .82, albedo: .9 }, marking: { roughness: .6 }, sidewalk: { roughness: .9 },
  ground: { roughness: .95 }, green: { roughness: .92 }, water: { roughness: .06, metallic: 0, clearCoat: 1 },
  wall_office: { roughness: .25, metallic: .15 }, roof_flat: { roughness: .9 }, roof_tile: { roughness: .7 },
  foliage: { roughness: .85 },
};

export class AtlasMaterials {
  private materials = new Map<string, PBRMaterial>(); private textures = new Map<string, Texture>();
  private night = 0;
  private masks: BuildingMasks | null = null;
  constructor(private scene: Scene, private rootUrl: string) {}
  get(doc: GlbDoc, index: number, tileUrl: string): PBRMaterial {
    const source = doc.materials[index]; if (!source) throw Error('ATLAS_MATERIAL');
    const key = source.name, old = this.materials.get(key); if (old) return old;
    const p = source.pbrMetallicRoughness ?? {}, m = new PBRMaterial(`atlas_${key}`, this.scene);
    const c = p.baseColorFactor ?? [1, 1, 1, 1], look = LOOK[key] ?? {};
    m.albedoColor = Color3.FromArray(c).scale(look.albedo ?? 1); m.alpha = c[3] ?? 1;
    m.metallic = look.metallic ?? p.metallicFactor ?? 0; m.roughness = look.roughness ?? p.roughnessFactor ?? .8;
    m.backFaceCulling = !source.doubleSided;
    if (look.clearCoat) { m.clearCoat.isEnabled = true; m.clearCoat.intensity = look.clearCoat; m.clearCoat.roughness = .05; }
    m.environmentIntensity = 1;
    const layer = ATLAS_GROUND_LAYER[key]; if (layer !== undefined) groundOffset(m, layer);
    else if (this.masks) new BuildingMaskPlugin(m, this.masks);
    const texture = (id: number) => {
      const i = doc.textures?.[id]?.source, image = i === undefined ? undefined : doc.images?.[i]; if (!image) throw Error('ATLAS_TEXTURE');
      const url = new URL(image.uri, tileUrl), root = new URL(this.rootUrl, tileUrl);
      if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname) || !url.pathname.endsWith('.png')) throw Error('ATLAS_TEXTURE_URL');
      let t = this.textures.get(url.href);
      if (!t) { t = new Texture(url.href, this.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE); t.anisotropicFilteringLevel = 8; this.textures.set(url.href, t); }
      return t;
    };
    if (p.baseColorTexture) m.albedoTexture = texture(p.baseColorTexture.index);
    if (source.emissiveTexture) { m.emissiveTexture = texture(source.emissiveTexture.index); AtlasMaterials.windows(m, this.night); }
    this.materials.set(key, m);
    // đóng băng khi đã sẵn sàng: bỏ kiểm tra define/rebind mỗi lượt vẽ (tiết kiệm CPU — điểm nghẽn đo được)
    this.scene.onAfterRenderObservable.addOnce(() => this.freezeWhenReady(m));
    return m;
  }
  /** Gắn vùng ẩn nhà (gọi trước tile đầu tiên để không biên dịch lại shader khi đang chơi). */
  enableBuildingMasks(masks: BuildingMasks): void {
    if (this.masks) return;
    this.masks = masks;
    for (const [key, m] of this.materials) if (ATLAS_GROUND_LAYER[key] === undefined && !m.pluginManager?.getPlugin('BuildingMask')) new BuildingMaskPlugin(m, masks);
  }
  private alive(m: PBRMaterial): boolean { return this.materials.get(m.name.slice(6)) === m; }
  private freezeWhenReady(m: PBRMaterial): void {
    if (!this.alive(m)) return;
    let tries = 0;
    const check = () => { if (m.isFrozen || !this.alive(m)) return; if (m.getBindedMeshes().length && m.isReady(m.getBindedMeshes()[0])) m.freeze(); else if (++tries < 600) this.scene.onAfterRenderObservable.addOnce(check); };
    check();
  }
  setNight(night: number): void {
    if (Math.abs(night - this.night) < .02) return;
    this.night = night;
    for (const m of this.materials.values()) if (m.emissiveTexture) {
      // vật liệu đóng băng không cập nhật uniform: mở băng một frame rồi đóng lại
      m.unfreeze(); AtlasMaterials.windows(m, night);
      this.scene.onAfterRenderObservable.addOnce(() => this.freezeWhenReady(m));
    }
  }
  private static windows(m: PBRMaterial, night: number): void { m.emissiveColor.set(.02 + 1.6 * night, .02 + 1.3 * night, .02 + .9 * night); }
  all(): Iterable<PBRMaterial> { return this.materials.values(); }
  dispose(): void { for (const m of this.materials.values()) m.dispose(); for (const t of this.textures.values()) t.dispose(); this.materials.clear(); this.textures.clear(); }
}

export interface AtlasTileHandle { root: TransformNode; meshes: Mesh[]; setOrigin(x: number, z: number): void }

/** Đưa một tile đã chuẩn bị (trong worker) lên GPU theo từng phần; tile cha vẫn hiển thị tới khi tile mới xong hẳn. */
export class AtlasTileBuild {
  readonly handle: AtlasTileHandle;
  private groups: { node: TransformNode; x: number; y: number; z: number }[] = [];
  private groupIndex = 0; private primitiveIndex = 0;
  constructor(private atlas: PreparedAtlas, private scene: Scene, private materials: AtlasMaterials, private tileUrl: string,
    private originX: number, private originZ: number, private readonly onMesh: (mesh: Mesh, ground: boolean) => void) {
    const root = new TransformNode('atlas_tile', scene); root.setEnabled(false);
    this.handle = { root, meshes: [], setOrigin: (x, z) => {
      this.originX = x; this.originZ = z;
      for (const g of this.groups) if (g) { g.node.position.set(g.x - x, g.y, g.z - z); g.node.computeWorldMatrix(true); }
      for (const m of this.handle.meshes) { m.unfreezeWorldMatrix(); m.computeWorldMatrix(true); m.freezeWorldMatrix(); }
    } };
  }
  step(budgetMs = 2, maxPrimitives = 2): boolean {
    const start = performance.now(); let committed = 0;
    try {
      while (this.groupIndex < this.atlas.groups.length) {
        const group = this.atlas.groups[this.groupIndex]!;
        if (this.primitiveIndex >= group.geometry.length) { this.groupIndex++; this.primitiveIndex = 0; continue; }
        if (!this.groups[this.groupIndex]) {
          const [x, y, z] = group.translation as [number, number, number], node = new TransformNode('atlas_group', this.scene);
          node.parent = this.handle.root; node.position.set(x - this.originX, y, z - this.originZ); this.groups[this.groupIndex] = { node, x, y, z };
        }
        const g = group.geometry[this.primitiveIndex++]!, vd = new VertexData();
        vd.positions = g.positions; vd.normals = g.normals; vd.indices = g.indices; vd.colors = g.colors; vd.uvs = g.uvs;
        const mesh = new Mesh('atlas_mesh', this.scene); mesh.parent = this.groups[this.groupIndex]!.node;
        mesh.doNotSyncBoundingInfo = true; mesh.isPickable = false; vd.applyToMesh(mesh);
        mesh.setBoundingInfo(new BoundingInfo(Vector3.FromArray(g.bounds), Vector3.FromArray(g.bounds, 3)));
        const material = this.materials.get(this.atlas.document, g.material, this.tileUrl);
        mesh.material = material;
        if (group.matrices?.length) mesh.thinInstanceSetBuffer('matrix', group.matrices, 16, true);
        mesh.doNotSyncBoundingInfo = false; mesh.computeWorldMatrix(true);
        mesh.freezeWorldMatrix(); // tile tĩnh: không tính lại ma trận mỗi frame (rebase origin gọi unfreeze)
        const ground = ATLAS_GROUND_LAYER[material.name.slice(6)] !== undefined;
        mesh.receiveShadows = true;
        this.onMesh(mesh, ground);
        this.handle.meshes.push(mesh); committed++;
        if (committed >= maxPrimitives || performance.now() - start >= budgetMs) return this.done;
      }
      return true;
    } catch (error) { this.dispose(); throw error; }
  }
  get done(): boolean {
    return this.groupIndex >= this.atlas.groups.length || (this.groupIndex === this.atlas.groups.length - 1 && this.primitiveIndex >= this.atlas.groups[this.groupIndex]!.geometry.length);
  }
  dispose(): void { this.handle.root.dispose(); }
}
