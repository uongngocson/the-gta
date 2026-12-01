/**
 * Thư viện dùng chung cho pipeline asset (glTF-Transform 4.5): IO đọc được mọi biến thể trong thư viện model
 * (Draco, meshopt, KTX2, WebP, quantization…) và ghi meshopt + Draco.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

export const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
export const MODELS = path.join(REPO, process.env.MODELS_DIR ?? 'models');

let ioPromise;
export function createIO() {
  return ioPromise ??= (async () => {
    await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
    return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
      'draco3d.decoder': await draco3d.createDecoderModule(),
      'draco3d.encoder': await draco3d.createEncoderModule(),
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    });
  })();
}
export { MeshoptSimplifier, MeshoptEncoder };

/** các thư viện trong 3 trang mock (đúng đường dẫn mà mock nạp) */
export const LIBRARIES = [
  { id: 'humans', dir: 'humans-100', mock: 'glb-character-mock.html' },
  { id: 'vehicles', dir: 'vehicles-200', mock: 'glb-vehicle-mock.html' },
  { id: 'buildings', dir: 'buildings-furniture', mock: 'glb-building-mock.html' },
];
export function manifest(dir) { return JSON.parse(readFileSync(path.join(MODELS, dir, 'manifest.json'), 'utf8')); }
export function glbFiles(dir) { return readdirSync(path.join(MODELS, dir)).filter(f => f.endsWith('.glb')); }
export const fileSize = p => statSync(p).size;

/** kích thước ảnh PNG/JPEG/WebP/KTX2 từ header (không giải mã) */
export function imageSize(bytes, mime) {
  try {
    const b = Buffer.from(bytes);
    if (mime === 'image/png') return [b.readUInt32BE(16), b.readUInt32BE(20)];
    if (mime === 'image/ktx2') return [b.readUInt32LE(20), b.readUInt32LE(24)];
    if (mime === 'image/webp') {
      const f = b.toString('ascii', 12, 16);
      if (f === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
      if (f === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
      if (f === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    }
    if (mime === 'image/jpeg') {
      let i = 2;
      while (i < b.length) { const m = b[i + 1], len = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + len; }
    }
  } catch { /* header lạ */ }
  return [0, 0];
}

/** họ rig theo tên xương */
export function rigFamily(names) {
  if (!names.length) return null;
  if (names.some(n => /^Bip01 /.test(n))) return 'biped';
  if (names.some(n => /^mixamorig:/.test(n))) return 'mixamo';
  if (names.includes('Hips') && names.includes('Spine') && names.some(n => /^LeftUpLeg$|^LeftArm$/.test(n))) return 'hips-spine';
  return 'other';
}
