/**
 * Pipeline tối ưu asset cho game (glTF-Transform 4.5 + meshoptimizer + sharp):
 *  1. Chuẩn hoá xe: đơn vị mét (sửa model cm/mm), gốc ở giữa đáy, thân dài theo +Z, đầu xe hướng +Z (đoán theo hình
 *     học: khoang cabin lệch về đuôi với ô tô, ghi đông cao ở đầu với xe hai bánh; sửa tay bằng `flip`).
 *  2. Giảm draw call: palette (gộp vật liệu chỉ có màu thành 1 texture bảng màu) → flatten → join (gộp mesh cùng vật
 *     liệu) → weld/dedup/prune.
 *  3. LOD: LOD0 giới hạn tam giác, LOD1 ≈ 12% (meshopt simplifier, giữ viền UV/attribute).
 *  4. Nén: texture WebP (resize), quantize, EXT_meshopt_compression (giải nén nhanh hơn Draco ~10×, dung lượng sau
 *     gzip tương đương) — phù hợp stream liên tục; Babylon giải nén trong worker.
 *  5. Thư viện người: giữ nguyên (đã Draco + KTX2/WebP — dạng tốt nhất), chỉ chép + kiểm.
 * Đầu ra: apps/web/public/assets/optimized/** + index.json (runtime đọc), báo cáo dung lượng trước/sau.
 *   node tools/assets/optimize.mjs [--only vehicles|scooters|humans|library] [--force]
 * `--only library`: nén TOÀN BỘ thư viện chưa nén (vehicles/buildings) sang models-optimized/ (giữ tên file).
 */
import { getBounds } from '@gltf-transform/core';
import { dedup, flatten, join, palette, prune, quantize, simplify, textureCompress, weld, meshopt, resample } from '@gltf-transform/functions';
import { existsSync, mkdirSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createIO, MeshoptEncoder, MeshoptSimplifier, MODELS, REPO, fileSize, glbFiles, manifest } from './lib.mjs';
import { CLASSES, VEHICLES, SCOOTERS } from './vehicles.mjs';

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const force = process.argv.includes('--force');
const OUT = path.join(REPO, 'apps/web/public/assets/optimized');
const io = await createIO();
const indexFile = path.join(OUT, 'index.json');
const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : { version: 1, vehicles: [], scooters: [], humans: [] };
const report = [];
const mb = b => (b / 1048576).toFixed(2);

/** vị trí đỉnh thế giới của toàn scene (để đoán hướng) */
function worldPoints(doc, step = 7) {
  const pts = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const a = prim.getAttribute('POSITION'); if (!a) continue;
      const v = [0, 0, 0];
      for (let i = 0; i < a.getCount(); i += step) {
        a.getElement(i, v);
        pts.push([m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]);
      }
    }
  }
  return pts;
}

/** bọc toàn scene vào một node gốc với phép biến đổi chuẩn hoá; trả thông số */
function normalizeVehicle(doc, cls, flip) {
  const root = doc.getRoot(), scene = root.getDefaultScene() ?? root.listScenes()[0];
  let b = getBounds(scene), size = b.max.map((v, k) => v - b.min[k]);
  if (!size.every(Number.isFinite) || Math.max(...size) <= 0) throw Error('bounds rỗng');
  // đơn vị: cm / mm
  let unit = 1; const L0 = Math.max(...size);
  if (L0 > 6000) unit = .001; else if (L0 > 60) unit = .01;
  const longX = size[0] > size[2];
  const wrap = doc.createNode('vn_root');
  for (const child of scene.listChildren()) { scene.removeChild(child); wrap.addChild(child); }
  scene.addChild(wrap);
  // xoay để thân dài theo Z
  const yaw0 = longX ? Math.PI / 2 : 0;
  const setTRS = (scale, yaw, t = [0, 0, 0]) => { wrap.setScale([scale, scale, scale]); wrap.setRotation([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]); wrap.setTranslation(t); };
  setTRS(unit, yaw0);
  b = getBounds(scene); size = b.max.map((v, k) => v - b.min[k]);
  // tỉ lệ sai lệch nhiều so với lớp xe (model đồ chơi/thu nhỏ) ⇒ đưa về chiều dài chuẩn
  const target = CLASSES[cls].length; let scale = unit;
  if (size[2] < target * .6 || size[2] > target * 1.6) scale = unit * target / size[2];
  setTRS(scale, yaw0);
  // đoán đầu xe: vùng cao (cabin) của ô tô lệch về đuôi; xe hai bánh: phần cao (ghi đông) ở đầu
  const pts = worldPoints(doc); b = getBounds(scene);
  const h = b.max[1] - b.min[1], zc = (b.max[2] + b.min[2]) / 2;
  const top = pts.filter(p => p[1] > b.min[1] + h * .72);
  const zTop = top.reduce((s, p) => s + p[2], 0) / Math.max(1, top.length) - zc;
  const shape = CLASSES[cls].shape;
  let frontSign = shape === 'two-wheel' ? Math.sign(zTop) || 1 : shape === 'box' ? 1 : -(Math.sign(zTop) || 1);
  if (flip) frontSign = -frontSign;
  const yaw = yaw0 + (frontSign < 0 ? Math.PI : 0);
  setTRS(scale, yaw);
  b = getBounds(scene);
  wrap.setTranslation([-(b.max[0] + b.min[0]) / 2, -b.min[1], -(b.max[2] + b.min[2]) / 2]);
  b = getBounds(scene);
  return { size: b.max.map((v, k) => +(v - b.min[k]).toFixed(3)), unit, scaled: scale !== unit, frontSign, zTop: +zTop.toFixed(3) };
}

