/**
 * Animation cho đám đông: gom 58 model rig Bip01 theo CHỮ KÝ tư thế nghỉ (xoay cục bộ các xương chính, làm tròn 1°)
 * — model cùng chữ ký dùng chung một file animation đã retarget (male-adult-* lệch 0°, nhóm nữ lệch 11° so với nam).
 * Ghi apps/web/public/assets/generated/anim/biped-<sig>.anim.json + index.json { model → file }.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { readGlb, restPose } from './gltf.mjs';

const DIR = 'models/humans-100', OUT = 'apps/web/public/assets/generated/anim';
const KEY = ['Bip01 Pelvis', 'Bip01 Spine', 'Bip01 Spine1', 'Bip01 Spine2', 'Bip01 Neck', 'Bip01 Head', 'Bip01 L Clavicle', 'Bip01 L UpperArm', 'Bip01 L Forearm', 'Bip01 L Hand',
  'Bip01 L Thigh', 'Bip01 L Calf', 'Bip01 L Foot', 'Bip01 R Clavicle', 'Bip01 R UpperArm', 'Bip01 R Thigh', 'Bip01 R Calf', 'Bip01 R Foot'];
const groups = new Map();
for (const f of readdirSync(DIR).filter(f => f.endsWith('.glb'))) {
  let d; try { d = readGlb(path.join(DIR, f)); } catch { continue; }
  if (!d.byName.has('Bip01 Pelvis')) continue;
  const r = restPose(d);
  const sig = createHash('sha1').update(KEY.map(n => { const q = r[d.byName.get(n)]?.r ?? [0, 0, 0, 1]; return q.map(v => Math.round(v * 60)).join(','); }).join('|')).digest('hex').slice(0, 10);
  const g = groups.get(sig) ?? []; g.push(f); groups.set(sig, g);
}
mkdirSync(OUT, { recursive: true });
const index = { version: 1, groups: {}, models: {} };
for (const [sig, files] of groups) {
  const rep = files.includes('male-adult-10.glb') ? 'male-adult-10.glb' : files[0], out = `${OUT}/biped-${sig}.anim.json`;
  execFileSync(process.execPath, ['tools/retarget/retarget.mjs', 'models/mock/Xbot.glb', path.join(DIR, rep), out], { stdio: 'pipe' });
  index.groups[sig] = { file: `biped-${sig}.anim.json`, representative: rep, models: files.length };
  for (const f of files) index.models[f.replace(/\.glb$/, '')] = `biped-${sig}.anim.json`;
  console.log(`✓ nhóm ${sig}: ${files.length} model (đại diện ${rep})`);
}
writeFileSync(`${OUT}/index.json`, JSON.stringify(index, null, 1));
