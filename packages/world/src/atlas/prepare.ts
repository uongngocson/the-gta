/** CPU-only GLB preparation. No Scene/Engine dependency: safe in a module worker. */
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.pure';
import { decodeAtlasGlb, type DecodedAtlas, type GlbDoc } from './decode';

export interface AtlasGeometry {
  positions: Float32Array; normals: Float32Array | null; indices: Uint32Array;
  colors: Float32Array | null; uvs: Float32Array | null; material: number;
  bounds: number[];
}
/**
 * Giới hạn một lần upload GPU không ngắt được (tách trong worker). Shipper dùng 8 192 đỉnh cho điện thoại; bản desktop
 * dùng 65 536 — mỗi mesh ≈ 3 MB tối đa, upload < 1 ms trên GPU rời, và giảm mạnh số draw call (điểm nghẽn CPU đo được).
 */
export const ATLAS_UPLOAD_VERTICES = 65536, ATLAS_UPLOAD_INDICES = 196608;
export function splitAtlasGeometry(g: AtlasGeometry, matrices: Float32Array | null): AtlasGeometry[] {
  if (g.positions.length / 3 <= ATLAS_UPLOAD_VERTICES && g.indices.length <= ATLAS_UPLOAD_INDICES) return [g];
  const result: AtlasGeometry[] = [];
  let ids = new Map<number, number>(), positions: number[] = [], normals: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
  const flush = () => {
    if (!indices.length) return;
    const p = Float32Array.from(positions);
    result.push({ material: g.material, positions: p, normals: g.normals ? Float32Array.from(normals) : null,
      colors: g.colors ? Float32Array.from(colors) : null, uvs: g.uvs ? Float32Array.from(uvs) : null,
      indices: Uint32Array.from(indices), bounds: bounds(p, matrices) });
    ids = new Map(); positions = []; normals = []; colors = []; uvs = []; indices = [];
  };
  for (let i = 0; i < g.indices.length; i += 3) {
    if (ids.size + 3 > ATLAS_UPLOAD_VERTICES || indices.length + 3 > ATLAS_UPLOAD_INDICES) flush();
    for (let j = 0; j < 3; j++) {
      const src = g.indices[i + j]!; let dst = ids.get(src);
      if (dst === undefined) {
        dst = ids.size; ids.set(src, dst); positions.push(...g.positions.subarray(src * 3, src * 3 + 3));
        if (g.normals) normals.push(...g.normals.subarray(src * 3, src * 3 + 3));
        if (g.colors) colors.push(...g.colors.subarray(src * 4, src * 4 + 4));
        if (g.uvs) uvs.push(...g.uvs.subarray(src * 2, src * 2 + 2));
      }
      indices.push(dst);
    }
  }
  flush(); return result;
}

export interface AtlasGroup { name?: string; translation: number[]; matrices: Float32Array | null; geometry: AtlasGeometry[] }
export interface PreparedAtlas { document: GlbDoc; groups: AtlasGroup[]; bytes: number }

/** Conservative transformed AABB, equivalent to transforming the eight original corners. */
function bounds(positions: Float32Array, matrices: Float32Array | null): number[] {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a]!, positions[i + a]!); hi[a] = Math.max(hi[a]!, positions[i + a]!);
  }
  if (!positions.length) return [0, 0, 0, 0, 0, 0];
  if (!matrices?.length) return [...lo, ...hi];
  const center = lo.map((v, a) => (v + hi[a]!) / 2), extent = lo.map((v, a) => (hi[a]! - v) / 2);
  lo.fill(Infinity); hi.fill(-Infinity);
  for (let i = 0; i < matrices.length; i += 16) for (let a = 0; a < 3; a++) {
    const x = matrices[i + a]!, y = matrices[i + 4 + a]!, z = matrices[i + 8 + a]!;
    const c = x * center[0]! + y * center[1]! + z * center[2]! + matrices[i + 12 + a]!;
    const e = Math.abs(x) * extent[0]! + Math.abs(y) * extent[1]! + Math.abs(z) * extent[2]!;
    lo[a] = Math.min(lo[a]!, c - e); hi[a] = Math.max(hi[a]!, c + e);
  }
  return [...lo, ...hi];
}

