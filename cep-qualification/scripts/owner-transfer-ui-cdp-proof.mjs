export async function ownerTransferCapture(kind,intent){
 const f=window.CEPFoundation,a=f.m0Composition.adapter,v=f.spatialTools.view(),{spatialClipboardSession}=await import('/foundation/spatial/clipboard-session.js');
 const session=spatialClipboardSession(a,'visualize'),id=kind==='collection'?'owner-ui-group':'owner-ui-a';
 v.selectTyped({kind:kind==='collection'?'collection':'node',id},{source:'owner-transfer-proof'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const live=f.spatialTools.view();live.svg.focus({preventScroll:true});
 globalThis.__ownerTransfer={kind,intent,session,prior:session.capture,sourceId:id,baseNodes:a.model.nodes.map(n=>n.id),baseGroups:a.model.collections.map(g=>g.id)};
 return {kind,intent,refs:live.model.selectionKernel.selectedRefs()};
}
export async function ownerTransferDestination(step){
 const f=window.CEPFoundation,a=f.m0Composition.adapter,p=globalThis.__ownerTransfer;
 for(let i=0;i<100&&p.session.capture===p.prior;i++)await new Promise(r=>setTimeout(r,20));
 const c=p.session.capture;
 if(!c||c===p.prior||c.data?.intent!==p.intent||c.fragment?.refs?.length!==1||c.fragment.refs[0].id!==p.sourceId)throw Error('NATIVE_CAPTURE:'+JSON.stringify({kind:p.kind,intent:p.intent,capture:c?.data,refs:c?.fragment?.refs}));
 const v=f.spatialTools.view(),target='owner-ui-c';v.selectTyped({kind:'node',id:target},{source:'owner-transfer-proof'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 f.spatialTools.view().svg.focus({preventScroll:true});
 p.before={nodes:a.model.nodes.map(n=>n.id),groups:a.model.collections.map(g=>g.id),order:a.workingPathProjection().map(n=>n.representationId||n.id),camera:{...f.spatialTools.view().model.camera}};
 p.step=step;p.started=null;p.visibleAt=null;
 const observe=e=>{if(!e.isTrusted)return;p.started=performance.now();const watch=()=>{if(!p.session.busy&&!p.session.capture?.pending||performance.now()-p.started>10000)return;const refs=f.spatialTools.view()?.model.selectionKernel.selectedRefs();if(refs?.some(x=>x.id!==target)&&p.visibleAt===null)p.visibleAt=performance.now();requestAnimationFrame(watch);};requestAnimationFrame(watch);};document.addEventListener('paste',observe,{capture:true,once:true});
 return {step,kind:p.kind,intent:p.intent,before:p.before.nodes.length};
}
export async function ownerTransferFinish(){
 const f=window.CEPFoundation,a=f.m0Composition.adapter,p=globalThis.__ownerTransfer,c=p.session.capture;
 for(let i=0;i<300;i++){if(p.started!==null&&!p.session.busy&&!c.pending)break;await new Promise(r=>setTimeout(r,30));}
 if(p.started===null||p.session.busy||c.pending)throw Error('NATIVE_PASTE_NOT_SETTLED:'+JSON.stringify({started:p.started,busy:p.session.busy,pending:c.pending?.result,body:document.body.innerText.slice(-600)}));
 const after=a.model.nodes.map(n=>n.id),groups=a.model.collections.map(g=>g.id),fresh=after.filter(id=>!p.before.nodes.includes(id)),newGroups=groups.filter(id=>!p.before.groups.includes(id)),moving=p.intent==='cut'&&p.step===1;
 const expected=moving?0:p.kind==='collection'?2:1,expectedGroups=moving||p.kind!=='collection'?0:1;
 if(fresh.length!==expected||new Set(after).size!==after.length||newGroups.length!==expectedGroups||p.before.nodes.some(id=>!after.includes(id))||p.intent==='cut'&&!c.moveSettled)throw Error('REPEAT_TRANSFER_IDENTITIES:'+JSON.stringify({kind:p.kind,intent:p.intent,step:p.step,fresh,newGroups,moveSettled:c.moveSettled,before:p.before.nodes,after}));
 if(newGroups.length){const g=a.model.collections.find(x=>x.id===newGroups[0]);if(g.nodeIds.length!==fresh.length||g.nodeIds.some(id=>!fresh.includes(id)))throw Error('GROUP_MEMBERS_NOT_REMAPPED');}
 const stored=await a.persistence.read(a.workingStateId,null,'COMMITTED',true);
 if(!stored.ok||stored.payload.nodes.length!==after.length||fresh.some(id=>!stored.payload.nodes.some(n=>n.id===id))||newGroups.some(id=>!stored.payload.collections.some(g=>g.id===id)))throw Error('REPEAT_TRANSFER_DURABLE_READBACK');
 return {kind:p.kind,intent:p.intent,step:p.step,moving,created:fresh.length,groups:newGroups.length,moveSettled:c.moveSettled===true,receiptAndReadback:true,observedDOMSelectionMs:p.visibleAt===null?null:p.visibleAt-p.started,durableReadbackObservedMs:performance.now()-p.started,measurement:'TRUSTED_PASTE_TO_DOM_SELECTION_AND_PROVIDER_READBACK_NOT_PHYSICAL_PAINT'};
}
