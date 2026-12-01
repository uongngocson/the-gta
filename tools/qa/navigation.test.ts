import {describe,it,expect} from 'vitest';
import {mapToScreen,screenToMap,zoomMap,NavigationCamera,clipRing} from '@vnhcm/map2d';
import { routeReadout } from '@vnhcm/routing';
import { BranchIndex, nearestGameServices, type BranchKind } from '@vnhcm/venues';
import type { Route } from '@vnhcm/routing';
import type { BranchSite } from '@vnhcm/venues';

describe('TP.HCM navigation coordinates and lifecycle boundaries',()=>{
 it('inverts map/screen transforms at every bearing and floating-origin-scale coordinate',()=>{
  const size={width:1366,height:768};
  for(const bearing of [0,.5,Math.PI,-Math.PI/2])for(const point of [{x:687.4,z:-2167.6},{x:2800,z:2600},{x:55000,z:-100000}]){
   const view={x:point.x-17,z:point.z+31,scale:.65,bearing},screen=mapToScreen(point.x,point.z,view,size),back=screenToMap(screen.x,screen.y,view,size);
   expect(back.x).toBeCloseTo(point.x,7);expect(back.z).toBeCloseTo(point.z,7);
  }
 });
 it('keeps the point under the cursor fixed during clamped zoom',()=>{
  const size={width:1600,height:900},view={x:2700,z:2500,scale:.6,bearing:.7};
  const before=screenToMap(1100,310,view,size),next=zoomMap(view,size,1100,310,100,.0035),after=screenToMap(1100,310,next,size);
  expect(next.scale).toBe(5);expect(after.x).toBeCloseTo(before.x,7);expect(after.z).toBeCloseTo(before.z,7);
 });
 it('takes the shortest heading transition across ±pi without mutating simulation',()=>{
  const c=new NavigationCamera(),p=Object.freeze({x:10,z:20,yaw:Math.PI-.01,speed:0}),a=c.update(p,'heading',.1),b=c.update({...p,yaw:-Math.PI+.01},'heading',.1);
  expect(Math.abs(b.bearing!-a.bearing!)).toBeLessThan(.03);expect(p.x).toBe(10);expect(p.z).toBe(20);
 });
 it('snaps the visual camera after fast travel instead of sweeping across the city',()=>{
  const c=new NavigationCamera();c.update({x:0,z:0,yaw:0,speed:0},'heading',.1);
  const v=c.update({x:50000,z:-20000,yaw:1,speed:0},'heading',.1);expect(v.x).toBe(50000);expect(v.z).toBe(-20000);
 });
 it('clips large coastline rings only to the requested tile',()=>{
  const result=clipRing(Float32Array.from([-1e5,-1e5,1e5,-1e5,1e5,1e5,-1e5,1e5]),0,0,2048,2048);
  expect(result.length).toBeGreaterThanOrEqual(8);for(let i=0;i<result.length;i+=2){expect(result[i]).toBeGreaterThanOrEqual(0);expect(result[i]).toBeLessThanOrEqual(2048);expect(result[i+1]).toBeGreaterThanOrEqual(0);expect(result[i+1]).toBeLessThanOrEqual(2048);}
 });
 it('rejects rings outside the visible tile',()=>{expect(clipRing(Float32Array.from([20,20,30,20,30,30,20,30]),0,0,10,10).length).toBe(0);});
 it('reads remaining distance and the next instruction from the actual route geometry',()=>{
  const route:Route={graphHash:0,edges:[],start:{edgeId:0,t:0},goal:{edgeId:1,t:1},distanceM:200,etaSec:100,polyline:[{x:0,y:0,z:0},{x:100,y:0,z:0},{x:100,y:0,z:100}],cumM:[0,100,200],instructions:[{atM:100,turn:'left',text:'Rẽ trái',streetName:'Đường B'},{atM:200,turn:'arrive',text:'Đến nơi',streetName:'Đường B'}]};
  const read=routeReadout(route,{x:50,z:0});expect(read.remainingM).toBe(150);expect(read.etaSec).toBe(75);expect(read.next?.text).toBe('Rẽ trái');expect(read.distanceToTurnM).toBe(50);
 });
 it('selects one closest actual branch per service type',()=>{
  const box=(x:number)=>({x,z:0,fx:0,fz:1,w:10,d:10});
  const site=(id:string,kind:BranchKind,x:number):BranchSite=>({id,kind,name:id,street:'Đường thử',source:'test',lot:box(x),mask:box(x),curb:{x,z:-6},door:{x,z:-4},curbYaw:0,edge:0});
  const a=nearestGameServices(new BranchIndex([site('far','bank',1000),site('near','bank',10),site('charge','charging',50)]),0,0);
  expect(a).toHaveLength(2);expect(a[0]?.site.id).toBe('near');expect(a[1]?.place.category).toBe('Trạm sạc VinFast');
 });
});
