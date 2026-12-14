import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {projectKocReaderContent,kocReaderPolicy} from './tools/koc-reader-projection.mjs';
import {sha256,validatePackage} from './tools/native-knowledge-package.mjs';
import {nativeKnowledgeSchema,validateNativeKnowledge,nativeKnowledgeBatchAdmission,nativeKnowledgeContentDigest} from './stack/local-runtime/persistence/native-knowledge-admission.mjs';
import {CepSqlitePersistenceProvider} from './stack/local-runtime/persistence/sqlite-persistence-provider.mjs';
import {editPosixPromptDraft} from './dist/foundation/operational/xterm-renderer.js';
const root=mkdtempSync(join(tmpdir(),'CEP_EVENT222_REMAINDER_')),databasePath=join(root,'cep.sqlite');new DatabaseSync(databasePath).close();process.env.CEP_SQLITE_PATH=databasePath;process.env.CEP_LOCAL_RUNTIME_ROOT=root;
const link=(id,label)=>'<a href="/?surface=library&amp;sourceDocumentId=koc-'+id.toLowerCase()+'-index#block-'+id.toLowerCase()+'-b1">'+label+'</a>';
const mk=(id,other,name)=>{
 const source={collectionId:id,logicalId:'KOC:synthetic:'+id,sha256:sha256(id),bytes:24};
 const html=[link(other,other+' Topic'),link(other,other.toLowerCase()+' Topic'),link(other,other+'9 Other'),link(other,other),'<a href="https://example.org">'+other+' External</a>','<code>'+other+' literal</code>'].join(' | ');
 const document={id:'koc-'+id.toLowerCase()+'-index',revision:'koc-'+'1'.repeat(32),title:name,titleDirection:'auto',tags:['science',name,name],blocks:[{id:id.toLowerCase()+'-b1',type:'paragraph',html,dir:'auto'}],provenance:{classification:'PREPARED_KOC_LEARNING',canonicalSourceAdmitted:false,collectionId:id,sourceIdentity:source.logicalId,surface:'library'},knowledge:{schema:nativeKnowledgeSchema,order:0,unit:'index',source,citations:[],collectionTitle:name}};
 const payload={schema:nativeKnowledgeSchema,collectionId:id,source,units:[{surface:'library',document}]},bytes=Buffer.from(JSON.stringify(payload)+'\n'),file=id+'.json';
 writeFileSync(join(root,file),bytes);return {payload,row:{collectionId:id,file,sha256:sha256(bytes),sourceSha256:source.sha256,units:1,identityAnchors:[],previousContentDigests:{}}};
};
const inputs=[mk('C03','M03','Security'),mk('M03','C03','Language')],manifest={schema:nativeKnowledgeSchema,collections:inputs.map(x=>x.row),findings:[],mathErrors:[],kocReaderPolicy:'koc.reader-semantics.v6'},overlay=new Map();
const req=(payload,previousContentDigests={})=>({payload,packageDigest:validateNativeKnowledge(payload).packageDigest,previousContentDigests});
let db;try{
 assert.equal((await validatePackage(root,manifest)).missing.length,0);
 db=new CepSqlitePersistenceProvider({databasePath});const apply=requests=>nativeKnowledgeBatchAdmission(db,{mode:'apply',requests});
 assert.equal(apply(inputs.map(x=>req(x.payload))).status,'PASS');
 const report=await projectKocReaderContent(root,manifest,overlay);
 assert.equal(report.policy,kocReaderPolicy);assert.equal(report.collections,2);assert.equal(report.linksRelabeled,4);
 assert.equal((await validatePackage(root,manifest,overlay)).missing.length,0);
 const requests=inputs.map(({payload,row})=>{
  const fixed=JSON.parse(overlay.get(row.file)),before=payload.units[0].document,after=fixed.units[0].document,other=row.collectionId==='C03'?'M03':'C03';
  assert.deepEqual(after.tags,['science',before.title]);assert.equal(after.title,before.title);
  assert.equal(after.blocks[0].html,[link(other,'Topic'),link(other,'Topic'),link(other,other+'9 Other'),link(other,other),'<a href="https://example.org">'+other+' External</a>','<code>'+other+' literal</code>'].join(' | '));
  assert.deepEqual(row.previousContentDigests[before.id],[nativeKnowledgeContentDigest(before)]);
  writeFileSync(join(root,row.file),overlay.get(row.file));return req(fixed,row.previousContentDigests);
 });
 assert.throws(()=>apply(requests.map(x=>req(x.payload))),/KNOWLEDGE_UPDATE_CONFLICT/);
 const updated=apply(requests);assert.equal(updated.status,'PASS');assert.deepEqual(updated.outcomes.flatMap(x=>x.documents.map(d=>d.action)),['UPDATE','UPDATE']);
 assert.deepEqual(apply(requests).outcomes.flatMap(x=>x.documents.map(d=>d.action)),['REPLAY','REPLAY']);
 db.close();db=new CepSqlitePersistenceProvider({databasePath});
 for(const r of requests){const d=r.payload.units[0].document;assert.equal(nativeKnowledgeContentDigest(db.readCommitted(d.id).document),nativeKnowledgeContentDigest(d));}
 const again=new Map();assert.equal((await projectKocReaderContent(root,manifest,again)).collections,0);assert.equal(again.size,0);
 console.log('PASS_EVENT222_R1_R2_PROJECTION_AND_SQLITE',JSON.stringify({collections:2,links:4,provider:'ACTUAL_ISOLATED',idempotent:true}));
 const edit=(line,cursor,key,pasted=false)=>editPosixPromptDraft({line,cursor,pasted},key);
 assert.deepEqual(edit('alpha beta',10,'backspace'),{line:'alpha ',cursor:6,pasted:false});
 assert.deepEqual(edit('alpha beta gamma',6,'delete'),{line:'alpha  gamma',cursor:6,pasted:false});
 assert.deepEqual(edit('alpha beta',10,'w'),{line:'alpha ',cursor:6,pasted:false});
 assert.deepEqual(edit('alpha beta gamma',10,'u',true),{line:' gamma',cursor:0,pasted:true});
 assert.deepEqual(edit('hello',0,'backspace'),{line:'hello',cursor:0,pasted:false});
 assert.deepEqual(edit('a مرحبا',7,'backspace'),{line:'a ',cursor:2,pasted:false});
 assert.equal(edit('abc',1,'x'),null);
 console.log('PASS_EVENT222_R3_POSIX_DRAFT_MODEL',{cases:7,provider:'NOT_EXERCISED_BY_MODEL'});
}finally{db?.close();rmSync(root,{recursive:true,force:true});}
