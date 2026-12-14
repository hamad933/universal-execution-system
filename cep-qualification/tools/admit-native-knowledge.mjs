import {parseArgs} from 'node:util';
import {nativeKnowledgeContentDigest} from '../stack/local-runtime/persistence/native-knowledge-admission.mjs';
import {loadNativeCollection,readPackage,validatePackage} from './native-knowledge-package.mjs';

const {positionals,values}=parseArgs({allowPositionals:true,options:{
  collection:{type:'string'},all:{type:'boolean'},previous:{type:'string'},api:{type:'string',default:'http://127.0.0.1:4174'}
}});
const [mode,path]=positionals;
if(!['validate','plan','stage','apply'].includes(mode)||!path||positionals.length!==2||values.all&&values.collection||
  mode==='apply'&&!values.collection&&!values.all){
  throw Error('USAGE: node tools/admit-native-knowledge.mjs validate|plan|stage|apply IMPORT_DIRECTORY [--collection C03 | --all] [--previous PREVIOUS_IMPORT_DIRECTORY] [--api LOOPBACK_URL]');
}
const base=new URL(values.api);
if(base.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(base.hostname)||base.pathname!=='/'||base.search||base.hash||base.username||base.password){
  throw Error('EXPLICIT_LOCAL_PROVIDER_REQUIRED');
}

async function request(route,input){
  const response=await fetch(new URL('/v1/import/knowledge/'+route,base),{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)
  });
  const result=await response.json();
  if((!response.ok||!result.ok)&&result.status!=='PARTIAL')throw Object.assign(Error(result.code||'KNOWLEDGE_PROVIDER_REQUEST_FAILED'),{result});
  return result;
}

const {manifest,digest}=await readPackage(path);
const selected=values.collection?manifest.collections.filter(row=>row.collectionId===values.collection):manifest.collections;
if(!selected.length)throw Error('COLLECTION_NOT_IN_IMPORT_MANIFEST');
const graph=await validatePackage(path,manifest);
const report={mode,collections:selected.length,units:selected.reduce((sum,row)=>sum+row.units,0),
  verifiedReferences:graph.linkStats.resolved,missing:graph.missing,
  findings:manifest.findings.length,mathErrors:manifest.mathErrors.length,pending:graph.linkStats.pending,
  artifactRecords:graph.artifactGroup?.artifacts.length??0};
let status=graph.missing.length?'FAIL':manifest.preparationStatus!=='PREPARED'||report.findings||report.mathErrors||report.pending?'REVIEW_REQUIRED':'PASS';
if(status==='PASS'&&mode!=='validate'){
  const previous=values.previous?(await readPackage(values.previous)).manifest:null;
  const requests=[];
  for(const row of selected){
    const {payload,validation}=await loadNativeCollection(path,row);
    const basis=previous?.collections.find(item=>item.collectionId===row.collectionId);
    const previousUnits=basis?(await loadNativeCollection(values.previous,basis)).payload.units:[];
    const previousContentDigests={...row.previousContentDigests};
    for(const {document} of previousUnits){
      previousContentDigests[document.id]=[nativeKnowledgeContentDigest(document),...(previousContentDigests[document.id]??[])];
    }
    requests.push({payload,packageDigest:validation.packageDigest,previousContentDigests});
  }
  if((await readPackage(path)).digest!==digest)throw Error('KNOWLEDGE_MANIFEST_CHANGED_DURING_PREFLIGHT');
  if(mode==='stage'){
    report.outcomes=[];
    for(const input of requests)report.outcomes.push(await request('stage',input));
  }else{
    const group=!values.collection?graph.artifactGroup:null;
    const before=group?await request('plan-set',{requests}):null;
    if(before?.status==='PASS'){
      report.artifactPlan=await request('plan-domains',{group,plannedDocumentIds:before.outcomes.flatMap(record=>record.documents.map(row=>row.documentId))});
    }
    const result=before&&(mode==='plan'||before.status!=='PASS'||report.artifactPlan?.status==='FAIL')?before:await request(mode+'-set',{requests});
    Object.assign(report,result);
    status=result.status;
    if(report.artifactPlan?.status==='FAIL')status='FAIL';
    if(mode==='apply'&&group&&status==='PASS'){
      try{report.artifactApply=await request('apply-domains',{group});}
      catch(error){
        report.artifactApply={ok:false,status:'PARTIAL',code:error.result?.code??error.message,
          reconciliation:'Run the same read-only plan to reconcile the committed document and artifact outcomes before retrying.'};
      }
      status=report.artifactApply.status==='PASS'?'PASS':'PARTIAL';
    }
  }
}
if((await readPackage(path)).digest!==digest)throw Error('KNOWLEDGE_MANIFEST_CHANGED_DURING_READ');
console.log(JSON.stringify({...report,status},null,2));
if(status!=='PASS')process.exitCode=2;
