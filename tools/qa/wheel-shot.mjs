/** Kiểm tra bánh xe lăn: số mẫu có bánh, lỗi shader, và 2 ảnh cận một xe đang chạy (cách 0,15 s). [backend] */
import { chromium } from 'playwright-core';
import path from 'node:path';
const exe = path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe');
const out = process.argv[2] ?? 'qa-out', backend = process.argv[3] ?? 'webgl2';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('console', m => { if (m.type() === 'error' || /shader|WGSL|compile/i.test(m.text())) errs.push(m.text().slice(0, 300)); }); page.on('pageerror', e => errs.push(e.message));
await page.addInitScript(b => { localStorage.setItem('vn.settings', JSON.stringify({ showStats: true, tier: 'high', backend: b })); }, backend);
await page.goto('http://127.0.0.1:5190/');
await page.getByRole('button', { name: /CHƠI NGAY/ }).click(); await page.locator('.chapter-card').first().click();
await page.waitForSelector('.hud', { timeout: 150000 }); await page.mouse.click(640, 360); await page.keyboard.press('Digit3'); await page.waitForTimeout(9000);
console.log(backend, await page.evaluate(() => {
  const rt = window.__vn, tv = rt.life.trafficView, t = rt.life.traffic;
  // đặt camera cận ô tô gần nhất đang chạy
  let best = -1, bd = 1e9; for (let i = 0; i < t.count; i++) { if (t.kind[i] === 0 || t.v[i] < 3) continue; const d = Math.hypot(t.x[i] - rt.player.x, t.z[i] - rt.player.z); if (d < bd) { bd = d; best = i; } }
  window.__car = t.id[best];
  return `mẫu có bánh lăn: ${tv.wheelTemplates}/${tv.templates.length} · xe gần nhất cách ${bd.toFixed(0)} m`;
}));
for (let k = 0; k < 2; k++) {
  await page.evaluate(() => { const rt = window.__vn, t = rt.life.traffic; let i = 0; for (; i < t.count; i++) if (t.id[i] === window.__car) break; if (i >= t.count) return;
    const yaw = t.yaw[i], sx = Math.sin(yaw), cz = Math.cos(yaw);
    rt.player.place(t.x[i] + cz * 4.5, t.y[i], t.z[i] - sx * 4.5, yaw - Math.PI / 2); rt.camera.yaw = yaw - Math.PI / 2; });
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${out}/wheel-${backend}-${k}.png` });
}
console.log('lỗi:', errs.length, errs.slice(0, 5).join(' | '));
await browser.close();