const countTris = doc => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);
const countPrims = doc => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().length, 0);

/**
 * Kính xe: bỏ KHR_materials_transmission/volume (Babylon dựng "opaqueSceneTexture" — render lại TOÀN BỘ cảnh mỗi frame
 * chỉ vì tồn tại một vật liệu truyền sáng; đo: +8,6 ms/frame) → kính alpha-blend mỏng, gần như cùng vẻ ngoài.
 */
function glassToAlpha(doc) {
  let n = 0;
  for (const m of doc.getRoot().listMaterials()) {
    const tr = m.getExtension('KHR_materials_transmission');
    if (!tr) continue;
    const f = tr.getTransmissionFactor?.() ?? 1;
    m.setExtension('KHR_materials_transmission', null); m.setExtension('KHR_materials_volume', null);
    const c = m.getBaseColorFactor(); m.setBaseColorFactor([c[0], c[1], c[2], Math.min(c[3], 1 - .7 * f)]);
    m.setAlphaMode('BLEND'); m.setRoughnessFactor(Math.min(m.getRoughnessFactor(), .08)); n++;
  }
  return n;
}

async function finish(doc, { maxTex, lodRatio, maxTris }) {
  glassToAlpha(doc);
  await doc.transform(dedup(), prune(), palette({ min: 2 }), flatten(), join({ keepNamed: false }), weld(), dedup(), prune());
  const tris = countTris(doc);
  if (maxTris && tris > maxTris) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: maxTris / tris, error: .002, lockBorder: false }), prune());
  if (lodRatio) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: lodRatio, error: .02, lockBorder: false }), weld(), prune());
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [maxTex, maxTex], quality: 82 }),
    resample(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
}

async function vehicles() {
  mkdirSync(path.join(OUT, 'vehicles'), { recursive: true });
  index.vehicles = [];
  for (const v of VEHICLES) {
    const src = path.join(MODELS, 'vehicles-200', v.file), id = v.file.replace(/\.glb$/, '').replace(/^sim-sim-models-pack\d-(id-)?/, '');
    const out0 = path.join(OUT, 'vehicles', `${id}.glb`), out1 = path.join(OUT, 'vehicles', `${id}.lod1.glb`);
    try {
      const doc = await io.read(src), before = { bytes: fileSize(src), tris: countTris(doc), prims: countPrims(doc) };
      const norm = normalizeVehicle(doc, v.cls, v.flip);
      const lod1 = await io.readBinary(await io.writeBinary(doc)); // bản sao sau chuẩn hoá
      await finish(doc, { maxTex: 1024, maxTris: v.cls === 'bus' ? 60000 : 45000 });
      await io.write(out0, doc);
      await finish(lod1, { maxTex: 256, lodRatio: Math.min(.5, 4000 / Math.max(1, before.tris)) });
      await io.write(out1, lod1);
      const after = { bytes: fileSize(out0), lod1Bytes: fileSize(out1), tris: countTris(doc), lod1Tris: countTris(lod1), prims: countPrims(doc) };
      index.vehicles.push({ id, cls: v.cls, file: `vehicles/${id}.glb`, lod1: `vehicles/${id}.lod1.glb`, size: norm.size, tris: after.tris, lod1Tris: after.lod1Tris, prims: after.prims, weight: CLASSES[v.cls].weight, source: v.file });
      report.push(`${id.padEnd(30)} ${v.cls.padEnd(9)} ${mb(before.bytes)}MB/${before.tris}t/${before.prims}p → ${mb(after.bytes)}MB/${after.tris}t/${after.prims}p · LOD1 ${mb(after.lod1Bytes)}MB/${after.lod1Tris}t · ${norm.size.join('×')} m${norm.unit !== 1 ? ` (đơn vị ×${norm.unit})` : ''}${norm.scaled ? ' (chỉnh tỉ lệ)' : ''} đầu=${norm.frontSign > 0 ? '+' : '−'}`);
      console.log('✓', report[report.length - 1]);
    } catch (e) { console.warn('✗', v.file, e.message); report.push(`✗ ${v.file}: ${e.message}`); }
  }
}

