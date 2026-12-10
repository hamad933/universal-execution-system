import assert from 'node:assert/strict';
import {admitSpatialCollections} from '../dist/foundation/spatial/collections.js';
const authoredCollection={id:'long-collection',name:'Long collection name '.repeat(40),description:'Long authored description '.repeat(240),color:'#3b82f6',nodeIds:[]};
assert.deepEqual(admitSpatialCollections([authoredCollection]),[authoredCollection]);
console.log('PASS V09 spatial collection admission retains full long name and description');
import {sanitizeStructuredInlineHTML,hasActiveStructuredHTML} from '../dist/foundation/structured/sanitization-policy.js';
import {ScopedPreferencesOwner} from '../dist/foundation/global/preferences/store.js';
import {defineContextDescriptorProvider,normalizeContextDescriptor} from '../dist/foundation/global/context-descriptor-contract.js';
import {DurableAuditRuntimeAdapter} from '../dist/adapters/audit.js';
import {storeSpatialPlacement,restoreSpatialPlacementHistory,admitSpatialWorkingPresentation} from '../dist/foundation/spatial/working-presentation.js';
import {rememberStructuralRemoval,restoreStructuralRemoval} from '../dist/foundation/spatial/structural-removal-history.js';
import {spatialClipboardSession,enqueueSpatialClipboardPaste,recordSpatialClipboardMutation,reconcileSpatialClipboard,createSpatialClipboardSave} from '../dist/foundation/spatial/clipboard-session.js';
import {CepSqlitePersistenceProvider} from '../stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
import {ReleaseCandidateProvider} from '../stack/local-runtime/persistence/release-candidate-provider.mjs';
import {mkdtempSync,rmSync,copyFileSync,realpathSync} from 'node:fs';
import {NotesProvider} from '../stack/local-runtime/persistence/notes-provider.mjs';
import {StructureOrganizationProvider} from '../stack/local-runtime/persistence/structure-provider.mjs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

const inert='<code>onclick=run() url(example) expression(x) &lt;script&gt; data:text/html javascript:alert(1)</code>';
const clean=sanitizeStructuredInlineHTML(inert);
assert.equal(clean.safe,true);assert.match(clean.html,/onclick=run\(\) url\(example\) expression\(x\)/);
assert.equal(hasActiveStructuredHTML(clean.html),false);
for(const active of ['<span onclick="x()">x</span>','<a href="java&#x73;cript:alert(1)">x</a>','<script>x</script>','<span style="background:url(x)">x</span>']){assert.equal(hasActiveStructuredHTML(active),true);assert.equal(hasActiveStructuredHTML(sanitizeStructuredInlineHTML(active).html),false);}
console.log('PASS A01 actual sanitizer; inert technical text and active-markup negative controls');

const local=new Map(),storage={getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)};
const prefs=new ScopedPreferencesOwner(storage);
for(let i=0;i<35;i++)assert.equal(prefs.saveProfile('Writer B profile '+i).ok,true);
const bindings=Object.fromEntries(Array.from({length:125},(_,i)=>['writerB.command'+i,'Ctrl+K']));
prefs.import({...prefs.export(),keybindings:bindings});assert.equal(prefs.save().ok,true);
const reopened=new ScopedPreferencesOwner(storage);assert.equal(Object.keys(reopened.export().profiles).length,35);assert.equal(Object.keys(reopened.export().keybindings).length,125);
console.log('PASS C07/C08 actual preference model/storage round-trip; binding eligibility is separately scoped');

