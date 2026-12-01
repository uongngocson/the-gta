/** Gỡ kẹt: đặt người chơi tại (x, z), quét sàn/vật cản quanh, thử đi bốn hướng. node tools/qa/stuck-probe.mjs x z */
import { chromium } from 'playwright-core';
import path from 'node:path';
const [X = '684.9', Z = '-2149.5'] = process.argv.slice(2);
const exe = path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://127.0.0.1:5190/');
await page.getByRole('button', { name: /CHƠI NGAY/ }).click(); await page.locator('.chapter-card').first().click();
await page.waitForSelector('.hud', { timeout: 120000 }); await page.waitForTimeout(2000);
console.log(await page.evaluate(([x, z]) => {
  const rt = window.__vn, w = rt.walk, lines = [];
  rt.player.place(x, .12, z, 0);
  for (let dz = 3; dz >= -3; dz -= .5) {
    let row = '';
    for (let dx = -2; dx <= 2; dx += .25) {
      const f = w.floor(x + dx, z + dz, .12, .3), life = rt.life?.blockedMove(x, z, x + dx, z + dz, .3);
      row += f === null ? '#' : life ? 'o' : (Math.abs(dx) < .13 && Math.abs(dz) < .13 ? '@' : '.');
    }
    lines.push(`${dz.toFixed(1).padStart(5)} ${row}`);
  }
  const c = w.overrides[0], ux = 0.99612, uz = 0.08818, dx0 = x - 683.25, dz0 = z + 2134.65, u = dx0 * ux + dz0 * uz, v = dx0 * uz - dz0 * ux;
  lines.push(`site u=${u.toFixed(2)} v=${v.toFixed(2)} player y=${rt.player.y}`);
  for (let dv = -1; dv <= 1; dv += .5) {
    let row = '';
    for (let du = -1; du <= 1; du += .25) {
      const i = Math.floor((u + du - c.u0) / .25), j = Math.floor((v + dv - c.v0) / .25), k = j * c.nu + i;
      row += ` ${c.solidTop[k].toFixed(1)}/${c.solidBottom[k] === Infinity ? 'inf' : c.solidBottom[k].toFixed(1)}/${Number.isNaN(c.floorY[k]) ? 'NaN' : c.floorY[k].toFixed(2)}`;
    }
    lines.push(`v${(v + dv).toFixed(2)}:${row}`);
  }
  return lines.join('\n');
}, [Number(X), Number(Z)]));
await browser.close();
