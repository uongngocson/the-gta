/**
 * Nạp nhân vật người chơi (#80 = models/humans-100/male-adult-10.glb: rig Bip01 80 xương, Draco + KTX2) và gắn
 * animation đã retarget. Model đặt trong node "chân" (gốc tại gót, mặt hướng +Z Babylon) để controller chỉ cần
 * đặt vị trí/yaw. Đổ bóng, luôn được chọn render (bounding box của mesh skin không theo animation).
 */
import { SceneLoader, TransformNode, type AbstractMesh, type Scene } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { LocomotionAnimator, type AnimFile } from './animation';

export interface Character { root: TransformNode; animator: LocomotionAnimator; meshes: AbstractMesh[]; height: number; dispose(): void }

export async function loadCharacter(scene: Scene, modelUrl: string, animUrl: string): Promise<Character> {
  const [res, anim] = await Promise.all([
    SceneLoader.ImportMeshAsync('', '', modelUrl, scene),
    fetch(animUrl).then(r => { if (!r.ok) throw Error(`ANIM_UNAVAILABLE:${r.status}`); return r.json() as Promise<AnimFile>; }),
  ]);
  for (const g of res.animationGroups) g.dispose(); // file gốc không có clip; phòng trường hợp model khác có
  const root = new TransformNode('player', scene);
  const gltfRoot = res.meshes[0]!;
  gltfRoot.parent = root;
  const nodes = new Map<string, TransformNode>();
  for (const t of res.transformNodes) nodes.set(t.name, t);
  const animator = new LocomotionAnimator(anim, n => nodes.get(n) ?? null);
  const meshes = res.meshes.filter(m => m.getTotalVertices() > 0);
  let minY = Infinity, maxY = -Infinity;
  for (const m of meshes) {
    m.alwaysSelectAsActiveMesh = true; m.isPickable = false; m.receiveShadows = true;
    m.refreshBoundingInfo({ applySkeleton: true, applyMorph: false });
    const b = m.getBoundingInfo().boundingBox; minY = Math.min(minY, b.minimumWorld.y); maxY = Math.max(maxY, b.maximumWorld.y);
  }
  // gót chân chạm y = 0 (bounding box ở tư thế nghỉ)
  if (Number.isFinite(minY)) gltfRoot.position.y = -minY;
  return {
    root, animator, meshes, height: Number.isFinite(maxY) ? maxY - minY : 1.75,
    dispose() { root.dispose(false, true); },
  };
}
