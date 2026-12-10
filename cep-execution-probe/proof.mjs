import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {storeSpatialPlacement,restoreSpatialPlacementHistory,admitSpatialWorkingPresentation} from './dist/foundation/spatial/working-presentation.js';
const m=JSON.parse(readFileSync(new URL('./manifest.json',import.meta.url),'utf8'));
for(const f of m.files){
 const b=readFileSync(new URL('./'+f.path,import.meta.url));
 assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),f.blob);
}
const id='asset-0',scope='placement-history',owner={spatialPresentation:{},authoring:'DRAFT'};
const positions=Object.fromEntries(Array.from({length:512},(_,i)=>['asset-'+i,{x:i*3,y:i*7}]));
const move=x=>storeSpatialPlacement(owner,scope,{positions:{...positions,[id]:{x,y:0}},camera:{x:0,y:0,zoom:1}});
const frame=()=>owner.spatialPresentation[scope];
move(0);
for(let i=1;i<=160;i++)assert.equal(move(i),true);
assert.equal(frame().history.length,160);
assert.equal(frame().future.length,0);
assert.equal(move(161),true);
const restored={spatialPresentation:admitSpatialWorkingPresentation(JSON.parse(JSON.stringify(owner.spatialPresentation))),authoring:'DRAFT'};
const current=()=>restored.spatialPresentation[scope];
for(let i=160;i>=0;i--){assert.equal(restoreSpatialPlacementHistory(restored,scope,false).ok,true);assert.equal(current().positions[id].x,i);}
assert.equal(restoreSpatialPlacementHistory(restored,scope,false).ok,false);
for(let i=1;i<=161;i++){assert.equal(restoreSpatialPlacementHistory(restored,scope,true).ok,true);assert.equal(current().positions[id].x,i);}
assert.equal(restoreSpatialPlacementHistory(restored,scope,true).ok,false);
assert.equal(restoreSpatialPlacementHistory(restored,scope,false).ok,true);
assert.equal(storeSpatialPlacement(restored,scope,{positions:{...positions,[id]:{x:2000,y:0}},camera:{x:0,y:0,zoom:1}}),true);
assert.equal(current().history.length,161);
assert.equal(current().future.length,0);
assert.equal(current().positions[id].x,2000);
assert.deepEqual(current().positions['asset-511'],positions['asset-511']);
console.log('CEP_EXACT_SOURCE_PLACEMENT_COMPONENT_PASS',JSON.stringify({source:m.source_commit,verifiedBlobs:m.files.length,positions:512,frames:161,undoRedo:322,scope:m.scope}));
