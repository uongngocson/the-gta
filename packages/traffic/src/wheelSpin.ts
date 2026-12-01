/**
 * Bánh xe lăn cho xe thin-instance mà KHÔNG thêm lượt vẽ:
 *  - Khi nạp mẫu xe, `markWheels` tìm bánh xe theo HÌNH HỌC (pipeline đã gộp mesh theo vật liệu nên tên node không còn):
 *    tách thành phần liên thông, chọn các thành phần dạng đĩa tròn (mặt cắt YZ gần vuông, mỏng theo X, chạm đất),
 *    gom theo tâm trục ⇒ các "moay-ơ"; mọi thành phần nằm trọn trong hình trụ bánh (vành, ốc, phanh) thuộc bánh đó.
 *    Mỗi đỉnh nhận thuộc tính `wheelHub` = (tâm trục xyz, 1) — đỉnh thân xe = 0.
 *  - Mỗi xe có thuộc tính thin-instance `wheelSpin` (góc lăn, rad = quãng đường / bán kính).
 *  - `WheelSpinPlugin` quay đỉnh bánh quanh trục X cục bộ (trục ngang của xe) trong vertex shader (GLSL + WGSL).
 * Xe quay mặt +Z ⇒ đi tới thì đáy bánh lùi về −Z: góc dương quanh +X.
 */
import { MaterialPluginBase, VertexBuffer, type AbstractMesh, type Material, type Mesh } from '@babylonjs/core';

export interface WheelInfo { hubs: number; radius: number }

