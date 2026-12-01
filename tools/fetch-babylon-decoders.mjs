/**
 * Tải decoder/transcoder mà Babylon nạp lúc chạy (Draco, KTX2/Basis, meshopt, twgsl/glslang cho WebGPU) về
 * apps/web/public/babylon/ — game KHÔNG phụ thuộc CDN bên thứ ba lúc chơi, và mọi file được pin đúng version engine.
 * Chạy lại khi nâng version @babylonjs/core.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';

const pkg = JSON.parse(await readFile(new URL('../node_modules/@babylonjs/core/package.json', import.meta.url), 'utf8'));
const VERSION = pkg.version;
const BASE = `https://cdn.babylonjs.com/v${VERSION}/`;
const OUT = path.resolve(new URL('../apps/web/public/babylon/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const FILES = [
  'draco_wasm_wrapper_gltf.js', 'draco_decoder_gltf.wasm', 'draco_decoder_gltf.js',
  'babylon.ktx2Decoder.js',
  'ktx2Transcoders/1/msc_basis_transcoder.js', 'ktx2Transcoders/1/msc_basis_transcoder.wasm',
  'ktx2Transcoders/1/uastc_astc.wasm', 'ktx2Transcoders/1/uastc_bc7.wasm', 'ktx2Transcoders/1/uastc_r8_unorm.wasm',
  'ktx2Transcoders/1/uastc_rg8_unorm.wasm', 'ktx2Transcoders/1/uastc_rgba8_srgb_v2.wasm', 'ktx2Transcoders/1/uastc_rgba8_unorm_v2.wasm',
  'meshopt_decoder.js',
  'twgsl/twgsl.js', 'twgsl/twgsl.wasm', 'glslang/glslang.js', 'glslang/glslang.wasm',
];
// zstddec không nằm trong thư mục có version trên CDN
const EXTRA = [['zstddec.wasm', 'https://cdn.babylonjs.com/zstddec.wasm']];

const manifest = { version: VERSION, files: {} };
async function get(name, url) {
  const r = await fetch(url);
  if (!r.ok) throw Error(`${url} → HTTP ${r.status}`);
  const bytes = Buffer.from(await r.arrayBuffer());
  const file = path.join(OUT, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes);
  manifest.files[name] = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  console.log(`✓ ${name} (${(bytes.length / 1024).toFixed(0)} KB)`);
}
for (const f of FILES) await get(f, BASE + f);
for (const [name, url] of EXTRA) await get(name, url);
await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`Babylon ${VERSION}: ${Object.keys(manifest.files).length} file → ${OUT}`);
