/**
 * Xóm ven Kênh Tẻ (Quận 4) — khu khởi đầu của nhân vật. Dựng hoàn toàn bằng thủ tục có seed trên vị trí thật,
 * thay nhà atlas trong vùng (BuildingMask), có lưới va chạm riêng (WalkOverride).
 *
 * Ngân sách: ~14 draw call cho toàn khu (một batch mỗi vật liệu) + thin instances xe máy; tam giác được đếm và trả
 * trong `stats` để kiểm thử hiệu năng.
 */
import { Matrix, Mesh, Quaternion, SceneLoader, TransformNode, Vector3, type AbstractMesh, type Scene, type ShadowGenerator } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import type { MaskBox } from '@vn/world';
import { GeoBatch } from './geo';
import { buildLayout, type House } from './layout';
import { createDistrictMaterials, MAT_KEYS, TEX_METERS, type DistrictMaterials, type MatKey } from './materials';
import { buildHouse, type Batches } from './houses';
import { buildStreetscape } from './streetscape';
import { DistrictCollision } from './collision';
import { createSignAtlas } from './signs';
import { ALLEYS, JETTY, LANE_1, LANE_2, PAVE_Y, SITE, SITE_YAW, siteToLocal } from './site';

export { SITE, siteToLocal, localToSite } from './site';
export { buildLayout } from './layout';
export type { House } from './layout';

export interface DistrictOptions {
  /** kích thước texture thủ tục (512 thấp … 2048 cực cao) */
  textureSize: number;
  /** URL model xe máy đậu (GLB); null = không đặt xe */
  scooterUrl: string | null;
  onProgress?: (label: string, fraction: number) => void;
}
export interface District {
  root: TransformNode;
  collision: DistrictCollision;
  masks: MaskBox[];
  spawn: { x: number; y: number; z: number; yaw: number };
  houses: House[];
  /** lối đi bộ trong khu (khung cục bộ) — hẻm dọc, hẻm ngang, đường ven kênh, cầu tàu — cho NPC đi bộ */
  paths: { ax: number; az: number; bx: number; bz: number; y: number }[];
  center: { x: number; z: number };
  stats: { triangles: number; drawCalls: number; houses: number; bikes: number };
  setNight(n: number): void;
  setOrigin(x: number, z: number): void;
  /** bật/tắt chi tiết nhỏ (dây, chậu cây, đồ phơi…) theo khoảng cách camera */
  updateDetail(camX: number, camZ: number, detailDist: number): void;
  addShadowCasters(gen: ShadowGenerator): void;
  dispose(): void;
}

const DETAIL: readonly MatKey[] = ['wire', 'props', 'foliage', 'fabric', 'metal', 'signs'];