async function scooters() {
  mkdirSync(path.join(OUT, 'vehicles'), { recursive: true });
  index.scooters = [];
  for (const s of SCOOTERS) {
    const src = path.join(MODELS, 'vehicles-200', s.file);
    for (const hue of s.variants) {
      const doc = await io.read(src), id = `scooter-vario-h${hue}`;
      const norm = normalizeVehicle(doc, 'scooter', false);
      // biến thể màu: xoay hue texture (lốp/đen/xám không đổi vì độ bão hoà thấp)
      if (hue) for (const t of doc.getRoot().listTextures()) {
        const img = t.getImage(); if (!img) continue;
        t.setImage(new Uint8Array(await sharp(Buffer.from(img)).modulate({ hue }).png().toBuffer())).setMimeType('image/png');
      }
      await finish(doc, { maxTex: 512 });
      const out = path.join(OUT, 'vehicles', `${id}.glb`); await io.write(out, doc);
      index.scooters.push({ id, file: `vehicles/${id}.glb`, size: norm.size, tris: countTris(doc), source: s.file, hue });
      console.log('✓', id, norm.size.join('×'), mb(fileSize(out)), 'MB');
    }
  }
}

/** người: đã ở dạng tốt nhất (Draco + KTX2/WebP); chép bộ rig Bip01 dùng cho đám đông + metadata */
async function humans() {
  mkdirSync(path.join(OUT, 'humans'), { recursive: true });
  const man = manifest('humans-100'), audit = JSON.parse(readFileSync(path.join(REPO, 'assets/catalog/audit.json'), 'utf8')).libraries.humans;
  index.humans = [];
  for (const m of man) {
    const a = audit.find(r => r.file === m.file);
    if (!a || a.rig !== 'biped') continue; // đám đông: rig Bip01 nhẹ (≈3–4k tam giác); rig Hips/Spine (36–68k) dành cho nhân vật chính truyện
    copyFileSync(path.join(MODELS, 'humans-100', m.file), path.join(OUT, 'humans', m.file));
    index.humans.push({ id: m.id, file: `humans/${m.file}`, gender: m.gender, age: m.age, region: m.region, outfit: m.outfit, tris: a.tris, joints: a.joints });
  }
  console.log('✓ humans', index.humans.length);
}

/** nén toàn bộ thư viện chưa nén (giữ tên, thư mục song song models-optimized/) — chỉ đổi định dạng, không chuẩn hoá */
async function library() {
  const audit = JSON.parse(readFileSync(path.join(REPO, 'assets/catalog/audit.json'), 'utf8')).libraries;
  let inB = 0, outB = 0, n = 0;
  for (const [lib, dir] of [['vehicles', 'vehicles-200'], ['buildings', 'buildings-furniture'], ['humans', 'humans-100']]) {
    const dst = path.join(REPO, 'models-optimized', dir); mkdirSync(dst, { recursive: true });
    for (const row of audit[lib]) {
      const src = path.join(MODELS, dir, row.file), out = path.join(dst, row.file);
      if (row.error || (!force && existsSync(out))) continue;
      if (row.compressed.draco || row.compressed.meshopt) { copyFileSync(src, out); continue; } // đã nén
      try {
        const doc = await io.read(src);
        await doc.transform(dedup(), prune(), weld(),
          textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [2048, 2048], quality: 85 }),
          quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
        await io.write(out, doc); inB += row.bytes; outB += fileSize(out); n++;
        if (n % 50 === 0) console.log(`${lib}: ${n} file, ${mb(inB)} → ${mb(outB)} MB`);
      } catch (e) { console.warn('✗', row.file, e.message); }
    }
  }
  report.push(`Thư viện: nén ${n} file chưa nén, ${mb(inB)} MB → ${mb(outB)} MB`);
  for (const lib of ['vehicles-200', 'buildings-furniture', 'humans-100']) copyFileSync(path.join(MODELS, lib, 'manifest.json'), path.join(REPO, 'models-optimized', lib, 'manifest.json'));
}

if (!only || only === 'vehicles') await vehicles();
if (!only || only === 'scooters') await scooters();
if (!only || only === 'humans') await humans();
if (only === 'library') await library();
if (only !== 'library') writeFileSync(indexFile, JSON.stringify(index, null, 1));
writeFileSync(path.join(REPO, `assets/catalog/optimize-${only ?? 'game'}.txt`), report.join('\n') + '\n');
console.log(`→ ${only === 'library' ? 'models-optimized/' : indexFile}`);
