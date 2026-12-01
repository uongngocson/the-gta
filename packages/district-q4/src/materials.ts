/**
 * Thư viện vật liệu PBR của xóm ven kênh. Mỗi vật liệu = một batch hình học gộp = một draw call.
 * Texture thủ tục (textures.ts) + vertex color nhuộm màu sơn/tôn → hàng trăm căn nhà khác màu chỉ với ~12 vật liệu.
 */
import { Color3, DynamicTexture, PBRMaterial, RawTexture, Texture, type BaseTexture, type Scene } from '@babylonjs/core';
import { brick, concrete, corrugated, planks, plaster, shutter, windowGlass, type TexturePair } from './textures';

export type MatKey = 'plaster' | 'brick' | 'tin' | 'concrete' | 'wood' | 'shutter' | 'glassDark' | 'glassLit' | 'metal' | 'props' | 'fabric' | 'wire' | 'signs' | 'foliage' | 'water';
export const MAT_KEYS: readonly MatKey[] = ['plaster', 'brick', 'tin', 'concrete', 'wood', 'shutter', 'glassDark', 'glassLit', 'metal', 'props', 'fabric', 'wire', 'signs', 'foliage'];
/** số mét ứng với một lần lặp texture của từng batch */
export const TEX_METERS: Record<MatKey, number> = { plaster: 2.4, brick: 2, tin: 2, concrete: 3, wood: 2, shutter: 2, glassDark: 1, glassLit: 1, metal: 1, props: 1, fabric: 1, wire: 1, signs: 1, foliage: 1, water: 4 };

export interface DistrictMaterials { get(k: MatKey): PBRMaterial; setNight(night: number): void; textures: BaseTexture[]; dispose(): void }

const yieldFrame = () => new Promise<void>(r => setTimeout(r, 0));

