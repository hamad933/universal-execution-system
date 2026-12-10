export async function seedOwnerStructuralRemovalUI(surface){
 const {DomainWorkingStateClient}=await import('/adapters/persistence/domain-state-client.js');
 const persistence=new DomainWorkingStateClient(surface),stateId='isolated-owner-removal-'+surface+'-'+crypto.randomUUID();
 const positions={a:{x:40,y:80},b:{x:270,y:80},c:{x:500,y:80},d:{x:730,y:80}};
const frame={positions,collections:[{id:'group-ab',name:'AB group',description:'',color:'#4477aa',nodeIds:['a','b'],boundsMode:'AUTO_FIT_CONTENT'}],camera:{x:24,y:36,zoom:.75}};
const edges=[{id:'ab',source:'a',target:'b',type:'DEPENDS_ON',direction:'directed'},{id:'bc',source:'b',target:'c',type:'DEPENDS_ON',direction:'directed'},{id:'cd',source:'c',target:'d',type:'DEPENDS_ON',direction:'directed'}];

 let d;
 if(surface==='labs'){const {W03LabDomain}=await import('/adapters/labs/domain.js');d=new W03LabDomain({definition:{id:stateId,revision:'local-r1',title:'Owner removal lab',tasks:Object.keys(positions).map(id=>({id,title:id,nodeType:'action'})),dependencies:edges.map(e=>({id:e.id,from:e.source,to:e.target,type:'depends'})),requiredTools:[],environment:{capabilities:[]}},persistence});d.setSpatialPlacement(d.definition.id,frame);}
 else{const {W03EnterpriseDomain}=await import('/adapters/enterprise/domain.js'),{createEnterpriseAdapter}=await import('/adapters/w03-enterprise.js'),r=createEnterpriseAdapter({fixture:false});d=new W03EnterpriseDomain({relationAdapter:r,persistence,revisionId:'local-r1'});const added=d.addObjects({items:Object.keys(positions).map(id=>({id,label:id,type:'Service'})),expectedVersion:d.version,initializeDraft:true});if(!added.ok)throw Error('ENTERPRISE_PROOF_CREATE:'+JSON.stringify(added));r.hydrateWorkingProjection({nodes:r.nodes,records:edges,version:r.version});d.setSpatialPlacement(d.enterpriseId,frame);}
 d.workingStateId=stateId;await persistence.read(stateId);const saved=await d.saveDraft(stateId);if(!saved.persisted||!saved.readback)throw Error('REMOVAL_SEED_SAVE:'+JSON.stringify(saved));return {surface,stateId,scope:surface==='labs'?d.definition.id:d.enterpriseId};
}
export async function ownerStructuralRemovalUI(seed){
 const f=window.CEPFoundation,d=f.m0Composition?.domain,view=()=>f.spatialTools.view(),scope=seed.scope,surface=seed.surface;
 if(f.consumer!==surface||d.workingStateId!==seed.stateId)throw Error('REMOVAL_UI_SCOPE');
 const graph=()=>({nodes:(surface==='labs'?d.definition.tasks:d.relations.nodes).map(n=>n.id),edges:(surface==='labs'?d.definition.dependencies:d.relations.records).map(e=>e.id),groups:(d.spatialPresentation[scope]?.collections||[]).map(g=>[g.id,g.nodeIds])});
 const before=graph();if(before.nodes.join(',')!=='a,b,c,d'||before.edges.join(',')!=='ab,bc,cd'||before.groups.length!==1)throw Error('REMOVAL_UI_BASE:'+JSON.stringify(before));
 const v=view();v.selectTyped({kind:'collection',id:'group-ab'},{source:'owner-removal-proof'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const oldConfirm=window.confirm;let confirmations=0;window.confirm=()=>{confirmations++;return false;};
 const start=performance.now();let result;try{result=await f.registry.execute(surface+'.removeCollectionContents',{route:'owner-removal-proof'});}finally{window.confirm=oldConfirm;}
 const after=graph();if(!result?.ok||!result.receipt?.persisted||!result.receipt?.readback||confirmations||after.nodes.join(',')!=='c,d'||after.edges.join(',')!=='cd'||after.groups.length||!d.removalHistoryAvailable())throw Error('REMOVAL_UI_DELETE:'+JSON.stringify({result,confirmations,after,available:d.removalHistoryAvailable()}));
 const live=view();live.svg.focus({preventScroll:true});globalThis.__ownerRemoval={seed,d,graph,before,after};
 return {surface,before,after,confirmations,observedMs:performance.now()-start};
}
export async function ownerStructuralRemovalCheck(redo){
 const p=globalThis.__ownerRemoval,{d,seed}=p,expected=redo?p.after:p.before;
 for(let i=0;i<100;i++){if(d.storageState==='saved'&&JSON.stringify(p.graph())===JSON.stringify(expected))break;await new Promise(r=>setTimeout(r,25));}
 const actual=p.graph(),view=window.CEPFoundation.spatialTools.view(),read=await d.persistence.read(seed.stateId,null,'COMMITTED',true),payload=read.payload;
 const nodes=(seed.surface==='labs'?payload?.definition?.tasks:payload?.relationState?.nodes)?.map(n=>n.id),edges=(seed.surface==='labs'?payload?.definition?.dependencies:payload?.relationState?.records)?.map(e=>e.id);
 if(JSON.stringify(actual)!==JSON.stringify(expected)||JSON.stringify(nodes)!==JSON.stringify(expected.nodes)||JSON.stringify(edges)!==JSON.stringify(expected.edges)||!read.ok||d.storageState!=='saved'||view.model.nodes.some(n=>!expected.nodes.includes(n.id))||!expected.nodes.every(id=>view.model.nodes.some(n=>n.id===id)))throw Error('REMOVAL_UI_HISTORY:'+JSON.stringify({redo,actual,expected,nodes,edges,storage:d.storageState,rendered:view.model.nodes.map(n=>n.id),available:d.removalHistoryAvailable(!redo)}));
 view.svg.focus({preventScroll:true});return {surface:seed.surface,redo,graph:actual,providerRevision:read.revision,persisted:true};
}