export function prepareAtlasTile(input: ArrayBuffer | DecodedAtlas): PreparedAtlas {
  const decoded = input instanceof ArrayBuffer ? decodeAtlasGlb(input) : input, doc = decoded.document;
  if (!Array.isArray(doc.meshes) || !Array.isArray(doc.materials) || doc.nodes.length > 10000) throw Error('ATLAS_DOCUMENT');
  const floats = new Map<number, Float32Array>(), reflected = new Set<number>(), indices = new Map<number, Uint32Array>();
  const buffers = new Set<ArrayBuffer>(); let bytes = 0, primitives = 0;
  const track = <T extends Float32Array | Uint32Array>(array: T): T => {
    const buffer = array.buffer as ArrayBuffer;
    if (!buffers.has(buffer)) { buffers.add(buffer); bytes += buffer.byteLength; }
    if (bytes > 256 * 1024 * 1024) throw Error('ATLAS_DECODE_BUDGET');
    return array;
  };
  const read = (id: number, flip = false) => {
    let a = floats.get(id);
    if (!a) { a = track(decoded.accessor(id)); floats.set(id, a); }
    if (flip && !reflected.has(id)) { for (let i = 2; i < a.length; i += 3) a[i] = -a[i]!; reflected.add(id); }
    return a;
  };
  const groups: AtlasGroup[] = [];
  for (const node of doc.nodes) {
    if (node.mesh === undefined) continue;
    const mesh = doc.meshes[node.mesh], tr = node.translation ?? [0, 0, 0];
    if (!mesh || !Array.isArray(mesh.primitives)) throw Error('ATLAS_MESH');
    if (!Array.isArray(tr) || tr.length !== 3 || !tr.every(Number.isFinite)) throw Error('ATLAS_NODE_TRANSFORM');
    const attrs = node.extensions?.EXT_mesh_gpu_instancing?.attributes;
    let matrices: Float32Array | null = null;
    if (attrs) {
      const pos = read(attrs.TRANSLATION!), rot = read(attrs.ROTATION!), scale = read(attrs.SCALE!), count = pos.length / 3;
      if (!Number.isInteger(count) || rot.length !== count * 4 || scale.length !== count * 3 || count > 100000) throw Error('ATLAS_INSTANCES');
      matrices = track(new Float32Array(count * 16));
      const p = new Vector3(), q = new Quaternion(), s = new Vector3(), mat = Matrix.Identity();
      for (let i = 0; i < count; i++) {
        p.set(pos[i * 3]!, pos[i * 3 + 1]!, -pos[i * 3 + 2]!);
        q.set(-rot[i * 4]!, -rot[i * 4 + 1]!, rot[i * 4 + 2]!, rot[i * 4 + 3]!);
        s.set(scale[i * 3]!, scale[i * 3 + 1]!, scale[i * 3 + 2]!);
        Matrix.ComposeToRef(s, q, p, mat); mat.copyToArray(matrices, i * 16);
      }
    }
    const geometry: AtlasGeometry[] = [];
    for (const primitive of mesh.primitives) {
      if (++primitives > 10000 || (primitive.mode !== undefined && primitive.mode !== 4)) throw Error('ATLAS_PRIMITIVE');
      const positions = read(primitive.attributes.POSITION!, true), normals = primitive.attributes.NORMAL === undefined ? null : read(primitive.attributes.NORMAL, true);
      let idx = indices.get(primitive.indices);
      if (!idx) { idx = track(decoded.indices(primitive.indices)); indices.set(primitive.indices, idx); }
      if (positions.length % 3 || (normals && normals.length !== positions.length) || idx.length % 3 || idx.some(i => i >= positions.length / 3)) throw Error('ATLAS_INDICES');
      const colors = primitive.attributes.COLOR_0 === undefined ? null : read(primitive.attributes.COLOR_0);
      const uvs = primitive.attributes.TEXCOORD_0 === undefined ? null : read(primitive.attributes.TEXCOORD_0);
      if (colors && colors.length !== positions.length / 3 * 4) throw Error('ATLAS_COLOR_COUNT');
      if (uvs && uvs.length !== positions.length / 3 * 2) throw Error('ATLAS_UV_COUNT');
      if (!doc.materials[primitive.material]) throw Error('ATLAS_MATERIAL');
      geometry.push(...splitAtlasGeometry({ positions, normals, indices: idx, colors, uvs, material: primitive.material, bounds: bounds(positions, matrices) }, matrices));
    }
    groups.push({ name: node.name ?? '', translation: [tr[0]!, tr[1]!, -tr[2]!], matrices, geometry });
  }
  const merged = mergeStaticGroups(groups);
  // Count only retained GPU inputs, not the transient TRS accessors cached above.
  return { document: doc, groups: merged, bytes: atlasTransfers({ document: doc, groups: merged, bytes: 0 }).reduce((n, b) => n + b.byteLength, 0) };
}