const fields=Array.from({length:45},(_,i)=>({id:'f'+i,label:'Field '+i,value:'value '+i}));
const actions=Array.from({length:30},(_,i)=>({id:'action'+i,label:'Action '+i,enabled:true,payload:{id:i}}));
const provider=defineContextDescriptorProvider({id:'writerB',family:'structured',owner:'test',describe:()=>null});
const descriptor=normalizeContextDescriptor(provider,{id:'test',providerId:provider.id,family:provider.family,subject:'Subject',domainOwner:'test',lenses:Array.from({length:10},(_,i)=>({id:'lens'+i,label:'Lens '+i,tabs:Array.from({length:10},(_,j)=>({id:'t'+j,label:'Tab '+j,fields,actions}))}))});
assert.equal(descriptor.lenses.length,10);assert.equal(descriptor.lenses[9].tabs.length,10);assert.equal(descriptor.lenses[9].tabs[9].fields[44].value,'value 44');assert.equal(descriptor.lenses[9].tabs[9].actions.length,30);
console.log('PASS D01/D02 actual descriptor owner; no silent count truncation');

const count=20001;let cycle=false;
const transport={request:async(method,path)=>{const u=new URL(path,'http://test.invalid'),cursor=u.searchParams.get('cursor'),from=Number(cursor||0),n=Math.min(count-from,200),annotations=u.pathname.endsWith('annotations'),key=annotations?'annotations':'events';return {ok:true,[key]:Array.from({length:n},(_,j)=>{const i=from+j+1;return annotations?{schema:'CEP_AUDIT_ANNOTATION_V1',annotationId:'a'+i,eventId:'e'+i,revision:1}:{schema:'CEP_AUDIT_EVENT_V1',eventId:'e'+i,sequence:i,hash:'h'+i}}),pagination:{cursor,nextCursor:cycle&&from===400?'200':from+n<count?String(from+n):null,returned:n},observedScope:{count,watermarkHash:'stable'},provider:{owner:'AuditEventProvider',storage:'fixture'}}}};
const audit=new DurableAuditRuntimeAdapter({transport});
let receipt=await audit.searchAll();assert.equal(receipt.ok,true);assert.equal(receipt.events.length,count);assert.equal(receipt.pagination.pages,101);
receipt=await audit.refreshAnnotations();assert.equal(receipt.ok,true);assert.equal(receipt.annotations.length,count);assert.equal(receipt.pages,101);
cycle=true;assert.equal((await audit.searchAll()).ok,false);assert.equal(audit.state.events.length,count);
console.log('PASS C04/C05 actual pagination adapter with 20,001-record injected provider; cycle negative control');

const owner={spatialPresentation:{},version:1},scope='scope';
for(let x=0;x<=65;x++)storeSpatialPlacement(owner,scope,{positions:{n:{x,y:0}},camera:{x:0,y:0,zoom:1}});
owner.spatialPresentation=admitSpatialWorkingPresentation(JSON.parse(JSON.stringify(owner.spatialPresentation)));
assert.equal(owner.spatialPresentation[scope].history.length,65);
for(let x=64;x>=0;x--){assert.equal(restoreSpatialPlacementHistory(owner,scope).ok,true);assert.equal(owner.spatialPresentation[scope].positions.n.x,x);}
for(let x=1;x<=65;x++){assert.equal(restoreSpatialPlacementHistory(owner,scope,true).ok,true);assert.equal(owner.spatialPresentation[scope].positions.n.x,x);}
const removal={spatialPresentation:{},version:1},mk=remaining=>({scopeId:'scope',revisionId:'r',workingStateId:'current',facts:{ids:Array.from({length:remaining},(_,i)=>'n'+i)},placement:null});
for(let n=25;n>0;n--)rememberStructuralRemoval(removal,mk(n),mk(n-1),['n'+(n-1)]);
let current=mk(0);
for(let n=1;n<=25;n++){assert.equal(restoreStructuralRemoval(removal,current,false,(facts,placement)=>{current={...current,facts};removal.spatialPresentation=placement}).ok,true);assert.equal(current.facts.ids.length,n);}
console.log('PASS E01/E02 actual history owners, 65 placement moves and 25 removals; roundtrip and undo/redo');

