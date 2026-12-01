/**
 * Tìm xe đứng yên lâu (≥ 6 s) và gốc rễ: lý do ràng buộc (xe trước / đoạn kế / nhường nút giao / vật cản) + khoảng cách
 * tới người chơi. Chạy ở điểm xuất phát và vài điểm dịch chuyển, mỗi nơi theo dõi 30 s.
 *   node tools/qa/traffic-stall.mjs [url]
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
const WHY = ['tự do', 'xe trước', 'đoạn kế', 'nhường nút', 'vật cản'];
for (const k of [null, 'Digit3', 'Digit1', 'Digit5']) {
  if (k) { await page.mouse.click(640, 360); await page.keyboard.press(k); await page.waitForTimeout(8000); }
  const r = await page.evaluate(async WHY => {
    const rt = window.__vn, t = rt.life.traffic, seen = new Map();
    for (let s = 0; s < 30; s++) {
      await new Promise(r => setTimeout(r, 1000));
      for (let i = 0; i < t.count; i++) if (t.still[i] > 6) {
        const g = t.net.segs[t.seg[i]], remain = g.len - t.s[i], node = t.dir[i] > 0 ? g.nodeB : g.nodeA;
        seen.set(t.id[i], { id: t.id[i], kind: t.kind[i], why: WHY[t.why[i]], still: +t.still[i].toFixed(1), remain: +remain.toFixed(1), deg: t.net.nodes[node]?.segs.length ?? 0,
          lock: (() => { const l = t.nodeLock.get(node); return l ? `${l.owner}${l.until > t.time ? '' : '(hết)'}` : '-'; })(),
          player: +Math.hypot(t.x[i] - rt.player.x, t.z[i] - rt.player.z).toFixed(1), next: t.next[i] === t.seg[i] ? 'quay đầu' : t.next[i] });
      }
    }
    return { count: t.count, stuck: [...seen.values()] };
  }, WHY);
  console.log(`${k ?? 'spawn'}: ${r.count} xe · đứng yên ≥6 s: ${r.stuck.length}`);
  for (const s of r.stuck.slice(0, 12)) console.log('   ', JSON.stringify(s));
}
await browser.close();
