import assert from 'node:assert/strict';
import {minimalViewportShift,adaptiveViewportClearance} from '../dist/foundation/global/viewport-intent.js';
const tests=[
 ['already visible',[30,70,0,100],0],
 ['below safe region with explicit clearance',[80,100,0,100,80,100,12],-12],
 ['above safe region with explicit clearance',[-10,20,0,100,-10,20,12],22],
 ['fully below with explicit clearance',[150,180,0,100,150,180,12],-92],
 ['oversized active target',[0,1000,0,100,50,60],0],
 ['oversized offscreen active target with explicit clearance',[0,1000,0,100,200,210,12],-122],
 ['large object visible',[30,500,0,100],0],
 ['rtl large object',[0,150,0,100,0,150,12,true],0],
 ['visible oversized interior',[-700,300,0,100],0],
 ['invalid input',[NaN,100,0,100],0]
];
for(const [name,args,expected] of tests)assert.equal(minimalViewportShift(...args),expected,name);
for(const [start,end,min,max] of [[80,100,0,100],[-10,20,0,100],[150,180,0,100],[400,500,0,300],[-30,0,0,120],[0,100,0,100]]){
 const span=max-min,size=end-start,margin=adaptiveViewportClearance(span,size),shift=minimalViewportShift(start,end,min,max);
 assert(margin>=0&&margin<=span/4&&2*margin+size<=span+1e-9);
 assert(start+shift>=min+margin-1e-9&&end+shift<=max-margin+1e-9,'comfortable fit');
 assert(Math.abs(shift-(start<min+margin?min+margin-start:end>max-margin?max-margin-end:0))<1e-9,'minimum shift');
 assert(Math.abs(minimalViewportShift(start+shift,end+shift,min,max))<1e-9,'stable repeat reveal');
}
assert(adaptiveViewportClearance(800,20)>adaptiveViewportClearance(100,20),'adaptive to port');
assert(adaptiveViewportClearance(100,95)<=2.5,'near full target');
for(const [start,end] of [[150,500],[-500,-30]]){
 const shift=minimalViewportShift(start,end,0,100),a=start+shift,b=end+shift;
 assert(b>25&&a<75,'oversized reveal reaches useful region');
 assert.equal(minimalViewportShift(a,b,0,100),0,'oversized reveal stable');
 assert(Math.abs(shift)<Math.abs(end-100)+Math.abs(start),'no jump to far boundary');
}
console.log('PASS_SEMANTIC_VIEWPORT_POLICY',tests.length+10);