/** phát hiện bánh xe trên các mesh đã nướng toạ độ (cùng hệ toạ độ xe) — trả số moay-ơ và bán kính trung bình */
export function markWheels(meshes: Mesh[]): WheelInfo {
  interface Comp { mesh: number; verts: number[]; min: number[]; max: number[] }
  const comps: Comp[] = [];
  let vMinY = Infinity, vMinX = Infinity, vMaxX = -Infinity;
  const data = meshes.map(m => ({ pos: m.getVerticesData(VertexBuffer.PositionKind) as Float32Array | null, idx: m.getIndices() }));
  for (const d of data) if (d.pos) for (let i = 0; i < d.pos.length; i += 3) { vMinY = Math.min(vMinY, d.pos[i + 1]!); vMinX = Math.min(vMinX, d.pos[i]!); vMaxX = Math.max(vMaxX, d.pos[i]!); }
  data.forEach((d, mi) => {
    const pos = d.pos, idx = d.idx; if (!pos || !idx) return;
    const n = pos.length / 3, parent = new Int32Array(n); for (let i = 0; i < n; i++) parent[i] = i;
    const find = (a: number): number => { while (parent[a] !== a) { parent[a] = parent[parent[a]!]!; a = parent[a]!; } return a; };
    const uni = (a: number, b: number) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
    // hàn đỉnh trùng vị trí (đường nối UV/pháp tuyến tách đỉnh) để thành phần liên thông đúng hình học
    const weld = new Map<string, number>();
    for (let i = 0; i < n; i++) { const k = `${Math.round(pos[i * 3]! * 500)},${Math.round(pos[i * 3 + 1]! * 500)},${Math.round(pos[i * 3 + 2]! * 500)}`; const o = weld.get(k); if (o === undefined) weld.set(k, i); else uni(i, o); }
    for (let t = 0; t < idx.length; t += 3) { uni(idx[t]!, idx[t + 1]!); uni(idx[t]!, idx[t + 2]!); }
    const by = new Map<number, Comp>();
    for (let i = 0; i < n; i++) {
      const r = find(i); let c = by.get(r);
      if (!c) { c = { mesh: mi, verts: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; by.set(r, c); }
      c.verts.push(i);
      for (let a = 0; a < 3; a++) { const v = pos[i * 3 + a]!; if (v < c.min[a]!) c.min[a] = v; if (v > c.max[a]!) c.max[a] = v; }
    }
    comps.push(...by.values());
  });
  // ứng viên lốp: đĩa tròn chạm đất
  interface Hub { x: number; y: number; z: number; r: number; w: number }
  const hubs: Hub[] = [];
  for (const c of comps) {
    const dx = c.max[0]! - c.min[0]!, dy = c.max[1]! - c.min[1]!, dz = c.max[2]! - c.min[2]!;
    if (dy < .3 || dy > 1.5 || dz / dy < .8 || dz / dy > 1.25 || dx > dy * .75 || c.min[1]! > vMinY + .08 * dy + .03) continue;
    const h = { x: (c.min[0]! + c.max[0]!) / 2, y: (c.min[1]! + c.max[1]!) / 2, z: (c.min[2]! + c.max[2]!) / 2, r: (dy + dz) / 4, w: dx };
    const same = hubs.find(o => Math.abs(o.y - h.y) < .12 * h.r * 2 && Math.abs(o.z - h.z) < .12 * h.r * 2 && Math.abs(o.x - h.x) < .45);
    if (same) { same.r = Math.max(same.r, h.r); same.w = Math.max(same.w, h.w); same.x = (same.x + h.x) / 2; } else hubs.push(h);
  }
  // phải có ≥ 2 bánh phân bố trước/sau (xe máy 2, ô tô 4, tải 6) — không thì không quay (an toàn)
  if (hubs.length < 2 || Math.max(...hubs.map(h => h.z)) - Math.min(...hubs.map(h => h.z)) < .5) return { hubs: 0, radius: 0 };
  const hubBuf = meshes.map((m, mi) => new Float32Array((data[mi]!.pos?.length ?? 0) / 3 * 4));
  let marked = 0;
  for (const c of comps) {
    const cx = (c.min[0]! + c.max[0]!) / 2, cy = (c.min[1]! + c.max[1]!) / 2, cz = (c.min[2]! + c.max[2]!) / 2;
    const ext = Math.max(c.max[1]! - c.min[1]!, c.max[2]! - c.min[2]!) / 2;
    // thành phần nằm trọn trong hình trụ bánh (theo YZ) và trong bề rộng lốp (theo X)
    const h = hubs.find(o => Math.hypot(cy - o.y, cz - o.z) + ext <= o.r * 1.06 && Math.abs(cx - o.x) <= Math.max(.18, o.w * .75));
    if (!h) continue;
    const buf = hubBuf[c.mesh]!;
    for (const v of c.verts) { buf[v * 4] = h.x; buf[v * 4 + 1] = h.y; buf[v * 4 + 2] = h.z; buf[v * 4 + 3] = 1; marked++; }
  }
  meshes.forEach((m, mi) => { if (hubBuf[mi]!.length) m.setVerticesData('wheelHub', hubBuf[mi]!, false, 4); });
  return { hubs: marked ? hubs.length : 0, radius: hubs.reduce((s, h) => s + h.r, 0) / hubs.length };
}

/** quay đỉnh bánh trong vertex shader; bật theo từng mesh (chỉ mesh có `wheelHub`) */
export class WheelSpinPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'WheelSpin', 220, { WHEELSPIN: false });
    this._enable(true);
  }
  static attach(material: Material): void { if (!material.pluginManager?.getPlugin('WheelSpin')) new WheelSpinPlugin(material); }
  override isCompatible(): boolean { return true; }
  override prepareDefines(defines: Record<string, unknown>, _scene: unknown, mesh: AbstractMesh): void {
    defines.WHEELSPIN = !!mesh && mesh.isVerticesDataPresent('wheelHub') && mesh.isVerticesDataPresent('wheelSpin');
  }
  override getAttributes(attributes: string[], _scene: unknown, mesh: AbstractMesh): void {
    if (mesh.isVerticesDataPresent('wheelHub') && mesh.isVerticesDataPresent('wheelSpin')) attributes.push('wheelHub', 'wheelSpin');
  }
  override getCustomCode(shaderType: string, shaderLanguage = 0): { [point: string]: string } | null {
    if (shaderType !== 'vertex') return null;
    if (shaderLanguage === 1) return {
      CUSTOM_VERTEX_DEFINITIONS: `#ifdef WHEELSPIN
attribute wheelHub: vec4f;
attribute wheelSpin: f32;
#endif`,
      CUSTOM_VERTEX_UPDATE_POSITION: `#ifdef WHEELSPIN
if (vertexInputs.wheelHub.w > 0.5) {
  let wsC = cos(vertexInputs.wheelSpin); let wsS = sin(vertexInputs.wheelSpin);
  let wsD = positionUpdated - vertexInputs.wheelHub.xyz;
  positionUpdated = vertexInputs.wheelHub.xyz + vec3f(wsD.x, wsD.y * wsC - wsD.z * wsS, wsD.y * wsS + wsD.z * wsC);
#ifdef NORMAL
  normalUpdated = vec3f(normalUpdated.x, normalUpdated.y * wsC - normalUpdated.z * wsS, normalUpdated.y * wsS + normalUpdated.z * wsC);
#endif
}
#endif`,
    };
    return {
      CUSTOM_VERTEX_DEFINITIONS: `#ifdef WHEELSPIN
attribute vec4 wheelHub;
attribute float wheelSpin;
#endif`,
      CUSTOM_VERTEX_UPDATE_POSITION: `#ifdef WHEELSPIN
if (wheelHub.w > 0.5) {
  float wsC = cos(wheelSpin), wsS = sin(wheelSpin);
  vec3 wsD = positionUpdated - wheelHub.xyz;
  positionUpdated = wheelHub.xyz + vec3(wsD.x, wsD.y * wsC - wsD.z * wsS, wsD.y * wsS + wsD.z * wsC);
#ifdef NORMAL
  normalUpdated = vec3(normalUpdated.x, normalUpdated.y * wsC - normalUpdated.z * wsS, normalUpdated.y * wsS + normalUpdated.z * wsC);
#endif
}
#endif`,
    };
  }
  override getClassName(): string { return 'WheelSpinPlugin'; }
}
