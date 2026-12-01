/** Chia đôi chi phí "ẩn" của đời sống đô thị: với mỗi tổ hợp OFF, ẩn mọi xe/người rồi đo FPS (phiên mới cho mỗi lần). */
import { chromium } from 'playwright-core';
import path from 'node:path';
const exe = path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
for (const off of (process.env.OFFS ?? 'life|traffic,crowd,chars|traffic,crowd|crowd,chars|traffic|crowd|').split('|')) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('console', m => { if (m.type() === 'warning' && /MB |\[\[/.test(m.text())) console.log(m.text()); });
  await page.addInitScript(o => { localStorage.setItem('vn.settings', JSON.stringify({ showStats: true, tier: 'high' })); localStorage.setItem('vn.perf', o); if (o === 'LIST') { localStorage.setItem('vn.perf', ''); localStorage.setItem('listTex', '1'); } }, off);
  await page.goto(process.argv[2] ?? 'http://127.0.0.1:5190/');
  await page.getByRole('button', { name: /CHƠI NGAY/ }).click(); await page.locator('.chapter-card').first().click();
  await page.waitForSelector('.hud', { timeout: 120000 }); await page.waitForTimeout(5000);
  if (process.env.TP) { await page.mouse.click(800, 450); await page.keyboard.press(process.env.TP); await page.waitForTimeout(10000); }
  console.log(`OFF=[${off}]`.padEnd(28), await page.evaluate(async () => {
    const rt = window.__vn, sc = rt.scene, l = rt.life;
    if (!localStorage.getItem('keepVisible')) { if (l?.crowd) l.crowd.visibleDistance = 0; if (l?.trafficView) l.trafficView.drawDistance = 0; }
    await new Promise(r => setTimeout(r, 1000));
    let ms = 0, n = 0; const o2 = sc.render; sc.render = function (...a) { const t0 = performance.now(); o2.apply(sc, a); ms += performance.now() - t0; n++; };
    await new Promise(r => setTimeout(r, 4000)); sc.render = o2;
    const e = sc.getEngine(); let tb = 0; for (const t of e.getLoadedTexturesCache()) { const px = (t.width || 0) * (t.height || 0) * (t.depth || 1) * (t.isCube ? 6 : 1); tb += px * (t.type === 1 ? 16 : t.type === 2 ? 8 : 4) * (t.generateMipMaps ? 1.33 : 1) * Math.max(1, t.samples || 1); }
    let gb = 0; for (const g of sc.geometries) { for (const k of g.getVerticesDataKinds()) { const vb = g.getVertexBuffer(k); gb += (vb?.getData?.()?.byteLength ?? (vb?.getData?.()?.length ?? 0) * 4); } gb += (g.getIndices()?.length ?? 0) * 4; }
    if (localStorage.getItem('listTex')) { const rows = e.getLoadedTexturesCache().map(t => [((t.width * t.height * (t.depth || 1) * (t.isCube ? 6 : 1)) * (t.type === 1 ? 16 : t.type === 2 ? 8 : 4) * (t.generateMipMaps ? 1.33 : 1)) / 2 ** 20, `${t.width}x${t.height}${t.depth > 1 ? 'x' + t.depth : ''} type${t.type} fmt${t.format} ${String(t.url || t.label || '').slice(-60)} refs${t._references}`]); rows.sort((a, b) => b[0] - a[0]); console.warn(rows.slice(0, 30).map(r => r[0].toFixed(1) + ' MB ' + r[1]).join(String.fromCharCode(10))); const byUrl = {}; for (const t of e.getLoadedTexturesCache()) { const u = String(t.url || t.label || ''); const k = /vehicles/.test(u) ? 'vehicles' : /humans/.test(u) ? 'humans' : /scooter|vario|vehicles-200/.test(u) ? 'scooter' : u ? u.replace(/[0-9a-f]{8,}|\d+/g, '#').slice(0, 30) : `?${t.width}x${t.height}t${t.type}${t.isCube ? 'cube' : ''}${t.generateMipMaps ? 'mip' : ''}`; const mb = (t.width * t.height * (t.depth || 1) * (t.isCube ? 6 : 1)) * (t.type === 1 ? 16 : t.type === 2 ? 8 : 4) * (t.generateMipMaps ? 1.33 : 1) / 2 ** 20; const r = byUrl[k] ?? [0, 0]; r[0]++; r[1] += mb; byUrl[k] = r; } console.warn('[[' + Object.entries(byUrl).sort((a, b) => b[1][1] - a[1][1]).slice(0, 25).map(([k, [n, mb]]) => `${k} ×${n} ${mb.toFixed(0)}MB`).join(' | ')); }
    const gpuMem = `VRAM~ tex ${(tb / 2 ** 20).toFixed(0)} MB (${e.getLoadedTexturesCache().length}) · geo ${(gb / 2 ** 20).toFixed(0)} MB`;
    return gpuMem + ` · render ${(ms / n).toFixed(1)} ms · GPU ${rt.quality.gpuMs.toFixed(1)} · fps ${(n / 4).toFixed(0)} · mat ${sc.materials.length} tex ${sc.textures.length} geo ${sc.geometries.length} skel ${sc.skeletons.length}`;
  }));
  await page.close();
}
await browser.close();
