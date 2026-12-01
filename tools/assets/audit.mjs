/**
 * Kiểm kê 100% model của 3 trang mock (humans-100, vehicles-200, buildings-furniture): giải nén thật từng file
 * (Draco/meshopt) bằng glTF-Transform để đếm chính xác, không ước lượng từ header.
 * Ghi: assets/catalog/audit.json (máy đọc) + docs/ASSET_AUDIT.md (tổng hợp).
 *   node tools/assets/audit.mjs [--lib vehicles] [--limit 50]
 */
import { getBounds } from '@gltf-transform/core';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createIO, LIBRARIES, MODELS, REPO, manifest, glbFiles, fileSize, imageSize, rigFamily } from './lib.mjs';

const argLib = process.argv.includes('--lib') ? process.argv[process.argv.indexOf('--lib') + 1] : null;
const limit = process.argv.includes('--limit') ? Number(process.argv[process.argv.indexOf('--limit') + 1]) : Infinity;
const io = await createIO();
const out = { generated: new Date().toISOString(), libraries: {} };

for (const lib of LIBRARIES.filter(l => !argLib || l.id === argLib)) {
  const man = new Map(manifest(lib.dir).map(m => [m.file, m]));
  const files = glbFiles(lib.dir).slice(0, limit), rows = [];
  let i = 0;
  for (const file of files) {
    const p = path.join(MODELS, lib.dir, file), meta = man.get(file) ?? {};
    const row = { file, id: meta.id ?? file.replace(/\.glb$/, ''), name: meta.name ?? '', category: meta.category ?? meta.gender ?? '', kit: meta.kit ?? '', bytes: fileSize(p) };
    if (lib.id === 'humans') Object.assign(row, { gender: meta.gender, age: meta.age, region: meta.region, outfit: meta.outfit });
    try {
      const doc = await io.read(p), root = doc.getRoot();
      let verts = 0, tris = 0, prims = 0, vtxBytes = 0, morph = 0;
      for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
        prims++;
        const pos = prim.getAttribute('POSITION'), idx = prim.getIndices(), n = pos?.getCount() ?? 0;
        verts += n; tris += idx ? idx.getCount() / 3 : n / 3; morph += prim.listTargets().length;
        for (const s of prim.listSemantics()) { const a = prim.getAttribute(s); vtxBytes += a.getCount() * a.getElementSize() * 4; }
        if (idx) vtxBytes += idx.getCount() * 4;
      }
      let texPixels = 0; const mimes = {}; let maxTex = 0;
      for (const t of root.listTextures()) {
        const mime = t.getMimeType(), [w, h] = imageSize(t.getImage() ?? new Uint8Array(), mime);
        texPixels += w * h; maxTex = Math.max(maxTex, w, h); mimes[mime] = (mimes[mime] ?? 0) + 1;
      }
      const joints = root.listSkins().flatMap(s => s.listJoints().map(j => j.getName()));
      const scene = root.getDefaultScene() ?? root.listScenes()[0];
      const b = scene ? getBounds(scene) : { min: [0, 0, 0], max: [0, 0, 0] };
      const size = b.max.map((v, k) => +(v - b.min[k]).toFixed(3));
      const ext = root.listExtensionsUsed().map(e => e.extensionName);
      Object.assign(row, {
        verts, tris: Math.round(tris), prims, meshes: root.listMeshes().length, materials: root.listMaterials().length,
        textures: root.listTextures().length, textureMimes: mimes, maxTexture: maxTex, morphTargets: morph,
        skins: root.listSkins().length, joints: [...new Set(joints)].length, rig: rigFamily(joints),
        animations: root.listAnimations().map(a => ({ name: a.getName(), duration: +Math.max(0, ...a.listSamplers().map(s => s.getInput()?.getMax([])[0] ?? 0)).toFixed(3) })),
        size, min: b.min.map(v => +v.toFixed(3)),
        compressed: { draco: ext.includes('KHR_draco_mesh_compression'), meshopt: ext.includes('EXT_meshopt_compression'), quantized: ext.includes('KHR_mesh_quantization'),
          textures: ext.includes('KHR_texture_basisu') ? 'ktx2' : ext.includes('EXT_texture_webp') ? 'webp' : root.listTextures().length ? 'png/jpg' : 'none' },
        extensions: ext,
        // bộ nhớ GPU ước tính: đỉnh + chỉ số (float32/uint32) + texture RGBA8 có mipmap (KTX2 ~1/4–1/8, tính 1/4)
        gpuMB: +((vtxBytes + texPixels * 4 * 1.33 * (ext.includes('KHR_texture_basisu') ? .25 : 1)) / 1048576).toFixed(2),
        generator: root.getAsset().generator ?? '',
      });
    } catch (e) { row.error = String(e.message ?? e).slice(0, 200); }
    rows.push(row);
    if (++i % 50 === 0) console.log(`${lib.id}: ${i}/${files.length}`);
  }
  out.libraries[lib.id] = rows;
  console.log(`✓ ${lib.id}: ${rows.length} file, lỗi ${rows.filter(r => r.error).length}`);
}
mkdirSync(path.join(REPO, 'assets/catalog'), { recursive: true });
writeFileSync(path.join(REPO, 'assets/catalog/audit.json'), JSON.stringify(out, null, 1));
console.log('→ assets/catalog/audit.json');
