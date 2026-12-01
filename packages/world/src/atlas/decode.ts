interface Accessor { bufferView: number; componentType: number; count: number; type: string; normalized?: boolean; byteOffset?: number }
interface View { byteOffset?: number; byteLength: number; byteStride?: number; buffer: number }
interface Primitive { attributes: Record<string, number>; indices: number; material: number; mode?: number }
export interface GlbDoc {
  asset: { generator?: string }; accessors: Accessor[]; bufferViews: View[];
  nodes: { name?: string; mesh?: number; translation?: number[]; extensions?: { EXT_mesh_gpu_instancing?: { attributes: Record<string, number> } } }[];
  meshes: { primitives: Primitive[] }[];
  materials: { name: string; doubleSided?: boolean; emissiveTexture?: { index: number }; pbrMetallicRoughness?: {
    baseColorFactor?: number[]; metallicFactor?: number; roughnessFactor?: number; baseColorTexture?: { index: number } } }[];
  textures?: { source: number }[]; images?: { uri: string }[];
}
export interface DecodedAtlas { document: GlbDoc; accessor(index: number): Float32Array; indices(index: number): Uint32Array }

export function decodeAtlasGlb(data: ArrayBuffer): DecodedAtlas {
  if (data.byteLength < 28 || data.byteLength > 64 * 1024 * 1024) throw Error('ATLAS_GLB_SIZE');
  const view = new DataView(data);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== data.byteLength || view.getUint32(16, true) !== 0x4e4f534a) throw Error('ATLAS_GLB_HEADER');
  const jsonSize = view.getUint32(12, true), binHeader = 20 + jsonSize;
  if (binHeader + 8 > data.byteLength || view.getUint32(binHeader + 4, true) !== 0x004e4942) throw Error('ATLAS_GLB_CHUNKS');
  const binStart = binHeader + 8, binSize = view.getUint32(binHeader, true);
  if (binStart + binSize > data.byteLength) throw Error('ATLAS_GLB_BINARY');
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, jsonSize))) as GlbDoc;
  if (doc.asset?.generator !== 'xeom-mapgen' || !Array.isArray(doc.accessors) || !Array.isArray(doc.bufferViews) || !Array.isArray(doc.nodes)) throw Error('ATLAS_GLB_GENERATOR');
  const read = (index: number, integer: boolean): Float32Array | Uint32Array => {
    const a = doc.accessors[index], b = a && doc.bufferViews[a.bufferView];
    if (!a || !b || b.buffer !== 0 || !Number.isInteger(a.count) || a.count < 0 || a.count > 3_000_000) throw Error('ATLAS_ACCESSOR');
    const components = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type];
    const bytes = ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[a.componentType];
    if (!components || !bytes || (integer && (a.type !== 'SCALAR' || ![5121, 5123, 5125].includes(a.componentType)))) throw Error('ATLAS_COMPONENT');
    const stride = b.byteStride ?? components * bytes, offset = (b.byteOffset ?? 0) + (a.byteOffset ?? 0);
    if (![stride, offset, b.byteLength, b.byteOffset ?? 0, a.byteOffset ?? 0].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('ATLAS_ACCESSOR_BOUNDS');
    const length = a.count ? (a.count - 1) * stride + components * bytes : 0;
    if (stride < components * bytes || offset < 0 || offset + length > binSize || (a.byteOffset ?? 0) + length > b.byteLength) throw Error('ATLAS_ACCESSOR_BOUNDS');
    const out = integer ? new Uint32Array(a.count) : new Float32Array(a.count * components);
    for (let i = 0; i < a.count; i++) for (let j = 0; j < components; j++) {
      const at = binStart + offset + i * stride + j * bytes;
      let n = a.componentType === 5126 ? view.getFloat32(at, true) : a.componentType === 5125 ? view.getUint32(at, true) : a.componentType === 5123 ? view.getUint16(at, true) :
        a.componentType === 5122 ? view.getInt16(at, true) : a.componentType === 5121 ? view.getUint8(at) : view.getInt8(at);
      if (a.normalized && !integer) n = a.componentType === 5120 ? Math.max(-1, n / 127) : a.componentType === 5122 ? Math.max(-1, n / 32767) : n / (a.componentType === 5121 ? 255 : 65535);
      if (!Number.isFinite(n)) throw Error('ATLAS_NON_FINITE'); out[i * components + j] = n;
    }
    return out;
  };
  return { document: doc, accessor: i => read(i, false) as Float32Array, indices: i => read(i, true) as Uint32Array };
}

