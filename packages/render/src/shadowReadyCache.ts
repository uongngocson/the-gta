/**
 * Cache kết quả ShadowGenerator.isReady cho caster tĩnh.
 *
 * Babylon 9 gọi isReady cho MỖI submesh × MỖI tầng CSM × MỖI frame, và mỗi lần dựng lại mảng defines + `join("\n")`
 * (đo: ~27 MB/s rác, ~1 ms CPU/frame với ~230 caster × 3 tầng). Với vật liệu ĐÃ ĐÓNG BĂNG (MaterialFreezer) và mesh
 * không có xương/morph/VAT, defines bóng không thể đổi ⇒ trả kết quả đã có. Mở băng vật liệu (đổi tier, bật/tắt bóng)
 * tự vô hiệu cache vì điều kiện `isFrozen` không còn đúng.
 */
import type { ShadowGenerator, SubMesh, BaseTexture, Nullable } from '@babylonjs/core';

interface Entry { pass: number; inst: boolean; transp: boolean; thin: boolean; opacity: Nullable<BaseTexture> }
type Gen = ShadowGenerator & { _opacityTexture: Nullable<BaseTexture>; _scene: { getEngine(): { currentRenderPassId: number } } };

export function installShadowReadyCache(generator: ShadowGenerator): () => void {
  const gen = generator as Gen, orig = gen.isReady.bind(gen);
  const cache = new WeakMap<SubMesh, Entry[]>(); // một mục cho mỗi render pass (mỗi tầng CSM có pass id riêng)
  gen.isReady = (subMesh: SubMesh, useInstances: boolean, isTransparent: boolean): boolean => {
    const mat = subMesh.getMaterial(), mesh = subMesh.getMesh();
    const cacheable = !!mat && mat.isFrozen && !mat.shadowDepthWrapper && !mesh.skeleton && !mesh.morphTargetManager && !mesh.bakedVertexAnimationManager;
    const pass = gen._scene.getEngine().currentRenderPassId, thin = subMesh.getRenderingMesh().hasThinInstances;
    if (cacheable) {
      const list = cache.get(subMesh);
      let e: Entry | null = null;
      if (list) for (let i = 0; i < list.length; i++) { const x = list[i]!; if (x.pass === pass && x.inst === useInstances && x.transp === isTransparent) { e = x; break; } }
      if (e && e.thin === thin) {
        const eff = subMesh._getDrawWrapper(undefined, true)?.effect;
        if (eff?.isReady()) { gen._opacityTexture = e.opacity; return true; }
      }
    }
    const ok = orig(subMesh, useInstances, isTransparent);
    if (ok && cacheable) {
      const list = cache.get(subMesh) ?? [], e: Entry = { pass, inst: useInstances, transp: isTransparent, thin, opacity: gen._opacityTexture };
      const i = list.findIndex(x => x.pass === pass && x.inst === useInstances && x.transp === isTransparent);
      if (i >= 0) list[i] = e; else if (list.length < 8) list.push(e);
      cache.set(subMesh, list);
    } else if (!ok) cache.delete(subMesh);
    return ok;
  };
  return () => { gen.isReady = orig as typeof gen.isReady; };
}
