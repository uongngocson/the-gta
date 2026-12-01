/**
 * Thư viện model gốc (1,1 GB) không nằm trong git. File này ghi/kiểm SHA-256 của từng GLB vào models/MANIFEST.sha256
 * để phát hiện mất/hỏng file. `--write` tạo mới, mặc định/`--verify` đối chiếu.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', process.env.MODELS_DIR ?? 'models');
const LIST = path.join(ROOT, 'MANIFEST.sha256');
async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p)); else if (e.name.endsWith('.glb')) out.push(p);
  }
  return out;
}
const hash = p => new Promise((res, rej) => { const h = createHash('sha256'); createReadStream(p).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
const files = (await walk(ROOT)).sort();
if (process.argv.includes('--write')) {
  const lines = [];
  for (const f of files) lines.push(`${await hash(f)}  ${path.relative(ROOT, f).replaceAll('\\', '/')}`);
  await writeFile(LIST, lines.join('\n') + '\n');
  console.log(`Ghi ${lines.length} file vào ${LIST}`);
} else {
  const expected = new Map((await readFile(LIST, 'utf8')).trim().split('\n').map(l => { const [h, ...n] = l.split('  '); return [n.join('  '), h]; }));
  let bad = 0;
  for (const [name, h] of expected) {
    const p = path.join(ROOT, name);
    const actual = await hash(p).catch(() => null);
    if (actual !== h) { bad++; console.error(`✗ ${name}: ${actual ? 'sai hash' : 'thiếu file'}`); }
  }
  console.log(bad ? `${bad}/${expected.size} file lỗi` : `✓ ${expected.size} file khớp`);
  process.exit(bad ? 1 : 0);
}
