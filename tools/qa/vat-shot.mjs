/** Ảnh kiểm tra NPC xa (VAT): 3 khung cách nhau 0,35 s, phóng to vùng giữa — chân phải đổi tư thế khi đi. */
import { chromium } from 'playwright-core';
import path from 'node:path';
const exe = path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe');
const out = process.argv[2] ?? 'qa-out';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('console:', m.text().slice(0, 200)); });
await page.addInitScript(() => { localStorage.setItem('vn.settings', JSON.stringify({ showStats: true, tier: 'high' })); });
await page.goto(process.argv[3] ?? 'http://127.0.0.1:5190/');
await page.getByRole('button', { name: /CHƠI NGAY/ }).click(); await page.locator('.chapter-card').first().click();
await page.waitForSelector('.hud', { timeout: 120000 });
if (!(await page.locator('.stats').count())) await page.keyboard.press('F3'); // khung thông số bật bằng F3 await page.waitForTimeout(8000);
console.log(await page.evaluate(() => { const rt = window.__vn, c = rt.life.crowd; c.skinnedDistance = 0.01; const f = rt.scene.materials.filter(m => m.isFrozen).length; return `frozen ${f}/${rt.scene.materials.length}`; }));
await page.waitForTimeout(800);
console.log(await page.evaluate(async () => {
  const rt = window.__vn, sc = rt.scene, mgrs = new Set();
  for (const m of sc.meshes) if (m.bakedVertexAnimationManager && m.isEnabled() && m.thinInstanceCount > 0) mgrs.add(m.bakedVertexAnimationManager);
  let binds = 0, frames = 0; const seen = new Map();
  for (const g of mgrs) { const o = g.bind.bind(g); g.bind = (e, i) => { binds++; seen.set(g, (seen.get(g) ?? 0) + 1); return o(e, i); }; }
  const ob = sc.onAfterRenderObservable.add(() => frames++);
  await new Promise(r => setTimeout(r, 2000)); sc.onAfterRenderObservable.remove(ob);
  const per = [...mgrs].map(g => ((seen.get(g) ?? 0) / frames).toFixed(1));
  return `VAT managers đang vẽ ${mgrs.size} · bind/frame mỗi manager: ${per.join(' ')} · frames ${frames} · materials frozen ${sc.materials.filter(m => m.isFrozen).length}`;
}));
for (let i = 0; i < 3; i++) { await page.screenshot({ path: `${out}/vat-${i}.png`, clip: { x: 560, y: 220, width: 480, height: 330 } }); await page.waitForTimeout(350); }
await page.screenshot({ path: `${out}/vat-full.png` });
for (const k of ['Digit2', 'Digit3', 'Digit5']) {
  await page.mouse.click(800, 450); await page.keyboard.press(k); await page.waitForTimeout(9000);
  await page.screenshot({ path: `${out}/vat-${k}.png` });
  console.log(k, await page.locator('.stats').textContent().then(t => /người [\d/]+/.exec(t)?.[0]));
}
await browser.close();
