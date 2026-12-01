/**
 * Kiểm thử đầu-cuối trên Chrome thật (Playwright): Home → chọn chương → tải → đi bộ trong xóm Kênh Tẻ → ảnh chụp
 * nhiều góc → thông số hiệu năng → dịch chuyển tới địa danh. Chỉ chạy trên 127.0.0.1.
 *   node tools/qa/n2n.mjs [url] [thư-mục-ra] [webgpu|webgl2]
 * CHROME_PATH: đường dẫn Chrome (mặc định tìm ở vị trí cài đặt chuẩn của hệ điều hành).
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [URL_ = 'http://127.0.0.1:5190/', OUT = 'qa-out/n2n', BACKEND = 'webgpu'] = process.argv.slice(2);
const candidates = [process.env.CHROME_PATH, process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
const executablePath = candidates.find(p => existsSync(p));
if (!executablePath) throw Error('Không tìm thấy Chrome — đặt CHROME_PATH');
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath, headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [], logs = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { const t = `${m.type()}: ${m.text()}`; logs.push(t); if (m.type() === 'error') errors.push(t); });
page.on('requestfailed', r => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
page.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
const report = { url: URL_, backend: BACKEND, steps: [], stats: [] };
const step = (name, extra = {}) => { report.steps.push({ name, t: Date.now(), ...extra }); console.log('•', name, Object.keys(extra).length ? JSON.stringify(extra) : ''); };

await page.addInitScript(([b, off]) => { try { localStorage.setItem('vn.settings', JSON.stringify({ backend: b, showStats: true, tier: 'high' })); localStorage.setItem('vn.perf', off); } catch {} }, [BACKEND, process.env.OFF ?? '']);
await page.goto(URL_, { waitUntil: 'networkidle' });
await page.screenshot({ path: `${OUT}/01-home.png` }); step('home');
await page.getByRole('button', { name: /CHƠI NGAY/ }).click();
await page.screenshot({ path: `${OUT}/02-chapters.png` }); step('chọn chương');
await page.locator('.chapter-card').first().click();
const t0 = Date.now();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/03-loading.png` });
await page.waitForSelector('.hud', { timeout: 120000 }).catch(() => {});
if (!(await page.locator('.stats').count())) await page.keyboard.press('F3'); // khung thông số bật bằng F3
const loadMs = Date.now() - t0;
step('đã vào game', { loadMs });
await page.waitForTimeout(2500);
const readStats = async label => {
  const txt = await page.locator('.stats').textContent().catch(() => null);
  report.stats.push({ label, txt }); return txt;
};
await page.screenshot({ path: `${OUT}/04-spawn.png` }); console.log(await readStats('spawn'));

// điều khiển: nhấp khoá chuột (headless có thể không khoá được → vẫn test di chuyển bằng phím)
await page.mouse.click(800, 450);
const hold = async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await page.waitForTimeout(ms); for (const k of keys) await page.keyboard.up(k); };
await hold(['KeyW'], 2500); await page.screenshot({ path: `${OUT}/05-walk-alley.png` }); step('đi vào hẻm chính');
await hold(['KeyW', 'ShiftLeft'], 2500); await page.screenshot({ path: `${OUT}/06-sprint.png` }); console.log(await readStats('sprint'));
await hold(['KeyA'], 900); await hold(['KeyW'], 1500); await page.screenshot({ path: `${OUT}/07-turn.png` }); step('rẽ');
// ra đường lớn: kiểm tra giao thông + người đi bộ, thử nói chuyện với NPC
await hold(['KeyW'], 6000); await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/07b-street.png` }); console.log(await readStats('street'));
let talked = false;
for (let k = 0; k < 40 && !talked; k++) {
  if (await page.locator('.prompt').isVisible().catch(() => false)) {
    step('gợi ý nói chuyện', { text: await page.locator('.prompt').textContent() });
    await page.keyboard.press('KeyE');
    talked = await page.waitForSelector('.npc-subtitle', { timeout: 4000 }).then(() => true).catch(() => false);
    if (talked) { await page.screenshot({ path: `${OUT}/07c-talk.png` }); step('hội thoại', { text: await page.locator('.npc-subtitle').textContent() }); }
  } else { await hold([k % 6 < 3 ? 'KeyW' : 'KeyA'], 500); }
}
if (!talked) {
  // đi ngẫu nhiên không gặp ai (phụ thuộc seed): đặt người chơi 1,4 m trước mặt NPC gần nhất đang đi rồi thử lại
  const placed = await page.evaluate(() => {
    const rt = window.__vn, l = rt.life; if (!l) return false;
    const pl = rt.player, peds = l.peds.peds.filter(p => p.alive && p.state === 'walk').sort((a, b) => Math.hypot(a.x - pl.x, a.z - pl.z) - Math.hypot(b.x - pl.x, b.z - pl.z));
    const p = peds[0]; if (!p) return false;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), x = p.x + fx * 1.4, z = p.z + fz * 1.4;
    pl.place(x, p.y, z, Math.atan2(p.x - x, p.z - z)); return true;
  });
  if (placed) for (let k = 0; k < 10 && !talked; k++) {
    await page.waitForTimeout(250);
    if (await page.locator('.prompt').isVisible().catch(() => false)) {
      step('gợi ý nói chuyện (đặt cạnh NPC)', { text: await page.locator('.prompt').textContent() });
      await page.keyboard.press('KeyE');
      talked = await page.waitForSelector('.npc-subtitle', { timeout: 4000 }).then(() => true).catch(() => false);
      if (talked) { await page.screenshot({ path: `${OUT}/07c-talk.png` }); step('hội thoại', { text: await page.locator('.npc-subtitle').textContent() }); }
    }
  }
}
report.talked = talked; step(talked ? 'đã nói chuyện với NPC' : 'KHÔNG gặp NPC để nói chuyện');
// Sức khoẻ đời sống đô thị: lấy mẫu 3 lần × 4 s — NPC đang "walk" mà đứng yên, xe đứng yên quá lâu = kẹt; đo FPS/khung giật
await page.evaluate(() => { const rt = window.__vn; window.__long = []; let last = performance.now();
  rt.scene.onAfterRenderObservable.add(() => { const t = performance.now(); if (t - last > 50) window.__long.push({ at: Math.round(t), ms: Math.round(t - last) }); last = t; }); });
const lifeHealth = async label => {
  const r = await page.evaluate(async () => {
    const rt = window.__vn, l = rt.life; if (!l) return null;
    const snap = () => ({ peds: new Map(l.peds.peds.filter(p => p.alive).map(p => [p.key, { x: p.x, z: p.z, st: p.state }])),
      cars: new Map(Array.from({ length: l.traffic.count }, (_, i) => [l.traffic.id[i], { x: l.traffic.x[i], z: l.traffic.z[i], v: l.traffic.v[i] }])) });
    const frames = []; let last = performance.now(); const ob = rt.scene.onAfterRenderObservable.add(() => { const t = performance.now(); frames.push(t - last); last = t; });
    const a = snap(); await new Promise(r => setTimeout(r, 4000)); const b = snap(); await new Promise(r => setTimeout(r, 4000)); const c = snap();
    rt.scene.onAfterRenderObservable.remove(ob);
    let pedsWalk = 0, pedsStuck = 0, cars = 0, carsStuck = 0;
    for (const [k, p] of a.peds) { const q = b.peds.get(k), w = c.peds.get(k); if (!q || !w) continue;
      if (p.st === 'walk' && q.st === 'walk' && w.st === 'walk') { pedsWalk++; if (Math.hypot(w.x - p.x, w.z - p.z) < .4) pedsStuck++; } }
    for (const [k, p] of a.cars) { const q = b.cars.get(k), w = c.cars.get(k); if (!q || !w) continue; cars++; if (Math.hypot(w.x - p.x, w.z - p.z) < .5) carsStuck++; }
    frames.sort((x, y) => x - y);
    const avg = frames.reduce((s, x) => s + x, 0) / frames.length, p99 = frames[Math.floor(frames.length * .99)] ?? 0, max = frames[frames.length - 1] ?? 0;
    return { pedsWalk, pedsStuck, cars, carsStuck, fps: +(1000 / avg).toFixed(1), p99Ms: +p99.toFixed(1), maxMs: +max.toFixed(1), hitches50: frames.filter(x => x > 50).length };
  });
  report.life = report.life ?? {}; report.life[label] = r; step(`đời sống ${label}`, r ?? {});
  return r;
};
await lifeHealth('đường phố');
// tua giờ: hoàng hôn & đêm
for (let i = 0; i < 2; i++) await page.keyboard.press('BracketRight');
await page.waitForTimeout(800); await page.screenshot({ path: `${OUT}/08-dusk.png` });
for (let i = 0; i < 3; i++) await page.keyboard.press('BracketRight');
await page.waitForTimeout(800); await page.screenshot({ path: `${OUT}/09-night.png` }); console.log(await readStats('night'));
for (let i = 0; i < 5; i++) await page.keyboard.press('BracketLeft');
// dịch chuyển: Chợ Bến Thành, Landmark 81
for (const [key, name] of [['Digit1', 'ben-thanh'], ['Digit4', 'landmark81']]) {
  await page.keyboard.press(key); await page.waitForTimeout(9000);
  await hold(['KeyW'], 1200); await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/10-tp-${name}.png` }); console.log(await readStats(name));
  await page.waitForTimeout(4000); await page.screenshot({ path: `${OUT}/11-tp-${name}-traffic.png` }); console.log(await readStats(name + '+4s'));
  step(`dịch chuyển ${name}`);
  await lifeHealth(name);
}
report.errors = errors; report.loadMs = loadMs;
report.longFrames = await page.evaluate(() => window.__long); console.log('khung > 50 ms:', JSON.stringify(report.longFrames));
report.logs = logs.filter(l => /error|warn|engine|render|q4|boot/i.test(l) && !/Normalized flag/.test(l)).slice(0, 80);
console.log(logs.filter(l => /\[boot\]/.test(l)).join('\n'));
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2));
const lh = Object.values(report.life ?? {}).filter(Boolean), sum = k => lh.reduce((s, r) => s + r[k], 0);
console.log(`\nĐời sống: NPC đi bộ ${sum('pedsWalk')} kẹt ${sum('pedsStuck')} · xe ${sum('cars')} đứng yên 8 s ${sum('carsStuck')} · FPS ${lh.map(r => r.fps).join(' / ')} · p99 ${lh.map(r => r.p99Ms).join(' / ')} ms · giật>50ms ${sum('hitches50')}`);
console.log(`\nLỗi: ${errors.length}`); for (const e of errors.slice(0, 20)) console.log('  ', e);
await browser.close();
