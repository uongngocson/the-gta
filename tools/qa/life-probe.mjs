/** Phân rã chi phí render theo mesh (tam giác × thể hiện, lượt vẽ) khi bật giao thông + NPC. */
import { chromium } from 'playwright-core';
import path from 'node:path';
const exe = path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('console', m => { if (/traffic|warn|error/i.test(m.type() + m.text()) && !/Normalized/.test(m.text())) console.log('console:', m.text().slice(0, 600)); });
await page.addInitScript(o => { localStorage.setItem('vn.settings', JSON.stringify({ showStats: true, tier: 'high' })); localStorage.setItem('vn.perf', o); }, process.env.OFF ?? '');
await page.goto(process.argv[2] ?? 'http://127.0.0.1:5190/');
await page.getByRole('button', { name: /CHƠI NGAY/ }).click(); await page.locator('.chapter-card').first().click();
await page.waitForSelector('.hud', { timeout: 120000 }); await page.waitForTimeout(6000);
if (!process.env.OFF) console.log(await page.evaluate(() => {
  const sc = window.__vn.scene, act = sc.getActiveMeshes(), rows = new Map();
  for (let i = 0; i < act.length; i++) {
    const m = act.data[i], inst = m.thinInstanceCount || 1, tris = (m.getTotalIndices?.() ?? 0) / 3 * inst;
    const k = m.name.replace(/_\d+$/, '').replace(/npc_\d+_\w+/, 'npc').replace(/^atlas_mesh$/, 'atlas').slice(0, 28);
    const r = rows.get(k) ?? { draws: 0, tris: 0, inst: 0 }; r.draws++; r.tris += tris; r.inst += inst; rows.set(k, r);
  }
  const sm = window.__vn.env.shadows.getShadowMap().renderList;
  const casters = new Map(); for (const m of sm) { const k = m.name.replace(/_\d+$/, '').slice(0, 20); casters.set(k, (casters.get(k) ?? 0) + 1); }
  return [...rows].sort((a, b) => b[1].tris - a[1].tris).slice(0, 18).map(([k, r]) => `${k.padEnd(30)} draws ${String(r.draws).padStart(4)} inst ${String(r.inst).padStart(4)} tris ${(r.tris / 1e3).toFixed(0)}k`).join('\n')
    + '\ncasters ' + JSON.stringify([...casters].sort((a, b) => b[1] - a[1]).slice(0, 8)) + `\nskeletons ${sc.skeletons.length} meshes ${sc.meshes.length} materials ${sc.materials.length}`;
}));
const measure = (label, setup) => page.evaluate(async ([label, setup]) => {
  const rt = window.__vn, sc = rt.scene; eval(setup);
  let renderMs = 0, n = 0; const o2 = sc.render; sc.render = function (...a) { const t0 = performance.now(); o2.apply(sc, a); renderMs += performance.now() - t0; n++; };
  await new Promise(r => setTimeout(r, 2500)); sc.render = o2;
  return `${label.padEnd(22)} render(CPU) ${(renderMs / n).toFixed(1)} ms · GPU ${rt.quality.gpuMs.toFixed(1)} ms · fps ${(n / 2.5).toFixed(0)} · active ${sc.getActiveMeshes().length}`;
}, [label, setup]);
console.log(await page.evaluate(() => { const sc = window.__vn.scene; return `tex ${sc.textures.length} mat ${sc.materials.length} mesh ${sc.meshes.length} skel ${sc.skeletons.length} tn ${sc.transformNodes.length} geo ${sc.geometries.length} animatables ${sc.animatables.length} ag ${sc.animationGroups.length} beforeRender ${sc.onBeforeRenderObservable.observers.length} · lights ${sc.lights.length}: ${sc.lights.map(l => l.name + '/' + l.getClassName()).join(', ')} · cameras ${sc.cameras.length}: ${sc.cameras.map(c => c.name).join(', ')} · RTT ${sc.customRenderTargets.length} · postProcesses ${sc.postProcesses.length}`; }));
console.log(await page.evaluate(async () => {
  const I = window.__vn.inst;
  I.captureActiveMeshesEvaluationTime = true; I.captureRenderTargetsRenderTime = true; I.captureRenderTime = true; I.captureCameraRenderTime = true; I.captureAnimationsTime = true; I.captureInterFrameTime = true;
  await new Promise(r => setTimeout(r, 2500));
  const f = c => c.average.toFixed(2);
  const sm = window.__vn.env.shadows.getShadowMap(), rl = sm.renderList, by = {}; for (const m of rl) { const k = m.name.replace(/_\d+$/, '').slice(0, 18); by[k] = (by[k] ?? 0) + 1; }
  return `casters ${rl.length} ${JSON.stringify(by)} refresh ${sm.refreshRate} · activeEval ${f(I.activeMeshesEvaluationTimeCounter)} · RTT(bóng) ${f(I.renderTargetsRenderTimeCounter)} · render ${f(I.renderTimeCounter)} · camera ${f(I.cameraRenderTimeCounter)} · anim ${f(I.animationsTimeCounter)} · drawCalls ${I.drawCallsCounter.average.toFixed(0)}`;
}));
console.log(await measure('đầy đủ', ''));
console.log(await page.evaluate(async () => {
  const rt = window.__vn, sc = rt.scene, stats = new Map(); let frames = 0;
  const rtts = sc.textures.filter(t => t.onBeforeRenderObservable && t.renderList !== undefined);
  for (const t of rtts) { let t0 = 0; const k = `${t.name}(${t.getClassName()})`; const st = { ms: 0, n: 0 }; stats.set(k, st);
    t.onBeforeRenderObservable.add(() => { t0 = performance.now(); }); t.onAfterRenderObservable.add(() => { st.ms += performance.now() - t0; st.n++; }); }
  sc.onAfterRenderObservable.add(() => frames++);
  await new Promise(r => setTimeout(r, 2500));
  return 'RTTs: ' + [...stats].map(([k, v]) => `${k} ${(v.ms / frames).toFixed(2)}ms×${(v.n / frames).toFixed(1)}`).join(' | ');
}));
console.log(await page.evaluate(async () => {
  const rt = window.__vn, sm = rt.env.shadows.getShadowMap(); let t0 = 0, ms = 0, renders = 0, frames = 0, sub = 0;
  sm.onBeforeRenderObservable.add(() => { t0 = performance.now(); renders++; });
  sm.onAfterRenderObservable.add(() => { ms += performance.now() - t0; });
  const o = rt.scene.onAfterRenderObservable.add(() => frames++);
  const orig = sm.customRenderFunction; let meshesDrawn = 0;
  const gen = rt.env.shadows, rs = gen._renderSubMeshForShadowMap?.bind(gen);
  if (rs) gen._renderSubMeshForShadowMap = (sm2, ...a) => { meshesDrawn++; return rs(sm2, ...a); };
  await new Promise(r => setTimeout(r, 2500));
  return `CSM: ${(ms / frames).toFixed(2)} ms/frame · lượt render bản đồ bóng/frame ${(renders / frames).toFixed(2)} · submesh vẽ vào bóng/frame ${(meshesDrawn / frames).toFixed(0)} · frames ${frames}`;
}));
console.log(await page.evaluate(async () => {
  const rt = window.__vn, I = rt.inst; const before = I.renderTargetsRenderTimeCounter.average;
  const tv = rt.life.trafficView; const meshes = tv.templates.flatMap(t => [...t.lod0, ...t.lod1]);
  const info = meshes.slice(0, 6).map(m => `${m.name} en=${m.isEnabled()} n=${m.thinInstanceCount} rs=${m.receiveShadows} sh=${!!m._internalAbstractMeshDataInfo}`).join(' | ');
  tv.dispose(); await new Promise(r => setTimeout(r, 2500));
  return `RTT trước ${before.toFixed(2)} → sau khi huỷ mẫu xe ${I.renderTargetsRenderTimeCounter.average.toFixed(2)} ms · ${meshes.length} mesh · ${info}`;
}));
if (!process.env.OFF) { console.log(await measure('ẩn đám đông', 'rt.life.crowd.visibleDistance = 0;')); console.log(await measure('+ ẩn giao thông', 'rt.life.trafficView.drawDistance = 0;')); }
await browser.close();
