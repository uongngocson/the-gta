/** Ảnh QA từng xe đã tối ưu nhìn ngang (đầu xe phải nằm bên PHẢI, phía mũi tên đỏ), ghép thành một tấm. */
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import path from 'node:path';
const exe = path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? exe, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', e => console.log('ERR', e.message));
await page.goto((process.argv[2] ?? 'http://127.0.0.1:5190/') + 'qa-vehicles.html');
await page.waitForSelector('body[data-ready="1"]', { timeout: 120000 }); await page.waitForTimeout(1500);
const n = await page.evaluate(() => window.__qa.count), tiles = [];
for (let i = 0; i < n; i++) {
  await page.evaluate(k => window.__qa.focus(k), i); await page.waitForTimeout(250);
  tiles.push(await page.screenshot({ clip: { x: 340, y: 200, width: 600, height: 400 } }));
}
const cols = 6, w = 300, h = 200, rows = Math.ceil(n / cols);
await sharp({ create: { width: cols * w, height: rows * h, channels: 3, background: '#20242a' } })
  .composite(await Promise.all(tiles.map(async (t, i) => ({ input: await sharp(t).resize(w, h).toBuffer(), left: (i % cols) * w, top: Math.floor(i / cols) * h }))))
  .png().toFile('qa-out/vehicles-sheet.png');
await browser.close();
