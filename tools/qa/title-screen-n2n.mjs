/** Local-only visual/interaction regression and real gameplay entry for the generated title screen. */
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright-core';
const [url='http://127.0.0.1:5190/',out='qa-out/title-screen']=process.argv.slice(2);assert.equal(new URL(url).hostname,'127.0.0.1');mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH??path.join(process.env.PROGRAMFILES,'Google/Chrome/Application/chrome.exe'),headless:true,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist','--enable-gpu','--use-angle=d3d11']});
const context=await browser.newContext({viewport:{width:1920,height:1080},screen:{width:1920,height:1080}});
await context.addInitScript(()=>localStorage.setItem('vn.settings',JSON.stringify({backend:'webgpu',tier:'low'})));
const page=await context.newPage();page.setDefaultTimeout(15000);
const report={passed:false,errors:[],steps:[],layouts:[]},worldRequests=[];
page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)report.errors.push(`HTTP ${r.status()}: ${r.url()}`);});page.on('requestfailed',r=>{if(!/ERR_ABORTED/.test(r.failure()?.errorText??''))report.errors.push(`${r.url()} ${r.failure()?.errorText}`);});
const track=r=>{if(/\/atlas\/|\/models\/|GameRuntime|@babylonjs/.test(r.url()))worldRequests.push(r.url());};page.on('request',track);
const step=(name,data={})=>{report.steps.push({name,...data});console.log('PASS',name,JSON.stringify(data));};
const ready=async()=>{await page.locator('.title-screen').waitFor();await page.waitForFunction(()=>[...document.querySelectorAll('.title-screen img')].every(i=>i.complete&&i.naturalWidth>0));};
const play=()=>page.getByRole('button',{name:'CHƠI NGAY',exact:true});
const back=async()=>{await page.getByRole('button',{name:'‹ Trang chủ',exact:true}).click();await ready();};
try{
 await page.goto(url,{waitUntil:'networkidle'});await ready();
 assert.equal(await page.locator('nav,.features,.home-bg,.nav-right').count(),0,'Marketing navigation and feature strip must be gone');assert.equal(await page.locator('.title-screen-menu>button,.title-screen-options>button').count(),3);
 for(const [width,height]of[[1920,1080],[1600,900],[1366,768],[1280,720],[1280,1024],[3440,1440]]){
  await page.setViewportSize({width,height});await ready();await page.mouse.move(width-2,height-2);
  for(const selector of ['.title-screen-logo','.title-screen-play','.title-screen-options','.title-screen-footer']){
   const b=await page.locator(selector).boundingBox();assert(b.x>=0&&b.y>=0&&b.x+b.width<=width+1&&b.y+b.height<=height+1,`${selector} must fit ${width}x${height}`);
  }
  await page.screenshot({path:`${out}/home-${width}x${height}.png`});report.layouts.push({width,height});
 }
 step('Generated art, clean menu, six responsive layouts');
 await page.setViewportSize({width:1600,height:900});await page.getByRole('button',{name:'THIẾT LẬP',exact:true}).click();await page.getByRole('dialog',{name:'THIẾT LẬP',exact:true}).waitFor();
 await page.getByLabel('Chất lượng đồ họa',{exact:true}).selectOption('medium');assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('vn.settings')).tier),'medium');
 await page.getByLabel('Rung camera',{exact:true}).focus();await page.keyboard.press('Enter');assert.equal(await page.locator('.title-screen').count(),1,'Enter inside settings must not start gameplay');
 await page.getByLabel('Chất lượng đồ họa',{exact:true}).selectOption('low');await page.screenshot({path:`${out}/settings.png`});await page.keyboard.press('Escape');assert.equal(await page.locator('dialog[open]').count(),0);
 await page.getByRole('button',{name:'TOÀN MÀN HÌNH',exact:true}).click();await page.waitForFunction(()=>!!document.fullscreenElement);await page.getByRole('button',{name:'THOÁT TOÀN MÀN HÌNH',exact:true}).click();await page.waitForFunction(()=>!document.fullscreenElement);
 step('Working persisted settings, native Escape and fullscreen');
 await play().focus();await page.keyboard.press('Space');await page.getByRole('heading',{name:'Chọn chương',exact:true}).waitFor();await back();
 await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('Enter');await page.getByRole('heading',{name:'Chọn chương',exact:true}).waitFor();await back();
 await play().click();await page.getByRole('heading',{name:'Chọn chương',exact:true}).waitFor();assert.equal(await page.locator('.chapter-card:enabled').count(),1);assert.equal(await page.locator('.chapter-card:disabled').count(),4);await back();
 assert.equal(worldRequests.length,0,'Home must not load the engine or world');page.off('request',track);step('Mouse, Space and Enter preserve the chapter flow; no eager 3D loading');
 const failed=await context.newPage();await failed.route('**/assets/title-screen/**',r=>r.abort());await failed.goto(url);await failed.locator('.title-screen-logo-fallback').waitFor();await failed.getByRole('button',{name:'CHƠI NGAY',exact:true}).click();await failed.getByRole('heading',{name:'Chọn chương',exact:true}).waitFor();await failed.close();step('Play still works when image requests fail');
 await play().click();await page.locator('.chapter-card:enabled').click();const started=Date.now();await page.locator('.hud').waitFor({timeout:180000});await page.waitForTimeout(1500);
 const before=await page.evaluate(()=>window.__vn.getNavigationPose());assert(before);await page.keyboard.down('KeyW');await page.waitForTimeout(1800);await page.keyboard.up('KeyW');await page.waitForTimeout(400);const after=await page.evaluate(()=>window.__vn.getNavigationPose());assert(Math.hypot(after.x-before.x,after.z-before.z)>.2);
 await page.screenshot({path:`${out}/game-entry.png`});step('Real game loads and character movement works',{loadMs:Date.now()-started,backend:await page.evaluate(()=>window.__vn.backend)});
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'Thoát về chọn chương',exact:true}).click();await back();await page.screenshot({path:`${out}/home-after-game.png`});
 assert.equal(report.errors.length,0,report.errors.join('\n'));report.passed=true;
}catch(e){report.failure=e.stack??String(e);process.exitCode=1;console.error(report.failure);await page.screenshot({path:`${out}/FAIL.png`}).catch(()=>{});}finally{writeFileSync(`${out}/report.json`,JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({passed:report.passed,errors:report.errors,report:`${out}/report.json`}));}
