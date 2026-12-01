/** Thời gian JS mỗi frame của từng phần đời sống đô thị (sim xe, renderer xe, sim người, crowd) + render. */
import { chromium } from 'playwright-core';
import path from 'node:path';
const exe = path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.addInitScript(o => { localStorage.setItem('vn.settings', JSON.stringify({ showStats: true, tier: 'high' })); localStorage.setItem('vn.perf', o); }, process.env.OFF ?? '');
await page.goto(process.argv[2] ?? 'http://127.0.0.1:5190/');
await page.getByRole('button', { name: /CHƠI NGAY/ }).click(); await page.locator('.chapter-card').first().click();
await page.waitForSelector('.hud', { timeout: 120000 }); await page.waitForTimeout(5000);
for (const k of (process.env.SPOTS ?? ',Digit3').split(',')) {
  if (k) { await page.mouse.click(800, 450); await page.keyboard.press(k); await page.waitForTimeout(9000); }
  console.log(k || 'spawn', await page.evaluate(async () => {
    const rt = window.__vn, l = rt.life, sc = rt.scene, acc = {}; let n = 0; if (!l) { const ob = sc.onAfterRenderObservable.add(() => n++); let r0 = 0; const f = sc.render.bind(sc); sc.render = (...a) => { const t = performance.now(); f(...a); r0 += performance.now() - t; }; await new Promise(r => setTimeout(r, 4000)); delete sc.render; sc.onAfterRenderObservable.remove(ob); return `render ${(r0 / n).toFixed(2)}ms · GPU ${rt.quality.gpuMs.toFixed(1)} · draws ${sc.getEngine()._drawCalls.current} · fps ${(n / 4).toFixed(0)}`; }
    const wrap = (o, name, label) => { const f = o[name].bind(o); o[name] = (...a) => { const t = performance.now(); const r = f(...a); acc[label] = (acc[label] ?? 0) + performance.now() - t; return r; }; return () => { delete o[name]; }; };
    const un = [wrap(l.traffic, 'update', 'trafficSim'), wrap(l.trafficView, 'update', 'trafficView'), wrap(l.peds, 'update', 'pedSim'), wrap(l.crowd, 'update', 'crowd'), wrap(l, 'update', 'life'), wrap(sc, 'render', 'render')];
    const ob = sc.onAfterRenderObservable.add(() => n++);
    await new Promise(r => setTimeout(r, 4000)); sc.onAfterRenderObservable.remove(ob); un.forEach(f => f());
    return Object.entries(acc).map(([k, v]) => `${k} ${(v / n).toFixed(2)}ms`).join(' · ') + ` · GPU ${rt.quality.gpuMs.toFixed(1)} · draws ${sc.getEngine()._drawCalls.current} · fps ${(n / 4).toFixed(0)}`;
  }));
}
if (!process.env.OFF) {
  const m = (label, setup) => page.evaluate(async ([label, setup]) => {
    const rt = window.__vn, sc = rt.scene, c = rt.life.crowd, tv = rt.life.trafficView; eval(setup); await new Promise(r => setTimeout(r, 700));
    let n = 0, r0 = 0; const f = sc.render.bind(sc); sc.render = (...a) => { const t = performance.now(); f(...a); r0 += performance.now() - t; n++; };
    await new Promise(r => setTimeout(r, 3500)); delete sc.render;
    return `${label.padEnd(22)} render ${(r0 / n).toFixed(1)} ms · GPU ${rt.quality.gpuMs.toFixed(1)} · draws ${sc.getEngine()._drawCalls.current} · fps ${(n / 3.5).toFixed(0)} · skinned ${c.skinned} vis ${c.visible} casters ${rt.env.shadows.getShadowMap().renderList.length}`;
  }, [label, setup]);
  for (const [l, s2] of [['đầy đủ', ''], ['không bóng NPC', 'c.realShadows = 0;'], ['không skinned', 'c.skinnedDistance = .01;'], ['ẩn đám đông', 'c.visibleDistance = 0;'], ['ẩn xe', 'c.visibleDistance = 85; c.skinnedDistance = 16; c.realShadows = 4; tv.drawDistance = 0;'], ['ẩn cả hai', 'c.visibleDistance = 0;'], ['xe LOD 20m', 'c.visibleDistance = 85; tv.drawDistance = 240; tv.lodDistance = 20;'], ['đầy đủ lại', 'tv.lodDistance = 45;']]) console.log(await m(l, s2));
}
await browser.close();
