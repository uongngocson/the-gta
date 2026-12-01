/** Local-only chapter UI visual checks and real runtime/WebGPU entry. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
const [url='http://127.0.0.1:5190/', out='qa-out/campaign']=process.argv.slice(2);
assert.equal(new URL(url).hostname,'127.0.0.1');mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:path.join(process.env.PROGRAMFILES,'Google/Chrome/Application/chrome.exe'),headless:true,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist','--enable-gpu','--use-angle=d3d11']});
const context=await browser.newContext({viewport:{width:1920,height:1080},screen:{width:1920,height:1080}});
await context.addInitScript(()=>localStorage.setItem('vn.settings',JSON.stringify({backend:'webgpu',tier:'low'})));
const page=await context.newPage();page.setDefaultTimeout(20000);
const report={passed:false,errors:[],steps:[],layouts:[],progress:[]};
page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
page.on('response',r=>{if(r.status()>=400)report.errors.push(`HTTP ${r.status()}: ${r.url()}`);});
page.on('requestfailed',r=>{if(!/ERR_ABORTED/.test(r.failure()?.errorText??''))report.errors.push(`${r.url()} ${r.failure()?.errorText}`);});
const step=(name,data={})=>{report.steps.push({name,...data});console.log('PASS',name,JSON.stringify(data));};
const imagesReady=()=>page.waitForFunction(()=>[...document.querySelectorAll('.campaign img')].every(i=>i.complete&&i.naturalWidth>0));
const fit=async(selector,w,h)=>{const b=await page.locator(selector).boundingBox();assert(b&&b.x>=0&&b.y>=0&&b.x+b.width<=w+1&&b.y+b.height<=h+1,`${selector} fits ${w}x${h}: ${JSON.stringify(b)}`);return b;};
let release, monitor;
try {
 let eager=0;const track=r=>{if(/\/atlas\/|\/models\/|GameRuntime|@babylonjs/.test(r.url()))eager++;};page.on('request',track);
 await page.goto(url,{waitUntil:'networkidle'});await page.getByRole('button',{name:'CHƠI NGAY',exact:true}).click();await imagesReady();
 assert.equal(await page.locator('.chapter-card:enabled').count(),1);assert.equal(await page.locator('.chapter-card:disabled').count(),4);
 for(const [w,h] of [[1920,1080],[1600,900],[1366,768],[1280,720],[1280,1024],[3440,1440]]) {
  await page.setViewportSize({width:w,height:h});await page.mouse.move(w-1,h-1);await imagesReady();
  const story=await fit('.campaign-story',w,h),strip=await fit('.campaign-chapters',w,h);assert(story.y+story.height+12<=strip.y,'Story and chapter strip must not overlap');
  await fit('.campaign-header',w,h);await fit('.campaign-footer',w,h);
  for(const card of await page.locator('.chapter-card').all())assert.equal(await card.locator('.chapter-card-copy').evaluate(e=>e.scrollWidth>e.clientWidth),false,'No cropped card copy');
  await page.screenshot({path:`${out}/chapters-${w}x${h}.png`});report.layouts.push({w,h,type:'chapters'});
 }
 assert.equal(await page.locator('.campaign').evaluate(e=>getComputedStyle(e).getPropertyValue('--campaign-accent').trim()),'#f6cf8c');assert.equal(eager,0);page.off('request',track);step('Six chapter layouts, real availability, no eager engine/world loading');
 await page.keyboard.press('Escape');await page.locator('.title-screen').waitFor();await page.getByRole('button',{name:'CHƠI NGAY',exact:true}).click();await page.getByRole('button',{name:'‹ Trang chủ',exact:true}).click();await page.locator('.title-screen').waitFor();
 await page.getByRole('button',{name:'CHƠI NGAY',exact:true}).click();await page.setViewportSize({width:1920,height:1080});
 const hold=new Promise(resolve=>release=resolve);await page.route('**/atlas/collision.json',async route=>{await hold;await route.continue();},{times:1});
 await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('Enter');
 await page.locator('.chapter-loading').waitFor();await page.waitForFunction(()=>document.querySelector('progress')?.value>=8);await imagesReady();
 for(const [w,h] of [[1920,1080],[1600,900],[1366,768],[1280,720],[1280,1024],[3440,1440]]) {
  await page.setViewportSize({width:w,height:h});
  const story=await fit('.chapter-loading-story',w,h),footer=await fit('.chapter-loading-footer',w,h);assert(story.y+story.height+20<footer.y,'Loading title and progress must not overlap');await fit('.campaign-header',w,h);
  const p=await page.locator('progress').evaluate(e=>({value:e.value,max:e.max}));assert(p.value>=0&&p.value<=100&&p.max===100);
  assert.equal((await page.locator('.chapter-loading-percent').innerText()).replace(/\s/g,''),`${p.value}%`);
  assert(!/WebGPU|shader|vật liệu|ATLAS_DIR/.test(await page.locator('.chapter-loading').innerText()));
  await page.screenshot({path:`${out}/loading-${w}x${h}.png`});report.layouts.push({w,h,type:'loading'});
 }
 step('Six cinematic loading layouts; runtime percentage matches accessible progress');
 await page.setViewportSize({width:1600,height:900});release();
 monitor=setInterval(async()=>{try { const x=await page.locator('progress').evaluate(e=>e.value);if(report.progress.at(-1)!==x)report.progress.push(x); }catch{}},100);
 await page.locator('.hud').waitFor({timeout:180000});clearInterval(monitor);await page.waitForTimeout(1500);assert.equal(await page.locator('.chapter-loading').count(),0);
 const backend=await page.evaluate(()=>window.__vn.backend);assert.equal(backend,'webgpu');
 const before=await page.evaluate(()=>window.__vn.getNavigationPose());await page.keyboard.down('KeyW');await page.waitForTimeout(1800);await page.keyboard.up('KeyW');await page.waitForTimeout(400);const after=await page.evaluate(()=>window.__vn.getNavigationPose());assert(Math.hypot(after.x-before.x,after.z-before.z)>.2);
 await page.screenshot({path:`${out}/game-entry.png`});step('Real runtime progresses, loading unmounts, WebGPU gameplay and movement work',{backend,progress:report.progress});
 await page.keyboard.press('KeyM');await page.locator('.hcm-map').waitFor();assert.equal(await page.locator('.hcm-map').evaluate(e=>getComputedStyle(e).getPropertyValue('--hm-accent').trim()),'#892d4b');await page.keyboard.press('Escape');await page.locator('.hcm-map').waitFor({state:'hidden'});step('Existing full city map opens and closes');
 await page.keyboard.press('Escape');await page.locator('.pause-card').waitFor();await page.screenshot({path:out+'/pause-theme.png'});await page.getByRole('button',{name:'Thoát về chọn chương',exact:true}).click();await page.getByRole('heading',{name:'Chọn chương',exact:true}).waitFor();await page.getByRole('button',{name:'‹ Trang chủ',exact:true}).click();await page.locator('.title-screen').waitFor();step('Pause exit returns through new chapter screen to home');
 // Independent failure path: local collision request is intentionally refused, never cloud.
 const failed=await context.newPage();await failed.route('**/atlas/collision.json',r=>r.fulfill({status:503,contentType:'application/json',body:'{}'}));
 await failed.goto(url);await failed.getByRole('button',{name:'CHƠI NGAY',exact:true}).click();await failed.locator('.chapter-card:enabled').click();await failed.getByRole('alert').waitFor({timeout:120000});
 assert.equal(await failed.locator('progress').count(),0);await failed.screenshot({path:`${out}/loading-error.png`});await failed.getByRole('button',{name:'QUAY LẠI CHỌN CHƯƠNG'}).click();await failed.getByRole('heading',{name:'Chọn chương',exact:true}).waitFor();await failed.close();step('Actual loading failure remains readable and returns safely to chapter selection');
 assert.equal(report.errors.length,0,report.errors.join('\n'));report.passed=true;
} catch(e) { report.failure=e.stack??String(e);process.exitCode=1;console.error(report.failure);await page.screenshot({path:`${out}/FAIL.png`}).catch(()=>{}); }
finally {clearInterval(monitor);release?.();writeFileSync(`${out}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,errors:report.errors,report:`${out}/report.json`}));}