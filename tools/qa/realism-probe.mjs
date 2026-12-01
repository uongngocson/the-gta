/**
 * Đo lỗi chân thực: (1) độ cao thực thể so với bề mặt VẼ thật (raycast xuống atlas/khu chi tiết) — chân lún/lơ lửng;
 * (2) NPC/xe nằm trong khối đặc (nhà) theo va chạm XCOL; (3) xuất hiện/biến mất TRONG tầm nhìn (pop) mỗi phút.
 *   node tools/qa/realism-probe.mjs [url] [Digit…]
 */
import { chromium } from 'playwright-core';
import path from 'node:path';
const exe = path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { localStorage.setItem('vn.settings', JSON.stringify({ showStats: true, tier: 'high' })); });
await page.goto(process.argv[2] ?? 'http://127.0.0.1:5190/');
await page.getByRole('button', { name: /CHƠI NGAY/ }).click(); await page.locator('.chapter-card').first().click();
await page.waitForSelector('.hud', { timeout: 120000 }); await page.waitForTimeout(3000);
for (const k of (process.argv[3] ?? ',Digit3,Digit1').split(',')) {
  if (k) { await page.mouse.click(640, 360); await page.keyboard.press(k); await page.waitForTimeout(9000); }
  console.log(`== ${k || 'spawn'}`, await page.evaluate(async () => {
    const rt = window.__vn, sc = rt.scene, l = rt.life, B = window.BABYLON ?? null;
    const ox = rt.origin?.x ?? rt.streamer?.originX ?? 0, oz = rt.origin?.z ?? rt.streamer?.originZ ?? 0;
    const isWorld = m => /^atlas_mesh|^q4_|district/.test(m.name) && !m.hasThinInstances;
    const Ray = sc.constructor.prototype.createPickingRay ? null : null;
    const groundAt = (x, z, y0 = 400) => { // x,z khung cục bộ; bắn từ y0 xuống
      const o = { x: x - ox, z: z - oz };
      const r = new (Object.getPrototypeOf(sc.activeCamera.position).constructor)(o.x, 400, o.z);
      const ray = sc.createPickingRay(0, 0, null, sc.activeCamera); ray.origin.copyFromFloats(o.x, y0, o.z); ray.direction.copyFromFloats(0, -1, 0); ray.length = y0 + 400;
      const hit = sc.pickWithRay(ray, isWorld, false); void r; return hit?.hit ? hit.pickedPoint.y : null;
    };
    const out = { player: null, peds: [], cars: [], inside: { peds: 0, pedsN: 0, cars: 0, carsN: 0 } };
    const pl = rt.player; const gp = groundAt(pl.x, pl.z, pl.y + 1.2); out.player = { y: +pl.y.toFixed(3), ground: gp && +gp.toFixed(3), diff: gp == null ? null : +(pl.y - gp).toFixed(3) };
    const peds = l.peds.peds.filter(p => p.alive).sort((a, b) => Math.hypot(a.x - pl.x, a.z - pl.z) - Math.hypot(b.x - pl.x, b.z - pl.z)).slice(0, 25);
    for (const p of peds) {
      const g = groundAt(p.x, p.z, p.y + 1.2); if (g != null) out.peds.push(+(p.y - g).toFixed(2));
      if (rt.walk.ready(p.x, p.z, .3)) { out.inside.pedsN++; if (rt.walk.floor(p.x, p.z, p.y + .3, .25) === null) out.inside.peds++; if (!window.__insideLog) window.__insideLog = []; if (rt.walk.floor(p.x, p.z, p.y + .3, .25) === null) window.__insideLog.push([+p.x.toFixed(1), +p.z.toFixed(1), p.line, l.peds.lines[p.line]?.src ?? '']); }
    }
    const t = l.traffic;
    for (let i = 0; i < t.count; i++) {
      if (Math.hypot(t.x[i] - pl.x, t.z[i] - pl.z) > 150) continue;
      const g = groundAt(t.x[i], t.z[i], t.y[i] + 1.2); if (g != null && out.cars.length < 25) out.cars.push(+(t.y[i] - g).toFixed(2));
      if (rt.walk.ready(t.x[i], t.z[i], .5)) { out.inside.carsN++; if (rt.walk.floor(t.x[i], t.z[i], t.y[i] + .3, .5) === null) out.inside.cars++; }
    }
    // pop trong tầm nhìn: theo dõi 20 s — người/xe xuất hiện hoặc biến mất khi đang trong nón nhìn và < 60 m (người) / < 150 m (xe)
    const cam = sc.activeCamera, inView = (x, z, maxD) => { const dx = x - ox - cam.globalPosition.x, dz = z - oz - cam.globalPosition.z, d = Math.hypot(dx, dz); if (d > maxD) return false; const f = cam.getForwardRay().direction; return (dx * f.x + dz * f.z) / Math.max(d, 1e-3) > .5; };
    const snapP = () => new Map(l.peds.peds.filter(p => p.alive).map(p => [p.key, p]));
    const snapC = () => new Map(Array.from({ length: t.count }, (_, i) => [t.id[i], { x: t.x[i], z: t.z[i] }]));
    let pp = snapP(), pc = snapC(), pedPop = 0, carPop = 0;
    for (let s = 0; s < 80; s++) {
      await new Promise(r => setTimeout(r, 250));
      const np = snapP(), nc = snapC();
      for (const [k, p] of np) if (!pp.has(k) && inView(p.x, p.z, 60)) pedPop++;
      for (const [k, p] of pp) if (!np.has(k) && inView(p.x, p.z, 60)) pedPop++;
      for (const [k, c] of nc) if (!pc.has(k) && inView(c.x, c.z, 150)) carPop++;
      for (const [k, c] of pc) if (!nc.has(k) && inView(c.x, c.z, 150)) carPop++;
      pp = np; pc = nc;
    }
    const med = a => a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : null;
    return JSON.stringify({ player: out.player, pedsDy: { med: med(out.peds), min: Math.min(...out.peds), max: Math.max(...out.peds) }, carsDy: { med: med(out.cars), min: Math.min(...out.cars), max: Math.max(...out.cars) }, inside: out.inside, insideAt: (window.__insideLog ?? []).slice(0, 8), popIn20s: { peds: pedPop, cars: carPop } });
  }));
}
await browser.close();
