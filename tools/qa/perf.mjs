/**
 * Đo hiệu năng theo tier/tính năng: vào game, đứng yên ở điểm spawn rồi trong hẻm, lấy trung bình FPS/draw/tris.
 *   node tools/qa/perf.mjs [url] [tier,...] [backend]
 * Tham số ?perf=<tắt-tính-năng> (shadows,ssao,post,atlas,district) truyền qua localStorage 'vn.perf' để A/B.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import path from 'node:path';

const [URL_ = 'http://127.0.0.1:5190/', TIERS = 'low,medium,high,ultra', BACKEND = 'webgpu', OFF = ''] = process.argv.slice(2);
const exe = [process.env.CHROME_PATH, process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe')].filter(Boolean).find(p => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
for (const tier of TIERS.split(',')) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.addInitScript(([b, t, off]) => { localStorage.setItem('vn.settings', JSON.stringify({ backend: b, showStats: true, tier: t })); localStorage.setItem('vn.perf', off); }, [BACKEND, tier, OFF]);
  await page.goto(URL_);
  await page.getByRole('button', { name: /CHƠI NGAY/ }).click();
  await page.locator('.chapter-card').first().click();
  await page.waitForSelector('.hud', { timeout: 120000 });
if (!(await page.locator('.stats').count())) await page.keyboard.press('F3'); // khung thông số bật bằng F3
  await page.waitForTimeout(6000);
  const sample = async () => {
    const out = [];
    for (let i = 0; i < 6; i++) { await page.waitForTimeout(600); out.push(await page.locator('.stats').textContent()); }
    const num = (re) => out.map(t => Number(re.exec(t)?.[1] ?? NaN)).filter(Number.isFinite);
    const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
    return { fps: avg(num(/FPS (\d+)/)).toFixed(1), draw: avg(num(/draw (\d+)/)).toFixed(0), tris: avg(num(/tris ([\d.]+) M/)).toFixed(2) };
  };
  const spawn = await sample();
  await page.keyboard.down('KeyW'); await page.waitForTimeout(2200); await page.keyboard.up('KeyW'); await page.waitForTimeout(1500);
  const alley = await sample();
  console.log(`${tier.padEnd(7)} off=[${OFF}]  spawn: ${JSON.stringify(spawn)}  hẻm: ${JSON.stringify(alley)}`);
  await page.close();
}
await browser.close();