const session=spatialClipboardSession({},'proof'),a={intent:'cut'},b={intent:'copy'};let active='A',mutationCount=0,recovered=0;
const first=async()=>({ok:false,code:'ACK_LOST'});first.recover=async()=>{recovered++;return {ok:true,persisted:true,readback:true}};
await enqueueSpatialClipboardPaste(session,a,'A',()=>active==='A',first,()=>true,async()=>{mutationCount++;recordSpatialClipboardMutation(a,'cut',{ok:true},'A');return reconcileSpatialClipboard(a,'A',first);});
active='B';const good=async()=>({ok:true,persisted:true,readback:true});
const next=await enqueueSpatialClipboardPaste(session,b,'B',()=>active==='B',good,()=>true,async()=>{mutationCount++;recordSpatialClipboardMutation(b,'copy',{ok:true},'B');return reconcileSpatialClipboard(b,'B',good);});
assert.equal(next.ok,true);assert.equal(recovered,1);assert.equal(mutationCount,2);assert.equal(a.moveSettled,true);assert.equal(a.pending,null);
console.log('PASS B02 actual session queue with injected original-owner recovery and independent gesture');

const root=mkdtempSync(join(tmpdir(),'cep-writer-b-'));let db;
try{
 assert.ok(process.argv[2],'approved isolated qualification fixture required');
 const databasePath=join(realpathSync(root),'cep.sqlite');copyFileSync(process.argv[2],databasePath);process.env.CEP_SQLITE_PATH=databasePath;
 db=new CepSqlitePersistenceProvider({databasePath});
 const release=new ReleaseCandidateProvider(db,{stagingRoot:root});
 for(const size of [1024,1048577,4194304,52*1024*1024]){
  const start=performance.now(),memoryBefore=process.memoryUsage(),bytes=Buffer.alloc(size,0x5a),digest=createHash('sha256').update(bytes).digest('hex');
  const candidate=release.create({candidateId:'candidate-'+size,commitSHA:'a'.repeat(40),treeSHA:'b'.repeat(40),artifactDigest:digest,artifactBase64:bytes.toString('base64')});
  assert.equal(candidate.persisted,true);assert.equal(candidate.candidate.artifactSize,size);assert.equal(candidate.candidate.artifactIntegrity,'VERIFIED_BYTES');assert.equal(candidate.candidate.authorization,'NONE');assert.equal(release.readBytes(digest,{materialize:false}).size,size);assert.deepEqual(release.readBytes(digest).bytes,bytes);
  if(size>50*1024*1024)console.log('PASS C06 large artifact',JSON.stringify({size,digest,elapsedMs:performance.now()-start,memoryBefore,memoryAfter:process.memoryUsage(),authorization:candidate.candidate.authorization}));
 }
 assert.throws(()=>release.create({candidateId:'wrong',commitSHA:'a'.repeat(40),treeSHA:'b'.repeat(40),artifactDigest:'c'.repeat(64),artifactBase64:'YQ=='}),/RELEASE_ARTIFACT_BYTES_DIGEST_MISMATCH/);
 console.log('PASS C06 isolated real SQLite and artifact custody, 1 KiB, 1 MiB+1 byte, 4 MiB, 52 MiB, wrong-digest negative');
 const notes=new NotesProvider(db),structure=new StructureOrganizationProvider(db,notes);
 const templateId=db.connection.prepare('SELECT note_id FROM note_catalog ORDER BY note_id LIMIT 1').get().note_id,template=notes.exact(templateId).document;
 const noteId=i=>'writer-b-proof-note-'+String(i).padStart(3,'0');
 const newNote=i=>{const id=noteId(i),document={...structuredClone(template),id:'structured-note-content::'+id,revision:'structured-note-content-r1',title:'Writer B '+i,blocks:[{id:'writer-b-block-'+i,type:'paragraph',html:'<code>onclick=example() url(x)</code> '+i,dir:'auto'}]};const created=notes.create({noteId:id,document,binding:{},operationId:'writer-b-create-'+i});assert.equal(created.persisted,true);return id;};
 const destination=newNote(0),sources=Array.from({length:101},(_,i)=>newNote(i+1)),firstSource=sources[0];
 const markDirty=id=>{const before=notes.exact(id),document=structuredClone(before.document);document.blocks[0].html+=' latest unsaved edit';const draft=db.autosaveWorkingDraft({document,baseRevisionId:before.revisionId,workingRevision:2,dirty:true});assert.equal(draft.ok,true,JSON.stringify(draft));assert.ok(notes.exact(id).workingDraft);return document.blocks[0].html;};
 const latest=markDirty(firstSource),targets=Array.from({length:101},(_,i)=>{const id='writer-b-proof-collection-'+i;assert.equal(notes.collection({id,name:'Writer B '+i,order:i}).persisted,true);return {kind:'collection',id};});
 const source={kind:'note',id:firstSource},transferPlan=structure.transferPlan(source),transfer=structure.mutate({surface:'notes',action:'transfer',expectedRevision:structure.read('notes').revision,operationId:'writer-b-proof-transfer',source,planDigest:transferPlan.digest,intent:'copy',mode:'mirror',targets});
 assert.equal(transfer.persisted,true);assert.equal(transfer.transferReceipt.results.length,101);assert.equal(notes.exact(firstSource).document.blocks[0].html,latest);assert.equal(notes.exact(firstSource).workingDraft,null);assert.equal(structure.read('notes').nodes.filter(n=>n.noteId===firstSource&&targets.some(t=>t.id===n.parentId)).length,101);
 console.log('PASS B03/C01 isolated actual provider: dirty note Copy To, 101 destinations, exact committed content');
 const latestMerge=markDirty(sources[1]),plan=notes.mergePlan({destinationId:destination,sourceIds:sources}),merge=notes.merge({plan,operationId:'writer-b-proof-merge'});
 assert.equal(merge.persisted,true);assert.equal(merge.provenance.sources.length,101);assert.equal(merge.document.blocks.length,102);assert.ok(merge.document.blocks.some(b=>b.html===latestMerge));assert.equal(notes.exact(sources[1]).workingDraft,null);
 console.log('PASS B04/C02 isolated actual provider: merge 101 sources including unsaved edits, exact source provenance');
 const tagLabels=Array.from({length:101},(_,i)=>'writer-b-proof-tag-'+i),tags=notes.bulk({notes:[{noteId:destination,version:notes.row(destination).version}],action:'add-tags',value:tagLabels});
 assert.equal(tags.persisted,true);assert.equal(notes.row(destination).tags.filter(t=>tagLabels.includes(t.label)).length,101);
 const longTag='writer-b-long-tag-'+ ' meaningful authored text'.repeat(30),longName='Writer B '+ ' collection title'.repeat(40),longDescription='Meaningful authored content. '.repeat(220);
 const longTags=notes.bulk({notes:[{noteId:destination,version:notes.row(destination).version}],action:'add-tags',value:[longTag]});assert.equal(longTags.persisted,true);assert.ok(notes.row(destination).tags.some(t=>t.label===longTag));
 const longCollectionId='writer-b-long-collection';assert.equal(notes.collection({id:longCollectionId,name:longName,order:101}).persisted,true);
 assert.equal(notes.organization().collections.find(n=>n.collection_id===longCollectionId)?.name,longName);
 const folderId='writer-b-long-library-folder';const created=structure.mutate({surface:'library',action:'create',expectedRevision:structure.read('library').revision,operationId:'writer-b-create-long-folder',node:{id:folderId,kind:'folder',label:longName}});assert.equal(created.ok,true,JSON.stringify(created));
 const updated=structure.mutate({surface:'library',action:'properties',expectedRevision:structure.read('library').revision,operationId:'writer-b-long-folder-description',id:folderId,patch:{description:longDescription}});
 assert.equal(updated.ok,true,JSON.stringify(updated));const stored=structure.read('library').nodes.find(n=>n.id===folderId);assert.equal(stored.label,longName);assert.equal(stored.description,longDescription);
 console.log('PASS V09 real provider long tag, organization name and description roundtrip');
 console.log('PASS C03 isolated actual provider: 101 persisted tags and readback');
}finally{db?.close();rmSync(root,{recursive:true,force:true});}
console.log('PASS WRITER_B_FOCUSED_PROOF (scoped, not full UI qualification)');
