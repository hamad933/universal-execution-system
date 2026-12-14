import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {VisualizeDomainAdapter} from '../dist/adapters/visualize/domain.js';
import {createEnterpriseAdapter} from '../dist/adapters/w03-enterprise.js';
import {W03EnterpriseDomain} from '../dist/adapters/enterprise/domain.js';
import {W03LabDomain} from '../dist/adapters/labs/domain.js';
import {W03ScenarioDomain} from '../dist/adapters/scenarios/domain.js';
import {compileAuthoredRunInput} from '../dist/adapters/runs/authored-input.js';
import {canonicalJson} from '../stack/local-runtime/persistence/structured-write-provider-preparation.mjs';
import {nativeKnowledgeContentDigest,nativeKnowledgeDocumentReferences} from '../stack/local-runtime/persistence/native-knowledge-admission.mjs';
import {knowledgeDomainSchema,validateKnowledgeArtifacts} from '../stack/local-runtime/persistence/native-knowledge-domain-admission.mjs';
import {loadNativeCollection,publishPackage,sha256,validatePackage,withPackageUpdate} from './native-knowledge-package.mjs';

const file='domains.json';
const schema=knowledgeDomainSchema;
const mapViews=['TREE','PATH','GRAPH','CANVAS'];
// Each edge is a teaching association chosen for its named mechanism. A
// separate accepted-source reference identifies each concept's full context.
const mapSpecs=[
  ['network','Networks, services and trust boundaries','الشبكات والخدمات وحدود الثقة',[
    'C11-U03','C11-U04','C11-U05','C11-U08','C11-U09','C11-U10','C12-U01','C12-U02','C12-U15','C26-U05'
  ],[[1,0,'VLAN segmentation uses switching'],[2,0,'IP forwarding uses link-layer delivery'],[3,2,'Address leases configure IP'],[4,2,'Names resolve to network destinations'],
    [5,2,'Routing supplies forwarding choices'],[6,1,'Network segments help express zones'],[7,6,'Policy governs zone crossings'],[8,5,'Management observes and configures routing'],[9,6,'Architecture makes trust boundaries explicit']]],
  ['systems','Runtime contracts and platform isolation','عقود التشغيل وعزل المنصات',[
    'C05-U01','C05-U05','C05-U12','C05-U15','C06-U04','C09-U01','C10-U01','C13-U06','C13-U07','C13-U08','C13-U09','C14-U01','C24-U01'
  ],[[1,0,'Traversal maintains invariants'],[2,5,'Runtime behavior uses platform resources'],[3,4,'Synchronization constrains state transitions'],
    [6,5,'Boot establishes the kernel environment'],[7,5,'Namespaces and cgroups rely on the kernel'],[8,7,'The runtime applies isolation mechanisms'],
    [9,8,'A controller reconciles workloads through runtimes'],[10,9,'Policy constrains orchestrated workloads'],[11,6,'Embedded startup establishes execution context'],
    [12,2,'Machine representation informs lifetime reasoning']]],
  ['data-evidence','Data models, measurements and evidence','نماذج البيانات والقياس والأدلة',[
    'C01-U01','C02-U01','C03-U01','C04-U01','C07-U01','C07-U04','C07-U07','C08-U01','C08-U08','C21-U01','C25-U01'
  ],[[1,3,'Mathematical quantities support measurement models'],[2,3,'Statistical reasoning qualifies observations'],[5,4,'Relational semantics implement logical models'],
    [6,5,'Derived relations use query semantics'],[7,4,'Representation is distinct from logical meaning'],[8,4,'Physical storage realizes a data model'],
    [9,8,'Distributed ledgers use storage with explicit trust assumptions'],[10,0,'Model outputs require evidence and bounded claims']]],
  ['identity','Identity, credential trust and key lifecycle','الهوية والثقة وإدارة المفاتيح',[
    'C15-U01','C15-U04','C16-U01','C16-U04','C17-U01','C17-U04','C18-U01','C18-U04'
  ],[[1,0,'Authenticated encryption has explicit guarantees and assumptions'],[3,2,'Key custody supports protection decisions'],[3,1,'Encryption depends on key custody'],
    [5,4,'Verification supports the identity lifecycle'],[6,4,'Directory objects organize identities'],[7,6,'Domain authentication uses directory identity']]],
  ['assurance','Engineering assurance and response decisions','ضمان الهندسة وقرارات الاستجابة',[
    'C19-U01','C20-U01','C22-U01','C22-U05','C23-U01','C23-U05','C26-U01','C27-U01','C27-U04','C28-U01','C28-U09'
  ],[[1,0,'Design review examines threat models'],[2,3,'Observation quality depends on telemetry coverage'],[4,2,'Escalation moves from observation to response authority'],
    [5,4,'Response preserves evidence and custody'],[6,0,'Architecture defines trust boundaries'],[7,4,'Governance defines accountable authority'],
    [8,7,'Risk treatment needs accountable acceptance'],[9,7,'Strategy aligns projects and operations'],[10,9,'Operational processes deliver recurring work']]],
  ['english-grammar','English structure, reference and verb systems','بنية الإنجليزية والإحالة ونظام الأفعال',[
    'koc-m01-unit-i01','koc-m02-unit-i03','koc-m03-unit-i06','koc-m04-unit-i09','koc-m05-unit-i11','koc-m06-unit-i14'
  ],[[1,0,'Noun phrases have structural roles'],[2,0,'Predicates select complements'],[3,2,'Particle constructions affect verb patterns'],
    [4,2,'Auxiliaries contribute tense and aspect'],[5,4,'Modality interacts with the auxiliary system']]],
  ['english-lexis','English word formation, action and discourse','تكوين الكلمات والأفعال والخطاب في الإنجليزية',[
    'koc-m07-unit-l17','koc-m08-unit-i02','koc-m09-unit-l27','koc-m10-unit-l32'
  ],[[2,1,'Lexical formation and multiword choices explain action vocabulary'],[3,0,'Mental-state expression supports reporting perspectives']]],
  ['english-context','English vocabulary across practical domains','مفردات الإنجليزية في المجالات العملية',[
    'koc-m11-unit-l40','koc-m12-unit-l45','koc-m13-unit-l48','koc-m14-unit-l52','koc-m15-unit-l56','koc-m16-unit-l58'
  ],[[1,0,'Environmental description provides travel and movement context'],[2,5,'Clinical claims use research vocabulary'],
    [3,4,'Organizations and markets appear in media reporting'],[4,5,'Technical reporting distinguishes claims from evidence']]]
];

