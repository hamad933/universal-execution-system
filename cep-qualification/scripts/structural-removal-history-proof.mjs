import assert from 'node:assert/strict';
import {W03LabDomain} from '../dist/adapters/labs/domain.js';
import {W03EnterpriseDomain} from '../dist/adapters/enterprise/domain.js';
import {createEnterpriseAdapter} from '../dist/adapters/w03-enterprise.js';
import {captureSpatialPlacement} from '../dist/foundation/spatial/working-presentation.js';
const positions={a:{x:40,y:80},b:{x:270,y:80},c:{x:500,y:80},d:{x:730,y:80}};
const frame={positions,collections:[{id:'group-ab',name:'AB group',description:'',color:'#4477aa',nodeIds:['a','b'],boundsMode:'AUTO_FIT_CONTENT'}],camera:{x:24,y:36,zoom:.75}};
const edges=[{id:'ab',source:'a',target:'b',type:'DEPENDS_ON',direction:'directed'},{id:'bc',source:'b',target:'c',type:'DEPENDS_ON',direction:'directed'},{id:'cd',source:'c',target:'d',type:'DEPENDS_ON',direction:'directed'}];

const build=surface=>{
 if(surface==='labs'){const d=new W03LabDomain({definition:{id:'proof-lab',revision:'r1',title:'Proof lab',tasks:Object.keys(positions).map(id=>({id,title:id,nodeType:'action'})),dependencies:edges.map(e=>({id:e.id,from:e.source,to:e.target,type:'depends'}))}});d.setSpatialPlacement(d.definition.id,frame);return d;}
 const r=createEnterpriseAdapter({fixture:false}),d=new W03EnterpriseDomain({relationAdapter:r,revisionId:'proof-r1'});
 assert.ok(d.addObjects({items:Object.keys(positions).map(id=>({id,label:id,type:'Service'})),expectedVersion:d.version,initializeDraft:true}).ok);
 r.hydrateWorkingProjection({nodes:r.nodes,records:edges,version:r.version});d.setSpatialPlacement(d.enterpriseId,frame);return d;
};
const scope=(s,d)=>s==='labs'?d.definition.id:d.enterpriseId;
const state=(s,d)=>({nodes:structuredClone(s==='labs'?d.definition.tasks:d.relations.nodes),edges:structuredClone(s==='labs'?d.definition.dependencies:d.relations.records),placement:structuredClone(d.spatialPresentation[scope(s,d)])});
const input=(s,d,refs,withContents=false)=>({refs,withContents,scopeId:scope(s,d),expectedVersion:d.version,frame:{positions:d.spatialPresentation[scope(s,d)].positions,collections:d.spatialPresentation[scope(s,d)].collections,camera:d.spatialPresentation[scope(s,d)].camera},...(s==='enterprise'?{expectedRelationVersion:d.relations.version}:{})});
for(const surface of ['labs','enterprise']){
 const d=build(surface),before=state(surface,d),version=d.version;
 const removed=d.removeSelection(input(surface,d,[{kind:'collection',id:'group-ab'}],true));
 assert.ok(removed.ok);assert.deepEqual(removed.taskIds,['a','b']);assert.deepEqual(removed.edgeIds,['ab','bc']);assert.deepEqual(state(surface,d).nodes.map(n=>n.id),['c','d']);assert.deepEqual(state(surface,d).edges.map(e=>e.id),['cd']);assert.ok(d.version>version);
 assert.ok(d.removalHistoryAvailable());const after=state(surface,d);
 assert.ok(d.restoreRemoval().ok);assert.deepEqual(state(surface,d),before);assert.ok(d.removalHistoryAvailable(true));assert.ok(d.restoreRemoval(true).ok);assert.deepEqual(state(surface,d),after);
 assert.ok(d.restoreRemoval().ok);assert.ok(d.removeSelection(input(surface,d,[{kind:'node',id:'a'}])).ok);assert.ok(d.removeSelection(input(surface,d,[{kind:'node',id:'b'}])).ok);assert.ok(d.restoreRemoval().ok);assert.ok(d.restoreRemoval().ok);assert.deepEqual(state(surface,d),before);
 assert.ok(d.restoreRemoval(true).ok);assert.ok(d.restoreRemoval(true).ok);assert.deepEqual(state(surface,d).nodes.map(n=>n.id),['c','d']);
 const saved=state(surface,d),current=saved.placement;d.setSpatialPlacement(scope(surface,d),{...current,positions:{...current.positions,c:{x:900,y:900}}});assert.equal(d.removalHistoryAvailable(),false);assert.equal(d.restoreRemoval().ok,false);assert.equal(state(surface,d).placement.positions.c.x,900);
 const other=build(surface),only=other.removeSelection(input(surface,other,[{kind:'collection',id:'group-ab'}],false));assert.ok(only.presentationOnly);assert.equal(state(surface,other).nodes.length,4);assert.equal(state(surface,other).edges.length,3);assert.equal(other.removalHistoryAvailable(),false);
 const fenced=build(surface);fenced.removeSelection(input(surface,fenced,[{kind:'node',id:'a'}]));fenced.publicationPending=true;assert.equal(fenced.removalHistoryAvailable(),false);
 if(surface==='enterprise'){const p=build(surface);p.relations.nodes.find(n=>n.id==='a').source='Enterprise-backed';assert.throws(()=>p.removeSelection(input(surface,p,[{kind:'node',id:'a'}])),/OWNED_DRAFT_OBJECT_REQUIRED/);assert.equal(p.relations.nodes.length,4);}
 const transfer=build(surface),selected=[{kind:'node',id:'a'}],fragment=transfer.captureSelectionTransfer(input(surface,transfer,selected));
 if(surface==='labs')transfer.author({op:'updateTask',taskId:'d',patch:{title:'Newer unrelated task'},expectedVersion:transfer.version});else transfer.renameObject({id:'d',label:'Newer unrelated object',expectedVersion:transfer.version});
 const result=transfer.transferSelection({...input(surface,transfer,[]),fragment,intent:'cut',anchor:{x:950,y:260}});
 assert.ok(result.ok);assert.equal(transfer.spatialPresentation[scope(surface,transfer)].positions.a.x,950);
 assert.equal(state(surface,transfer).nodes.filter(n=>n.id==='a').length,1);
 const unrelated=state(surface,transfer).nodes.find(n=>n.id==='d');assert.equal(surface==='labs'?unrelated.title:unrelated.label,surface==='labs'?'Newer unrelated task':'Newer unrelated object');
 const stale=build(surface),staleFragment=stale.captureSelectionTransfer(input(surface,stale,selected));
 if(surface==='labs')stale.author({op:'updateTask',taskId:'a',patch:{title:'Changed selected task'},expectedVersion:stale.version});else stale.renameObject({id:'a',label:'Changed selected object',expectedVersion:stale.version});
 assert.throws(()=>stale.transferSelection({...input(surface,stale,[]),fragment:staleFragment,intent:'cut',anchor:{x:950,y:260}}),/CLIPBOARD_CUT_STALE/);
 console.log('PASS V15 '+surface+' actual semantic cut transfer with unrelated edit and changed selected negative');
 console.log('PASS '+surface+' structural removal exact facts, membership, incident edges, multi-step undo/redo, stale placement and publication fences');
}