export async function buildDistrict(scene: Scene, opts: DistrictOptions): Promise<District> {
  const p = opts.onProgress ?? (() => {});
  p('Quy hoạch xóm ven kênh', 0);
  const layout = buildLayout();
  const signs = createSignAtlas(scene, SITE.seed);
  p('Sinh vật liệu (vữa, gạch, tôn, gỗ…)', .1);
  const mats: DistrictMaterials = await createDistrictMaterials(scene, opts.textureSize, SITE.seed, signs.texture);
  p('Dựng nhà', .55);
  const B = Object.fromEntries(MAT_KEYS.map(k => [k, new GeoBatch(`q4_${k}`, TEX_METERS[k])])) as Batches;
  const all = Object.values(B);
  const vMax = Math.max(...layout.houses.map(h => h.vBack)) + 3;
  const collision = new DistrictCollision(vMax);

  for (const h of layout.houses) {
    for (const b of all) b.pushFrame(h.u, 0, -h.vFront);
    const out = buildHouse(B, h, signs, SITE.seed);
    for (const b of all) b.pop();
    for (const l of out.lots) collision.addSolid({ u0: h.u + l.x0, u1: h.u + l.x1, v0: h.vFront - l.z1, v1: h.vFront - l.z0 }, out.floorY - .3, l.top);
    if (h.row === 'C') collision.addFloor({ u0: h.u - .8, u1: h.u + .8, v0: h.vFront - .55, v1: h.vFront - .1 }, out.floorY - .02); // bậc thềm
    if (opts.onProgress && h.id % 12 === 0) { p('Dựng nhà', .55 + .3 * h.id / layout.houses.length); await new Promise(r => setTimeout(r, 0)); }
  }
  const street = buildStreetscape(B, layout, signs, SITE.seed);
  for (const s of street.solids) collision.addSolid(s, s.y0, s.y1);
  for (const d of street.decks) collision.addFloor(d, d.y);
  // bậc lên cầu tàu
  collision.addFloor({ u0: JETTY.u - JETTY.width / 2 + .1, u1: JETTY.u + JETTY.width / 2 - .1, v0: JETTY.vFrom - .1, v1: JETTY.vFrom + .5 }, JETTY.deckY - .15);

  p('Tải lên GPU', .88);
  const root = new TransformNode('q4_root', scene);
  root.rotation.y = SITE_YAW;
  const meshes: Mesh[] = [];
  let triangles = 0;
  for (const k of MAT_KEYS) {
    const mesh = B[k].toMesh(scene);
    if (!mesh) continue;
    triangles += B[k].triangleCount;
    mesh.parent = root; mesh.material = mats.get(k); mesh.receiveShadows = true;
    mesh.metadata = { detail: DETAIL.includes(k) };
    meshes.push(mesh);
  }
  for (const b of all) { b.pos.length = 0; b.nrm.length = 0; b.uv.length = 0; b.col.length = 0; b.idx.length = 0; } // trả RAM

  // xe máy đậu: thin instances của một model (≈ 1 draw call mỗi submesh)
  let bikes = 0; const bikeMeshes: Mesh[] = [];
  if (opts.scooterUrl && street.parking.length) {
    try {
      const res = await SceneLoader.ImportMeshAsync('', '', opts.scooterUrl, scene);
      const parts = res.meshes.filter((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0);
      // chuẩn hoá: bake phép biến đổi của file (cm, tay phải) vào đỉnh, dài 1,85 m, chạm đất ở y = 0
      for (const m of parts) { m.computeWorldMatrix(true); m.setParent(null); m.bakeCurrentTransformIntoVertices(); }
      res.meshes[0]?.dispose(false, false);
      let min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
      for (const m of parts) { m.refreshBoundingInfo(); const b = m.getBoundingInfo().boundingBox; min = Vector3.Minimize(min, b.minimumWorld); max = Vector3.Maximize(max, b.maximumWorld); }
      const ext = max.subtract(min), long = Math.max(ext.x, ext.z), s = 1.85 / long, alongX = ext.x > ext.z;
      const center = min.add(max).scale(.5);
      const local = Matrix.Translation(-center.x, -min.y, -center.z).multiply(Matrix.Scaling(s, s, s)).multiply(Matrix.RotationY(alongX ? Math.PI / 2 : 0));
      const mats4 = new Float32Array(street.parking.length * 16);
      street.parking.forEach((q, i) => {
        const m = local.multiply(Matrix.Compose(new Vector3(1, 1, 1), Quaternion.RotationYawPitchRoll(q.yaw + (i % 3 - 1) * .08, 0, 0), new Vector3(q.u, .12, -q.v)));
        m.copyToArray(mats4, i * 16);
      });
      for (const m of parts) {
        m.parent = root; m.thinInstanceSetBuffer('matrix', mats4.slice(), 16, true); m.receiveShadows = true; m.isPickable = false;
        m.metadata = { detail: true }; bikeMeshes.push(m); meshes.push(m);
      }
      bikes = street.parking.length;
    } catch (e) { console.warn('[q4] không nạp được model xe máy:', (e as Error).message); }
  }

  const c = siteToLocal((SITE.uMin + SITE.uMax) / 2, (SITE.sidewalkEdge + vMax) / 2);
  const masks: MaskBox[] = [{ x: c.x, z: c.z, ux: SITE.ux, uz: SITE.uz, w: SITE.uMax - SITE.uMin + 1.5, d: vMax - SITE.sidewalkEdge + .3 }];
  const sp = siteToLocal(layout.spawn.u, layout.spawn.v);
  for (const m of meshes) { m.computeWorldMatrix(true); m.freezeWorldMatrix(); }
  let ox = 0, oz = 0;
  const place = () => { root.position.set(SITE.originX - ox, 0, SITE.originZ - oz); root.computeWorldMatrix(true); for (const m of meshes) { m.unfreezeWorldMatrix(); m.computeWorldMatrix(true); m.freezeWorldMatrix(); } };
  place();
  let detailOn = true;
  const seg = (u0: number, v0: number, u1: number, v1: number, y: number) => { const a = siteToLocal(u0, v0), b = siteToLocal(u1, v1); return { ax: a.x, az: a.z, bx: b.x, bz: b.z, y }; };
  const paths = [
    ...ALLEYS.map(a => seg(a.u, SITE.sidewalkEdge - .3, a.u, LANE_2.v, PAVE_Y)),
    ...[LANE_1, LANE_2].map(l => seg(l.uFrom + .6, l.v, l.uTo - .6, l.v, PAVE_Y)),
    seg(JETTY.u, LANE_2.v, JETTY.u, SITE.bank(JETTY.u) + JETTY.reach - .8, JETTY.deckY),
  ];
  p('Xong', 1);
  return {
    root, collision, masks, houses: layout.houses, center: { x: c.x, z: c.z }, paths,
    spawn: { x: sp.x, y: JETTY.deckY, z: sp.z, yaw: Math.atan2(-SITE.uz, SITE.ux) },
    stats: { triangles, drawCalls: meshes.length, houses: layout.houses.length, bikes },
    setNight: n => mats.setNight(n),
    setOrigin(x, z) { ox = x; oz = z; place(); },
    updateDetail(camX, camZ, dist) {
      const on = Math.hypot(camX - c.x, camZ - c.z) < dist + 60;
      if (on === detailOn) return; detailOn = on;
      for (const m of meshes) if (m.metadata?.detail) m.setEnabled(on);
    },
    addShadowCasters(gen) { for (const m of meshes) if (m.material?.name !== 'q4_wire') gen.addShadowCaster(m as AbstractMesh, false); },
    dispose() { root.dispose(false, true); for (const m of bikeMeshes) m.dispose(); mats.dispose(); signs.texture.dispose(); },
  };
}
