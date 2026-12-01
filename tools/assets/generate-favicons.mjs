/** Rebuild brand icons from the exact Home logo. No new illustration or font substitution. */
import sharp from 'sharp';
import {readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const output=path.join(root,'apps/web/public');
const logo=path.join(output,'assets/title-screen/vietnam-open-world-logo.webp');
const background={r:22,g:11,b:30,alpha:1};
async function icon(size){
 const mark=await sharp(logo).resize({width:Math.round(size*.98),height:Math.round(size*.9),fit:'inside',kernel:'lanczos3'}).png().toBuffer();
 return sharp({create:{width:size,height:size,channels:4,background}}).composite([{input:mark,gravity:'centre'}]).png({palette:true,colours:256,effort:10}).toBuffer();
}
for(const size of [16,32,48,180,192,512]) {
 const name=size===180?'apple-touch-icon.png':size===192||size===512?`icon-${size}.png`:`favicon-${size}x${size}.png`;
 const png=await icon(size);writeFileSync(path.join(output,name),png);console.log(name,png.length);
}
// ICO stores original PNG entries; modern Windows browsers decode these natively.
const sizes=[16,32,48],buffers=await Promise.all(sizes.map(icon));
const header=Buffer.alloc(6+16*sizes.length);header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);
let offset=header.length;
for(let i=0;i<sizes.length;i++){
 const entry=6+i*16;header[entry]=sizes[i];header[entry+1]=sizes[i];header.writeUInt16LE(1,entry+4);header.writeUInt16LE(32,entry+6);header.writeUInt32LE(buffers[i].length,entry+8);header.writeUInt32LE(offset,entry+12);offset+=buffers[i].length;
}
writeFileSync(path.join(output,'favicon.ico'),Buffer.concat([header,...buffers]));
// Keep the old public SVG URL consistent too. Embed a self-contained, optimized logo.
const embedded=await sharp(logo).resize({width:256}).png({palette:true,colours:256,effort:10}).toBuffer();
writeFileSync(path.join(output,'favicon.svg'),`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><title>Việt Nam Open World</title><rect width="64" height="64" rx="10" fill="#160b1e"/><image x="0" y="15.24" width="64" height="33.52" href="data:image/png;base64,${embedded.toString('base64')}"/></svg>\n`);
writeFileSync(path.join(output,'site.webmanifest'),JSON.stringify({name:'Việt Nam Open World',short_name:'Việt Nam',lang:'vi',start_url:'/',display:'standalone',background_color:'#160b1e',theme_color:'#160b1e',icons:[{src:'/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'}]},null,2)+'\n');