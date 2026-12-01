/** Hồ sơ CPU (CDP) 4 s trong game: tổng self-time theo hàm/tệp — tìm điểm nóng JS. OFF=<vn.perf> */
import { chromium } from 'playwright-core';
import path from 'node:path';
const exe = path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.addInitScript(o => { localStorage.setItem('vn.settings', JSON.stringify({ showStats: true, tier: 'high' })); localStorage.setItem('vn.perf', o); }, process.env.OFF ?? '');
await page.goto(process.argv[2] ?? 'http://127.0.0.1:5190/');
await page.getByRole('button', { name: /CHƠI NGAY/ }).click(); await page.locator('.chapter-card').first().click();
await page.waitForSelector('.hud', { timeout: 120000 }); await page.waitForTimeout(6000);
if (process.env.SETUP) { await page.evaluate(s => { const rt = window.__vn, sc = rt.scene; eval(s); }, process.env.SETUP); await page.waitForTimeout(1500); }
if (process.env.STATE) { console.log(await page.evaluate(() => { const rt = window.__vn, sc = rt.scene, e = sc.getEngine(), sm = rt.env.shadows; const cam = sc.activeCamera;
  return JSON.stringify({ hw: e.getHardwareScalingLevel(), w: e.getRenderWidth(), h: e.getRenderHeight(), csm: [sm.mapSize ?? sm.getShadowMap().getSize().width, sm.numCascades, sm.getShadowMap().refreshRate, sm.shadowMaxZ, sm.lambda, sm.filter, sm.filteringQuality], casters: sm.getShadowMap().renderList.length,
    rtts: sc.customRenderTargets.length + (cam.customRenderTargets?.length ?? 0), pps: cam._postProcesses.filter(Boolean).map(p => p.name + ':' + p.width + 'x' + p.height), env: !!sc.environmentTexture, fog: sc.fogMode, ip: [sc.imageProcessingConfiguration.toneMappingEnabled, sc.imageProcessingConfiguration.exposure], camMaxZ: cam.maxZ, camMinZ: cam.minZ, fov: cam.fov,
    camPos: cam.globalPosition.asArray().map(v => v.toFixed(1)), hour: rt.hour, msaa: rt.env.pipeline?.samples, fxaa: rt.env.pipeline?.fxaaEnabled, bloom: rt.env.pipeline?.bloomEnabled, onBefore: sc.onBeforeRenderObservable.observers.length, onAfter: sc.onAfterRenderObservable.observers.length, beforeCam: sc.onBeforeCameraRenderObservable.observers.length, unfrozen: (() => { const m = {}; for (const x of sc.materials) if (!x.isFrozen) { const k = x.getClassName() + ':' + x.name.replace(/\d+/g, '#').slice(0, 30); m[k] = (m[k] ?? 0) + 1; } return m; })(), active: sc.getActiveMeshes().length, names: (() => { const a = sc.getActiveMeshes(), m = {}; for (let i = 0; i < a.length; i++) { const k = a.data[i].name.replace(/\d+/g, '#'); m[k] = (m[k] ?? 0) + 1; } return m; })(), tris: sc.getActiveIndices?.() });
})); }
const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
await page.waitForTimeout(4000);
const { profile } = await cdp.send('Profiler.stop');
const dt = []; for (let i = 0; i < profile.timeDeltas.length; i++) dt.push(profile.timeDeltas[i]);
const self = new Map(), byId = new Map(profile.nodes.map(n => [n.id, n]));
for (let i = 0; i < profile.samples.length; i++) { const n = byId.get(profile.samples[i]); const f = n.callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').slice(-2).join('/').replace(/\?.*/, '')}:${f.lineNumber}`; self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0)); }
const total = [...self.values()].reduce((a, b) => a + b, 0);
const byFile = new Map(); for (const [k, v] of self) { const f = k.split(' ')[1]?.split(':')[0] ?? '?'; byFile.set(f, (byFile.get(f) ?? 0) + v); }
console.log(`OFF=[${process.env.OFF ?? ''}] tổng ${(total / 1e3).toFixed(0)} ms`);
console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => `${(v / 4e3).toFixed(2).padStart(6)} ms/s  ${k}`).join('\n'));
console.log('--- theo tệp'); console.log([...byFile].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => `${(v / total * 100).toFixed(1).padStart(5)}%  ${k}`).join('\n'));
await browser.close();
