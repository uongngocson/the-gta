/**
 * N2N "không biến mất trước mắt": theo dõi MỖI FRAME mọi người đi bộ và xe; dùng ma trận view-projection thật của camera
 * để biết thực thể có nằm trong khung hình không. Sự kiện lỗi:
 *  - BIẾN MẤT (mô phỏng): frame trước trong khung hình & gần (người ≤ 180 m, xe ≤ 350 m), frame sau không còn tồn tại;
 *  - TẮT VẼ: vẫn tồn tại, vẫn trong khung hình & gần, nhưng frame này không được vẽ (trong khi frame trước có);
 *  - XUẤT HIỆN: lần đầu tồn tại đã nằm trong khung hình & gần (pop-in).
 * Kịch bản mỗi điểm: đi bộ + chạy + xoay camera liên tục + đứng nhìn dòng xe, 40 s/điểm.
 *   node tools/qa/visibility-n2n.mjs [url] [điểm, vd ",Digit3,Digit1,Digit5"]
 */
import { chromium } from 'playwright-core';
import path from 'node:path';
const exe = path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe');
const URL_ = process.argv[2] ?? 'http://127.0.0.1:5190/', SPOTS = (process.argv[3] ?? ',Digit3,Digit1,Digit5').split(',');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript(() => { localStorage.setItem('vn.settings', JSON.stringify({ showStats: true, tier: 'high' })); });
await page.goto(URL_);
await page.getByRole('button', { name: /CHƠI NGAY/ }).click(); await page.locator('.chapter-card').first().click();
await page.waitForSelector('.hud', { timeout: 150000 }); await page.waitForTimeout(3000);
await page.mouse.click(800, 450);
const hold = async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await page.waitForTimeout(ms); for (const k of keys) await page.keyboard.up(k); };
let total = { pedGone: 0, pedHide: 0, pedPop: 0, carGone: 0, carHide: 0, carPop: 0, frames: 0 };
for (const spot of SPOTS) {
  if (spot) { await page.keyboard.press(spot); await page.waitForTimeout(9000); }
  await page.evaluate(() => {
    const rt = window.__vn, l = rt.life, sc = rt.scene; l.crowd.trackDrawn = true; l.trafficView.trackDrawn = true;
    const st = window.__vis = { ev: [], visP: 0, visC: 0, ctrl: 0, frames: 0, prevP: new Map(), prevC: new Map(), seenP: new Set(), seenC: new Set(), fps: [] };
    let last = performance.now();
    const inFrame = (x, y, z) => { // toạ độ khung cục bộ → cảnh → clip
      const m = sc.activeCamera.getTransformationMatrix().m, X = x - rt.origin.x, Z = z - rt.origin.z, Y = y + .9;
      const cx = m[0] * X + m[4] * Y + m[8] * Z + m[12], cy = m[1] * X + m[5] * Y + m[9] * Z + m[13], cw = m[3] * X + m[7] * Y + m[11] * Z + m[15];
      return cw > .5 && Math.abs(cx) < cw * .95 && Math.abs(cy) < cw * .95;
    };
    st.obs = sc.onAfterRenderObservable.add(() => {
      const now = performance.now(); st.fps.push(now - last); last = now; st.frames++;
      const cam = sc.activeCamera.globalPosition, cx = cam.x + rt.origin.x, cz = cam.z + rt.origin.z;
      const curP = new Map(), curC = new Map();
      for (const p of l.peds.peds) if (p.alive) { const d = Math.hypot(p.x - cx, p.z - cz); curP.set(p.key, { x: p.x, y: p.y, z: p.z, d, vis: d < 180 && inFrame(p.x, p.y, p.z), drawn: l.crowd.drawn.has(p.key) }); }
      const t = l.traffic;
      for (let i = 0; i < t.count; i++) { const d = Math.hypot(t.x[i] - cx, t.z[i] - cz); curC.set(t.id[i], { x: t.x[i], y: t.y[i], z: t.z[i], d, vis: d < 350 && inFrame(t.x[i], t.y[i], t.z[i]), drawn: l.trafficView.drawn.has(t.id[i]) }); }
      for (const v of curP.values()) if (v.vis) st.visP++; for (const v of curC.values()) if (v.vis) st.visC++;
      // đối chứng: frame 600 cố ý xoá 1 xe đang thấy — phép đo phải bắt được đúng 1 "XE biến mất"
      if (st.frames === 600) { for (let i = 0; i < t.count; i++) if (curC.get(t.id[i])?.vis) { t.remove(i); st.ctrl = 1; break; } }
      if (st.frames > 3) {
        for (const [k, a] of st.prevP) { const b = curP.get(k); if (a.vis && !b) st.ev.push(['NGƯỜI biến mất', +a.d.toFixed(0)]); else if (b && a.vis && b.vis && a.drawn && !b.drawn) st.ev.push(['NGƯỜI tắt vẽ', +b.d.toFixed(0)]); }
        for (const [k, b] of curP) if (!st.seenP.has(k) && b.vis) st.ev.push(['NGƯỜI xuất hiện', +b.d.toFixed(0)]);
        for (const [k, a] of st.prevC) { const b = curC.get(k); if (a.vis && !b) st.ev.push(['XE biến mất', +a.d.toFixed(0)]); else if (b && a.vis && b.vis && a.drawn && !b.drawn) st.ev.push(['XE tắt vẽ', +b.d.toFixed(0)]); }
        for (const [k, b] of curC) if (!st.seenC.has(k) && b.vis) st.ev.push(['XE xuất hiện', +b.d.toFixed(0)]);
      }
      for (const k of curP.keys()) st.seenP.add(k); for (const k of curC.keys()) st.seenC.add(k);
      st.prevP = curP; st.prevC = curC;
    });
  });
  // kịch bản: đi, chạy, xoay camera 360°, đứng nhìn
  const spin = async (ms, rate) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { await page.evaluate(r => { window.__vn.camera.yaw += r; }, rate); await page.waitForTimeout(50); } };
  await hold(['KeyW'], 6000); await hold(['KeyW', 'ShiftLeft'], 5000); await spin(8000, .09); await hold(['KeyA', 'KeyW'], 4000); await spin(6000, -.12); await page.waitForTimeout(8000); await hold(['KeyS'], 3000);
  const r = await page.evaluate(() => {
    const st = window.__vis; window.__vn.scene.onAfterRenderObservable.remove(st.obs);
    const c = {}; for (const [k] of st.ev) c[k] = (c[k] ?? 0) + 1;
    const f = st.fps.slice(5).sort((a, b) => a - b), avg = f.reduce((a, b) => a + b, 0) / f.length;
    return { frames: st.frames, visPerFrame: [+(st.visP / st.frames).toFixed(1), +(st.visC / st.frames).toFixed(1)], control: st.ctrl, events: c, samples: st.ev.slice(0, 8), fps: +(1000 / avg).toFixed(1), p99: +f[Math.floor(f.length * .99)].toFixed(1) };
  });
  console.log(`== ${spot || 'spawn'}  frames ${r.frames}  thấy/frame người ${r.visPerFrame[0]} xe ${r.visPerFrame[1]} đối chứng ${r.control}  FPS ${r.fps}  p99 ${r.p99} ms`, JSON.stringify(r.events), JSON.stringify(r.samples));
  const ev = r.events;
  total.frames += r.frames;
  total.pedGone += ev['NGƯỜI biến mất'] ?? 0; total.pedHide += ev['NGƯỜI tắt vẽ'] ?? 0; total.pedPop += ev['NGƯỜI xuất hiện'] ?? 0;
  total.carGone += (ev['XE biến mất'] ?? 0) - r.control; total.carHide += ev['XE tắt vẽ'] ?? 0; total.carPop += ev['XE xuất hiện'] ?? 0;
}
console.log('TỔNG', JSON.stringify(total), 'lỗi trang', errors.length, errors.slice(0, 3).join(' | '));
await browser.close();
