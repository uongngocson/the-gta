/** Hồ sơ cấp phát bộ nhớ (CDP sampling heap profiler) 4 s trong game: hàm nào sinh rác mỗi frame. OFF=<vn.perf> */
import { chromium } from 'playwright-core';
import path from 'node:path';
const exe = path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.addInitScript(o => { localStorage.setItem('vn.settings', JSON.stringify({ showStats: true, tier: 'high' })); localStorage.setItem('vn.perf', o); }, process.env.OFF ?? '');
await page.goto(process.argv[2] ?? 'http://127.0.0.1:5190/');
const LIVE = !!process.env.LIVE; // LIVE=1: đo bộ nhớ CÒN GIỮ sau khi nạp game (theo nơi cấp phát)
const cdp = await page.context().newCDPSession(page);
await cdp.send('HeapProfiler.enable');
if (LIVE) await cdp.send('HeapProfiler.startSampling', { samplingInterval: 65536 });
await page.getByRole('button', { name: /CHƠI NGAY/ }).click(); await page.locator('.chapter-card').first().click();
await page.waitForSelector('.hud', { timeout: 120000 }); await page.waitForTimeout(6000);
if (LIVE) { await cdp.send('HeapProfiler.collectGarbage'); }
else await cdp.send('HeapProfiler.startSampling', { samplingInterval: 8192, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
if (!LIVE) await page.waitForTimeout(4000);
const { profile } = await cdp.send('HeapProfiler.stopSampling');
const self = new Map(), stacks = new Map();
const walk = (n, path) => {
  const f = n.callFrame, k = `${f.functionName || '(anon)'} ${f.url.split('/').slice(-2).join('/').replace(/\?.*/, '')}:${f.lineNumber}`;
  const p2 = [...path, k];
  if (n.selfSize) { self.set(k, (self.get(k) ?? 0) + n.selfSize); const sk = p2.slice(-5).join(' < '.replace('<', '>')); stacks.set(sk, (stacks.get(sk) ?? 0) + n.selfSize); }
  for (const c of n.children) walk(c, p2);
};
walk(profile.head, []);
const total = [...self.values()].reduce((a, b) => a + b, 0);
if (LIVE) { console.log(`còn giữ ~${(total / 2 ** 20).toFixed(0)} MB`); console.log([...stacks].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${(v / 2 ** 20).toFixed(1).padStart(7)} MB  ${k}`).join(String.fromCharCode(10))); await browser.close(); process.exit(0); }
console.log(`OFF=[${process.env.OFF ?? ''}] cấp phát ~${(total / 4 / 2 ** 20).toFixed(1)} MB/s`);
console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, v]) => `${(v / 4 / 2 ** 20).toFixed(2).padStart(6)} MB/s  ${k}`).join('\n'));
console.log('--- chuỗi gọi');
console.log([...stacks].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${(v / 4 / 2 ** 20).toFixed(2).padStart(6)}  ${k}`).join('\n'));
await browser.close();