/** nhóm worker sinh texture; mỗi việc có hàm dự phòng chạy tại chỗ */
class TexturePool {
  private workers: Worker[] = []; private next = 0; private serial = 0;
  private pending = new Map<number, (v: unknown) => void>();
  constructor(n: number) {
    try {
      for (let i = 0; i < n; i++) {
        const w = new Worker(new URL('./textureWorker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (e: MessageEvent<{ id: number }>) => { const f = this.pending.get(e.data.id); this.pending.delete(e.data.id); f?.(e.data); };
        this.workers.push(w);
      }
    } catch { this.workers = []; }
  }
  private post<T>(msg: Record<string, unknown>, fallback: () => T): Promise<T> {
    const w = this.workers[this.next++ % Math.max(1, this.workers.length)];
    if (!w) return yieldFrame().then(fallback);
    const id = ++this.serial;
    return new Promise<T>(resolve => {
      this.pending.set(id, v => { const r = v as T & { error?: string }; resolve(r.error ? fallback() : r); });
      w.postMessage({ ...msg, id });
    });
  }
  run(kind: string, size: number, seed: number, fallback: () => TexturePair): Promise<TexturePair> { return this.post({ kind, size, seed }, fallback); }
  runWindow(size: number, seed: number): Promise<ReturnType<typeof windowGlass>> { return this.post({ kind: 'window', size, seed }, () => windowGlass(size, seed)); }
  dispose(): void { for (const w of this.workers) w.terminate(); this.workers = []; }
}

function raw(scene: Scene, data: Uint8ClampedArray, size: number, srgb: boolean, name: string): RawTexture {
  const t = RawTexture.CreateRGBATexture(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  t.name = name; t.gammaSpace = srgb; t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE; t.anisotropicFilteringLevel = 8;
  return t;
}

export async function createDistrictMaterials(scene: Scene, texSize: number, seed: number, signAtlas: DynamicTexture): Promise<DistrictMaterials> {
  const textures: BaseTexture[] = [];
  const mats = new Map<MatKey, PBRMaterial>();
  const make = (k: MatKey, rough: number, metal = 0): PBRMaterial => {
    const m = new PBRMaterial(`q4_${k}`, scene);
    m.albedoColor = Color3.White(); m.roughness = rough; m.metallic = metal;
    m.environmentIntensity = 1; m.maxSimultaneousLights = 4;
    mats.set(k, m); return m;
  };
  // sinh texture song song trên Web Worker (không chặn luồng chính); worker lỗi/CSP chặn ⇒ sinh tại chỗ
  const pool = new TexturePool(Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 4) - 1)));
  const jobs = {
    plaster: pool.run('plaster', texSize, seed + 1, () => plaster(texSize, seed + 1)),
    brick: pool.run('brick', texSize, seed + 2, () => brick(texSize, seed + 2)),
    tin: pool.run('corrugated', texSize, seed + 3, () => corrugated(texSize, seed + 3)),
    concrete: pool.run('concrete', texSize, seed + 4, () => concrete(texSize, seed + 4)),
    wood: pool.run('planks', texSize, seed + 5, () => planks(texSize, seed + 5)),
    shutter: pool.run('shutter', texSize / 2, seed + 6, () => shutter(texSize / 2, seed + 6)),
  };
  const windowJob = pool.runWindow(texSize / 2, seed + 7);
  const textured = async (k: MatKey, job: Promise<TexturePair>, rough: number, bump: number, metal = 0) => {
    const pair = await job;
    const m = make(k, rough, metal);
    const albedo = raw(scene, pair.albedo, pair.size, true, `${k}_albedo`), normal = raw(scene, pair.normal, pair.size, false, `${k}_normal`);
    m.albedoTexture = albedo; m.bumpTexture = normal; m.bumpTexture.level = bump;
    textures.push(albedo, normal);
    if (pair.roughness) {
      const orm = raw(scene, pair.roughness, pair.size, false, `${k}_orm`); textures.push(orm);
      m.metallicTexture = orm; m.useRoughnessFromMetallicTextureGreen = true; m.useMetallnessFromMetallicTextureBlue = true; m.useRoughnessFromMetallicTextureAlpha = false;
      m.roughness = 1; m.metallic = 1;
    }
    return m;
  };
  await textured('plaster', jobs.plaster, .93, .55);
  await textured('brick', jobs.brick, .9, .9);
  await textured('tin', jobs.tin, .5, 1.1);
  await textured('concrete', jobs.concrete, .95, .7);
  await textured('wood', jobs.wood, .86, .8);
  await textured('shutter', jobs.shutter, .55, .9, .6);
  // kính: tối + phản xạ bầu trời; bản "sáng" có emissive (đèn trong nhà ban đêm)
  const w = await windowJob; pool.dispose();
  const glassAlbedo = raw(scene, w.albedo, w.size, true, 'glass_albedo'), glassEmit = raw(scene, w.emissive, w.size, true, 'glass_emissive');
  textures.push(glassAlbedo, glassEmit);
  const dark = make('glassDark', .08, .0); dark.albedoTexture = glassAlbedo; dark.reflectivityColor = new Color3(.6, .6, .6);
  const lit = make('glassLit', .08, .0); lit.albedoTexture = glassAlbedo; lit.emissiveTexture = glassEmit; lit.emissiveColor = Color3.Black();
  make('metal', .55, .65);
  make('props', .7, .05);
  const fabric = make('fabric', .95); fabric.backFaceCulling = false; fabric.twoSidedLighting = true;
  fabric.subSurface.isTranslucencyEnabled = true; fabric.subSurface.translucencyIntensity = .6; // nắng xuyên qua quần áo phơi
  make('wire', .45, .1);
  const signs = make('signs', .6); signs.albedoTexture = signAtlas; signs.emissiveTexture = signAtlas; signs.emissiveColor = Color3.Black();
  const foliage = make('foliage', .8); foliage.backFaceCulling = false; foliage.twoSidedLighting = true;
  foliage.subSurface.isTranslucencyEnabled = true; foliage.subSurface.translucencyIntensity = .8;

  let night = -1;
  return {
    get: k => { const m = mats.get(k); if (!m) throw Error(`Q4_MATERIAL_${k}`); return m; },
    setNight(n: number) {
      if (Math.abs(n - night) < .01) return; night = n;
      lit.unfreeze(); signs.unfreeze(); // MaterialFreezer đóng băng lại sau vài giây
      lit.emissiveColor.set(2.4 * n, 2.4 * n, 2.4 * n);
      signs.emissiveColor.set(1.6 * n, 1.6 * n, 1.6 * n);
    },
    textures,
    dispose() { for (const m of mats.values()) m.dispose(); for (const t of textures) t.dispose(); },
  };
}