export async function buildNativeKnowledgeDomains(root,current,manifest=current.manifest,overlay){
  const graph=await validatePackage(root,{...manifest,domainArtifacts:undefined},overlay);
  if(graph.missing.length||graph.linkStats.pending||current.manifest.preparationStatus!=='PREPARED')throw Error('KNOWLEDGE_SOURCE_PACKAGE_NOT_PREPARED');
  const docs=new Map();
  const sectionAnchors=new Map();
  const expectedIds=new Set(mapSpecs.flatMap(([, , ,keys])=>keys));
  expectedIds.add('C24-U09');
  expectedIds.add('C23-U02');
  for(const row of manifest.collections){
    const {payload}=await loadNativeCollection(root,row,overlay);
    if(row.collectionId==='C23')for(const anchor of row.identityAnchors)sectionAnchors.set(anchor.alias,anchor);
    for(const {surface,document} of payload.units){
      if(!expectedIds.has(document.id)&&!expectedIds.has(document.knowledge.unit))continue;
      const ref={id:document.id,documentId:document.id,surface,blockId:document.blocks[0].id,title:document.title,
        collectionId:row.collectionId,sourceIdentity:payload.source.logicalId,preparedRevision:document.revision,
        sourceContentDigest:nativeKnowledgeContentDigest(document)};
      const saved={ref,document};
      docs.set(document.id,saved);docs.set(document.knowledge.unit,saved);
    }
  }
  const reference=key=>{
    const result=docs.get(key)?.ref;if(!result)throw Error('KNOWLEDGE_ARTIFACT_SOURCE_MISSING:'+key);return result;
  };
  const referenceAt=(key,alias,title)=>{
    const ref=reference(key),anchor=sectionAnchors.get(alias);
    if(anchor?.documentId!==ref.documentId)throw Error('KNOWLEDGE_ARTIFACT_SECTION_MISSING:'+alias);
    return {...ref,blockId:anchor.blockId,title};
  };
  const mapRecords=[],visualRefs=[];
  let primary;
  for(const [name,title,arabic,keys,edges] of mapSpecs){
    const prefix='koc-map-'+name,refs=keys.map(reference);visualRefs.push(...refs);
    const representations=refs.map((ref,index)=>({representationId:prefix+'-'+index,label:ref.title,
      x:52+(index%3)*270,y:54+Math.floor(index/3)*132,views:mapViews,
      presentationState:{scope:'USER_OWNED_LOCAL_WORKING',canvasLocal:false,knowledgeRef:ref,localTreeParentId:''}}));
    const adapter=new VisualizeDomainAdapter({representations,workingStateId:'koc-knowledge-atlas'});
    adapter.model.relations(edges.map(([from,to,label],index)=>({
      id:prefix+'-relationship-'+index,source:representations[from].representationId,target:representations[to].representationId,
      type:'relates',direction:'directed',label
    })),adapter.historyScope()).forEach((edge,index)=>Object.assign(edge,{
      kind:'user-working-relation',label:edges[index][2],views:['PATH','GRAPH','CANVAS'],
      provenance:'TEACHING_ASSOCIATION',canonical:false
    }));
    const snapshot=adapter.mapSnapshot();
    snapshot.historyFrames=[];snapshot.futureFrames=[];
    for(const [viewIndex,view] of mapViews.entries()){
      snapshot.viewStates[view].positions=Object.fromEntries(representations.map((node,index)=>[node.representationId,
        view==='PATH'?{x:36+index*235,y:80}:{x:node.x+viewIndex*12,y:node.y+(index%2)*viewIndex*8}]));
      snapshot.viewStates[view].camera={x:24+viewIndex*8,y:36,zoom:view==='GRAPH'?.92:1};
      snapshot.viewStates[view].historyFrames=[];snapshot.viewStates[view].futureFrames=[];
    }
    mapRecords.push({mapId:prefix,title:arabic+' / '+title,mirrorOf:null,manualComposition:true,snapshot});
    primary??=adapter.workingState();
  }
  primary={...primary,savedMaps:mapRecords};
  const visual=new VisualizeDomainAdapter();
  const visualPayload=visual.mapStateFor(primary,mapRecords[0].mapId);
  visual.verifyMapState(visualPayload);

  const netRefs=['C11-U03','C11-U05','C11-U09','C11-U10','C12-U01'].map(reference);
  const address=['192.0.2.10/24','192.0.2.20/24','192.0.2.53/24'];
  const nodes=[['koc-lan-client','Client','Workstation','workstation'],['koc-lan-gateway','Router','Router','router'],['koc-lan-dns','DNS service','Service','server']]
    .map(([id,label,type,deviceType],index)=>({id,label,type,x:80+index*231,y:110,source:'Local authored example',runtimeRole:'device',deviceType,
      interfaces:[{id:'eth0',name:'eth0',type:'ethernet',ip:address[index]}],
      runtimeConfiguration:{interfaces:[{id:'eth0',address:address[index],up:true}],names:index===0?{'dns.training':'koc-lan-dns'}:{},
        routes:[{destination:'192.0.2.0/24',interfaceId:'eth0'}],services:index===2?[{id:'dns',running:true}]:[]},
      knowledgeRef:netRefs[index===2?2:1]}));
  const enterpriseId='koc-network-resolution',revisionId='knowledge-authoring-r1';
  const relationState={nodes,records:[],version:1,sourceClassification:'LOCAL_WORKING_DRAFT',canonicalProductTruth:false};
  const enterpriseRelations=createEnterpriseAdapter({fixture:false,workingState:{enterpriseId,revisionId,twinId:null,relationState}});
  for(const [from,to] of [[0,1],[0,2]]){
    enterpriseRelations.commit({expectedVersion:enterpriseRelations.version,source:nodes[from].id,target:nodes[to].id,type:'CONNECTS_TO',
      direction:'bidirectional',sourcePin:'eth0',targetPin:'eth0'});
  }
  const enterprise=new W03EnterpriseDomain({relationAdapter:enterpriseRelations,revisionId});
  // The baseline is the prepared local teaching topology itself, with a
  // computed identity over its actual configuration and relationships.
  const baselineShape={nodes,relations:enterpriseRelations.records};
  const baseline={status:'AVAILABLE',id:enterpriseId+'-baseline',revision:revisionId,digest:'sha256:'+sha256(canonicalJson(baselineShape))};
  enterprise.pinBaseline({baseline});
  if(!enterprise.validate().ok||enterpriseRelations.records.length!==2)throw Error('KNOWLEDGE_ENTERPRISE_MODEL_INVALID');
  const enterprisePayload=enterprise.workingState();

  const task=(id,title,validation,expectedSignal)=>({id,title,validation,expectedSignal,completion:'REQUIRED'});
  const labs=[
    {id:'koc-lab-resolution',revision:revisionId,title:'Name, interface and route observation',purpose:'Distinguish local addressing, routing and resolution with an internal model.',
      knowledgeLinks:netRefs,tasks:[
        {...task('dns-lab-client','Inspect the simulated client','Inspect the active interface before comparing destinations.','eth0 and the assigned documentation prefix.'),
          runtimeRole:'device',nodeType:'device',deviceType:'workstation',runtimeConfiguration:{interfaces:[{id:'eth0',address:address[0]}],
            routes:[{destination:'192.0.2.0/24',interfaceId:'eth0'}],names:{'dns.training':'192.0.2.53'}}},
        task('dns-lab-observe','Distinguish route and name findings','Record the provider classification and one positive and one negative observation.','An unknown name does not establish that an interface is down.')
      ],dependencies:[{id:'dns-lab-order',from:'dns-lab-client',to:'dns-lab-observe',type:'depends'}],environment:{capabilities:[]},expectedSignals:['Internal simulation observations, with no external targets.']},
    {id:'koc-lab-invariant',revision:revisionId,title:'Trace and falsify a traversal invariant',purpose:'Check state transitions and termination with a small authored graph.',
      knowledgeLinks:['C05-U01','C05-U05','C06-U04'].map(reference),tasks:[
        task('invariant-trace','Trace the visited set','Use the teaching graph A → B, A → C, B → D and record the first discovery of each vertex.','Each reachable vertex enters the visited set once.'),
        task('invariant-falsifier','Check an unreachable vertex','Add isolated E and test whether the trace claims that it is reachable.','E remains undiscovered from A.')
      ],dependencies:[{id:'invariant-order',from:'invariant-trace',to:'invariant-falsifier',type:'depends'}],environment:{capabilities:[]},
      expectedSignals:['Written trace plus an unreachable-vertex counterexample.']}
  ];
  const labStates=labs.map(definition=>{
    const domain=new W03LabDomain({definition});
    const validation=domain.validate();
    if(!validation.ok)throw Error('KNOWLEDGE_LAB_INVALID:'+JSON.stringify(validation.errors));
    return domain.workingState();
  });
  const responseRefs=['C22-U01','C22-U05','C23-U01','C23-U05','C27-U01'].map(reference);
  const scenarioDefinition={id:'koc-defensive-triage',revision:revisionId,title:'Tabletop · triage and evidence custody',
    roles:[{id:'triage-reviewer',name:'Triage reviewer',duty:'Record observation, uncertainty and decision authority.'}],
    references:responseRefs,environment:{capabilities:[]},
    phases:[
      {id:'triage-observe',name:'Assess evidence',elements:[
        {id:'triage-inject',kind:'inject',title:'A local observation needs review',detail:'An authored tabletop prompt. Compare the recorded observation and stated coverage.',next:'triage-branch'},
        {id:'triage-branch',kind:'decision',title:'Is the evidence sufficient for escalation?',condition:'Evidence provenance, coverage and decision authority are documented.',
          decision:{branches:[{target:'triage-preserve',priority:1,outcome:'passed'},{target:'triage-gaps',priority:2}]}},
      ]},
      {id:'triage-disposition',name:'Record the disposition',elements:[
        {id:'triage-preserve',kind:'task',title:'Preserve the evidence and escalate to the accountable reviewer'},
        {id:'triage-gaps',kind:'task',title:'Record the gap and request a bounded follow-up observation'}
      ]}
    ],completion:[{id:'triage-exit',name:'Disposition, rationale and decision authority are recorded.'}]
  };
  const scenario=new W03ScenarioDomain({definition:scenarioDefinition});
  if(!scenario.validate().ok)throw Error('KNOWLEDGE_SCENARIO_INVALID');
  const scenarioPayload=scenario.workingState();
  const [netPlan,labPlan,scenarioPlan]=await Promise.all([
    compileAuthoredRunInput('enterprise',enterprisePayload),compileAuthoredRunInput('labs',labStates[0]),
    compileAuthoredRunInput('scenarios',scenarioPayload)
  ]);
  if(netPlan.devices.length!==3||!netPlan.devices.some(device=>device.links.length===2)||labPlan.devices.length!==1||!scenarioPlan.source.conditionalPlan)throw Error('KNOWLEDGE_RUNTIME_INPUT_INVALID');
  const domain=(name,owner,stateId,references,payload)=>({kind:'domain-working',domain:name,owner,stateId,references,payload});
  const referenceSource=docs.get('C24-U09'),cross=reference('C05-U12');
  const explicit=nativeKnowledgeDocumentReferences(referenceSource.document).links.find(link=>link.documentId===cross.documentId&&link.blockId===cross.blockId);
  if(!explicit)throw Error('KNOWLEDGE_EXPLICIT_RELATED_LEARNING_SOURCE_REQUIRED');
  const art=[
    domain('visualize','VisualizeDomainAdapter','koc-knowledge-atlas',visualRefs,visualPayload),
    domain('enterprise','W03EnterpriseDomain',enterpriseId,netRefs,enterprisePayload),
    ...labStates.map(payload=>domain('labs','W03LabDomain',payload.definition.id,payload.definition.knowledgeLinks,payload)),
    domain('scenarios','W03ScenarioDomain',scenarioDefinition.id,responseRefs,scenarioPayload),
    {kind:'canonical-relation',owner:'RelationInteractionOwner',id:'koc-related-c24u09-c05u12',type:'RELATES_TO',
      references:[{...referenceSource.ref,blockId:explicit.sourceBlockId},cross],
      justification:'The passage in “'+referenceSource.ref.title+'” explicitly identifies “'+cross.title+'” as the general language-semantics explanation of its subject.'}
  ];
  const practice=(id,title,references,prompt,check)=>{
    const revision='knowledge-practice-'+sha256(canonicalJson([prompt,check,references])).slice(0,20);
    const links=references.map(ref=>'<a href="/?surface='+ref.surface+'&amp;sourceDocumentId='+encodeURIComponent(ref.documentId)+
      '#block-'+encodeURIComponent(ref.blockId)+'">'+ref.title.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</a>').join(' · ');
    const document={id,title,revision,titleDirection:'auto',tags:['LOCAL_PRACTICE'],blocks:[
      {id:id+'-question',type:'paragraph',html:prompt,dir:'auto'},
      {id:id+'-selfcheck',type:'toggle',title:'Self-check / تحقق ذاتي',open:false,children:[{id:id+'-answer',type:'paragraph',html:check,dir:'auto'}]},
      {id:id+'-references',type:'paragraph',html:links,dir:'auto'}
    ],learningActivity:{id,title,revision,kind:'LOCAL_PRACTICE',editable:true,prerequisiteState:'NOT_APPLICABLE'},
      provenance:{classification:'LOCAL_WORKING_LEARNING_SOURCE',truth:'LOCAL_AUTHORING_ONLY',preparedArtifactId:id,canonicalSourceAdmitted:false,externalAssessment:false}};
    return {kind:'learn-practice',id,domain:'learn',owner:'LearnAdapter',references,document};
  };
  art.push(
    practice('koc-practice-traversal-invariant','Traversal invariant / ثابت الاجتياز',['C05-U01','C05-U05'].map(reference),
      'Trace breadth-first discovery from A with directed edges A → B, A → C and B → D. E is isolated. Record the first-discovery order if B is queued before C, and state an invariant that excludes duplicate visits.',
      'A, B, C, D. E is never enqueued. Mark a vertex when it is enqueued so that it is discovered at most once.'),
    practice('koc-practice-verb-complements','Verb complements / متممات الفعل',['koc-m03-unit-i06','koc-m04-unit-i09'].map(reference),
      'Compare “She relied on the notes” and “She put the notes on the desk.” Identify the role of each prepositional phrase and explain which verb selects a location complement.',
      '“Relied on the notes” selects the preposition on for the entity relied on. “Put” selects a location complement, supplied by on the desk, after its direct object the notes.')
  );
  art.push(practice('koc-practice-incident-evidence','Incident decisions and evidence / قرارات الحوادث والأدلة',[
    referenceAt('C23-U01','incident-command-decision-rights-evidence-and-activation','Incident command: decision rights, evidence and activation'),
    referenceAt('C23-U02','causal-evidence-graphs-competing-explanations-and-temporal-constraints','Causal evidence graphs, competing explanations and temporal constraints')],
    'A synthetic service alert appears at 10:20 and a maintenance note describes a change at 10:18. Name two plausible explanations, one observation that could distinguish them, and who should decide whether to escalate.',
    'Treat the maintenance note and the alert as separate observations. Check their clock and provenance, consider a maintenance effect and an independent incident, and record the authorized decision maker and evidence threshold for escalation.'));
  const prior=current.manifest.domainArtifacts?.find(row=>row.file===file);
  if(prior){
    const previousBytes=await readFile(resolve(root,file));
    if(sha256(previousBytes)!==prior.sha256)throw Error('KNOWLEDGE_DOMAIN_BASIS_DIGEST_MISMATCH');
    const previous=JSON.parse(previousBytes).artifacts;
    art.push(...previous.filter(record=>String(record.id??record.stateId).startsWith('kb-')));
    for(const record of art.filter(row=>row.kind!=='canonical-relation')){
      const previousRecord=previous.find(row=>row.kind===record.kind&&row.domain===record.domain&&(row.stateId??row.id)===(record.stateId??record.id));
      const digestOf=entry=>entry.kind==='learn-practice'?nativeKnowledgeContentDigest(entry.document):sha256(canonicalJson(entry.payload));
      const old=previousRecord&&digestOf(previousRecord);
      if(old&&old!==digestOf(record))record.previousDigests=[...new Set([old,...(previousRecord.previousDigests??[])])];
      else if(previousRecord?.previousDigests)record.previousDigests=previousRecord.previousDigests;
    }
  }
  const bytes=Buffer.from(JSON.stringify({schema,status:'PREPARED',artifacts:art},null,2)+'\n'),digest=sha256(bytes);
  for(const artifact of art)for(const ref of artifact.references){
    const target=graph.known.get(ref.documentId);
    if(!target||target.surface!==ref.surface||!target.blocks.has(ref.blockId))throw Error('KNOWLEDGE_DOMAIN_REFERENCE_UNRESOLVED:'+ref.documentId+':'+ref.blockId);
  }
  const entry={schema,file,sha256:digest,records:art.length};
  validateKnowledgeArtifacts(JSON.parse(bytes));
  const report={status:digest===prior?.sha256?'UNCHANGED':'PREPARED',...entry,maps:mapRecords.length,
    coveredCollections:new Set(art.flatMap(row=>row.references.map(ref=>ref.collectionId))).size,
    compiled:{enterpriseDevices:netPlan.devices.length,labDevices:labPlan.devices.length,scenarioSteps:scenarioPlan.source.conditionalPlan.steps.length}};
  return {entry,bytes,report};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [folder,...extra]=process.argv.slice(2);
  if(!folder||extra.length)throw Error('USAGE: node tools/prepare-native-knowledge-domains.mjs IMPORT_DIRECTORY');
  const root=resolve(folder);
  await withPackageUpdate(root,async current=>{
    const {entry,bytes,report}=await buildNativeKnowledgeDomains(root,current);
    if(report.status!=='UNCHANGED'){
      const overlay=new Map([[file,bytes]]),manifest={...current.manifest,domainArtifacts:[entry]};
      await validatePackage(root,manifest,overlay);
      await publishPackage(root,current,manifest,overlay);
    }
    console.log(JSON.stringify(report,null,2));
  });
}