/** Shared matrices/accessors must be transferred once, otherwise postMessage throws. */
export function atlasTransfers(atlas: PreparedAtlas): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  for (const group of atlas.groups) {
    if (group.matrices) buffers.add(group.matrices.buffer as ArrayBuffer);
    for (const g of group.geometry) for (const a of [g.positions, g.normals, g.indices, g.colors, g.uvs]) if (a) buffers.add(a.buffer as ArrayBuffer);
  }
  return [...buffers];
}

/**
 * Gộp mọi group KHÔNG instancing của tile theo vật liệu (bake tịnh tiến của node vào đỉnh): một tile còn ≈ một mesh
 * mỗi vật liệu thay vì một mesh mỗi node × mỗi lần tách. Đo trên RX 570: atlas chiếm phần lớn draw call của frame.
 */
function mergeStaticGroups(groups: AtlasGroup[]): AtlasGroup[] {
  const statics = groups.filter(g => !g.matrices?.length), instanced = groups.filter(g => g.matrices?.length);
  if (statics.length === 0) return groups;
  const base = statics[0]!.translation;
  const byMaterial = new Map<number, AtlasGeometry[]>();
  for (const g of statics) {
    const dx = g.translation[0]! - base[0]!, dy = g.translation[1]! - base[1]!, dz = g.translation[2]! - base[2]!;
    for (const geo of g.geometry) {
      let positions = geo.positions;
      if (dx || dy || dz) { positions = new Float32Array(geo.positions); for (let i = 0; i < positions.length; i += 3) { positions[i] = positions[i]! + dx; positions[i + 1] = positions[i + 1]! + dy; positions[i + 2] = positions[i + 2]! + dz; } }
      const list = byMaterial.get(geo.material) ?? []; list.push({ ...geo, positions }); byMaterial.set(geo.material, list);
    }
  }
  const out: AtlasGeometry[] = [];
  for (const [material, list] of byMaterial) {
    if (list.length === 1) { out.push(...splitAtlasGeometry(list[0]!, null)); continue; }
    const vtx = list.reduce((n, g) => n + g.positions.length / 3, 0), idx = list.reduce((n, g) => n + g.indices.length, 0);
    const hasN = list.every(g => g.normals), hasC = list.every(g => g.colors), hasU = list.every(g => g.uvs);
    const positions = new Float32Array(vtx * 3), normals = hasN ? new Float32Array(vtx * 3) : null, colors = hasC ? new Float32Array(vtx * 4) : null, uvs = hasU ? new Float32Array(vtx * 2) : null, indices = new Uint32Array(idx);
    let v = 0, k = 0;
    for (const g of list) {
      const n = g.positions.length / 3;
      positions.set(g.positions, v * 3); if (normals) normals.set(g.normals!, v * 3); if (colors) colors.set(g.colors!, v * 4); if (uvs) uvs.set(g.uvs!, v * 2);
      for (let i = 0; i < g.indices.length; i++) indices[k + i] = g.indices[i]! + v;
      v += n; k += g.indices.length;
    }
    out.push(...splitAtlasGeometry({ positions, normals, colors, uvs, indices, material, bounds: bounds(positions, null) }, null));
  }
  return [...instanced, { name: 'merged', translation: [...base], matrices: null, geometry: out }];
}
