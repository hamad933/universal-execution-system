import {ReviewAuthorityRegistry} from '../reviews/domain.js';
import {SemanticCommandBus} from '../../foundation/global/commands.js';

export const MANUAL_AI_DOMAIN_OWNER='ManualAiDomainAdapter';
export const MANUAL_AI_COMMAND_LABELS=Object.freeze({'manual_ai.draft':'Prepare manual packet','manual_ai.export':'Export packet for external AI','manual_ai.import':'Import external result','manual_ai.review':'Record human disposition'});
export const MANUAL_AI_COMMANDS=Object.freeze(['manual_ai.draft','manual_ai.export','manual_ai.import','manual_ai.review']);
export type ManualProposalState='PREPARED'|'EXPORTED'|'IMPORTED'|'PROVENANCE_INVALID'|'DEFERRED'|'REJECTED'|'ACCEPTED_AS_DRAFT';
export type DraftState='ABSENT'|'CREATED'|'CONFLICT';
export type ManualProposal={
  proposalId:string;
  revision:string;
  sourceDigest:string;
  provenance:{
    sourceId:string;
    sourceRevisionId:string;
    sourceDigest:string;
    obtainedBy:'USER_MEDIATED_EXTERNAL_AI'|'MANUAL_IMPORT';
    obtainedAt:string;
    exportedArtifactId?:string|null;
    exportedPackageDigest?:string|null;
  };
  content:string;
  state:ManualProposalState;
  draftState:DraftState;
  draftId?:string|null;
};
export type HumanDisposition='ACCEPT'|'EDIT'|'REJECT'|'DEFER'|'REQUEST_EVIDENCE';
export type ManualIoBridge={exportPackage?:(packet:any)=>{artifactId:string;digest:string}|Promise<{artifactId:string;digest:string}>;importResult?:(input:any)=>any};
export type ManualWorkingDraft={
  draftId:string;
  sourceProposalId:string;
  proposalRevision:string;
  provenance:{sourceId:string;sourceRevisionId:string;sourceDigest:string;exportedPackageDigest:string|null};
  content:string;
  disposition:'ACCEPT'|'EDIT';
  priorDraftId:string|null;
  createdAt:string;
  canonicalPublication:false;
};
export type DraftSinkContext={disposition:'ACCEPT'|'EDIT';priorDraftId?:string|null};
export type ManualSourceSnapshot={sourceId:string;sourceRevisionId:string;sourceDigest:string};
export type ManualIdentityPin={expectedProposalId?:string;expectedSourceId?:string;expectedSourceRevisionId?:string;expectedSourceDigest?:string;expectedPackageDigest?:string};
export type DraftSink={createWorkingDraft:(proposal:ManualProposal,context?:DraftSinkContext)=>{draftId:string;status:'CREATED'|'CONFLICT'}};
const clone=<T>(value:T):T=>structuredClone(value);
const digestValid=(value:string)=>/^[a-f0-9]{32,128}$/i.test(value||'');
const text=(value:any)=>String(value??'').trim();
const same=(left:any,right:any)=>text(left)===text(right);
const canonicalProposalId=(value:any)=>typeof value==='string'&&value.length>0&&value===value.trim();
const terminal=(state:ManualProposalState)=>state==='REJECTED'||state==='ACCEPTED_AS_DRAFT';
const emptyDeclaration=()=>({proposalId:'',revision:'',sourceId:'',sourceDigest:'',content:''});
const validateDeclaration=(value:any)=>{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!Object.hasOwn(emptyDeclaration(),k)))throw Error('MANUAL_DECLARATION_FIELD_UNKNOWN');
  if(Object.values(value).some(v=>typeof v!=='string'))throw Error('MANUAL_DECLARATION_VALUE_INVALID');
  return clone(value);
};

export class ManualAiDomainAdapter{
  readonly owner=MANUAL_AI_DOMAIN_OWNER;
  readonly providerMode='MANUAL_ONLY_PROVIDER_NEUTRAL';
  private proposals=new Map<string,ManualProposal>();
  requestDeclaration:any=emptyDeclaration();intakes=new Map<string,string>();intakePins=new Map<string,any>();persistence:any=null;
  private selectedId:string|null=null;
  private reviewForms=new Map<string,{actor:string;reason:string;editedContent:string}>();
  private io:ManualIoBridge;
  private draftSink:DraftSink|null;
  private workingDrafts=new Map<string,ManualWorkingDraft>();
  private reviewAuthorityRegistry:ReviewAuthorityRegistry|null;
  private history:any[]=[]; lastAction:any=null;
  private pendingExports=new Map<string,symbol>();
  private restoreEpoch=0;
  restorationEpoch(){return this.restoreEpoch;}
  private sourceSnapshot:((sourceId:string)=>ManualSourceSnapshot|null)|null;
  bindSourceSnapshotOwner(read:(sourceId:string)=>ManualSourceSnapshot|null){if(typeof read!=='function')throw Error('MANUAL_SOURCE_OWNER_REQUIRED');this.sourceSnapshot=read;}

  constructor({proposals=[],io={},draftSink=undefined,reviewAuthorityRegistry=null,sourceSnapshot=null}:{proposals?:ManualProposal[];io?:ManualIoBridge;draftSink?:DraftSink|null;reviewAuthorityRegistry?:ReviewAuthorityRegistry|null;sourceSnapshot?:((sourceId:string)=>ManualSourceSnapshot|null)|null}={}){
    this.io=io;this.sourceSnapshot=sourceSnapshot;
    this.draftSink=draftSink===undefined?{createWorkingDraft:(proposal,context)=>this.createInternalWorkingDraft(proposal,context)}:draftSink;
    this.reviewAuthorityRegistry=reviewAuthorityRegistry instanceof ReviewAuthorityRegistry?reviewAuthorityRegistry:null;
    for(const row of proposals)this.put(row);
  }
  workingState(){return {schema:'cep.manual_ai.working.v1',domain:'manual_ai',externalAuthority:false,proposals:this.rows(),workingDrafts:this.workingDraftRows(),selectedId:this.selectedId,requestDeclaration:clone(this.requestDeclaration),intakes:[...this.intakes],intakePins:[...this.intakePins],reviewForms:[...this.reviewForms],history:clone(this.history)};}
  restoreWorkingState(payload:any){
    if(payload?.schema!=='cep.manual_ai.working.v1'||payload.domain!=='manual_ai'||payload.externalAuthority!==false||!Array.isArray(payload.proposals)||!Array.isArray(payload.intakes))throw Error('MANUAL_WORKING_STATE_INVALID');
    const next=new Map<string,ManualProposal>();
    for(const row of payload.proposals){if(!canonicalProposalId(row?.proposalId)||!row.provenance?.sourceId||!row.revision||row.provenance.sourceRevisionId!==row.revision||row.provenance.sourceDigest!==row.sourceDigest||next.has(row.proposalId))throw Error('MANUAL_WORKING_PROVENANCE_IDENTITY_INVALID');const normalized=this.normalize(row);if(!this.proposalProvenanceIntact(normalized)&&normalized.state!=='PREPARED'&&normalized.state!=='PROVENANCE_INVALID'&&normalized.state!=='EXPORTED')throw Error('MANUAL_WORKING_PROVENANCE_IDENTITY_INVALID');next.set(row.proposalId,normalized);}
    for(const [id,value] of payload.intakes)if(!next.has(id)||typeof value!=='string')throw Error('MANUAL_INTAKE_REQUEST_BINDING_INVALID');
    for(const [id,pins] of (payload.intakePins||[]))if(!next.has(id)||!pins||typeof pins!=='object'||Object.entries(pins).some(([key,value])=>!['sourceId','sourceRevisionId','sourceDigest','packageDigest'].includes(key)||typeof value!=='string'))throw Error('MANUAL_INTAKE_PROVENANCE_BINDING_INVALID');
    const restoredHistory=clone(payload.history||[]),draftRows=Array.isArray(payload.workingDrafts)?payload.workingDrafts:this.legacyDraftRows(next,restoredHistory),nextDrafts=new Map<string,ManualWorkingDraft>();
    for(const draft of draftRows){const normalized=this.normalizeWorkingDraft(draft);const proposal=next.get(normalized.sourceProposalId);if(!proposal||!this.workingDraftMatchesProposal(normalized,proposal)||nextDrafts.has(normalized.draftId))throw Error('MANUAL_WORKING_DRAFT_IDENTITY_INVALID');nextDrafts.set(normalized.draftId,normalized);}
    for(const draft of nextDrafts.values())if(draft.priorDraftId){const prior=nextDrafts.get(draft.priorDraftId);if(!prior||prior.sourceProposalId!==draft.sourceProposalId||!this.sameWorkingDraftProvenance(prior,draft))throw Error('MANUAL_WORKING_DRAFT_LINEAGE_INVALID');}
    for(const proposal of next.values())if(proposal.draftId&&proposal.draftState==='CREATED'){const draft=nextDrafts.get(proposal.draftId);if(!draft||!this.workingDraftMatchesProposal(draft,proposal))throw Error('MANUAL_WORKING_DRAFT_PROPOSAL_BINDING_INVALID');}
    const declaration={...emptyDeclaration(),...validateDeclaration(payload.requestDeclaration===undefined?{}:payload.requestDeclaration)};
    const validReviewForms=new Map<string,{actor:string;reason:string;editedContent:string}>();
    for(const entry of (payload.reviewForms||[])){
      if(!Array.isArray(entry)||entry.length!==2||!next.has(entry[0])||validReviewForms.has(entry[0])||!entry[1]||typeof entry[1]!=='object'||Object.keys(entry[1]).some(k=>!['actor','reason','editedContent'].includes(k))||['actor','reason','editedContent'].some(k=>typeof entry[1][k]!=='string'))throw Error('MANUAL_REVIEW_FORM_IDENTITY_INVALID');
      validReviewForms.set(entry[0],clone(entry[1]));
    }
    // Adopt only after ALL validation. A refused restore leaves in-flight
    // exports intact; an accepted restore fences receipts from the old rows.
    this.pendingExports.clear();
    this.restoreEpoch++;
    this.proposals=next;this.workingDrafts=nextDrafts;this.reviewForms=validReviewForms;this.selectedId=next.has(payload.selectedId)?payload.selectedId:null;this.intakes=new Map(payload.intakes);this.intakePins=new Map(payload.intakePins||[]);this.requestDeclaration=declaration;this.history=restoredHistory;return this.diagnosticProjection();
  }
  updateRequestDeclaration(patch:any){this.requestDeclaration={...this.requestDeclaration,...validateDeclaration(patch)};return clone(this.requestDeclaration);}
  reviewForm(id:string|null){return id?clone(this.reviewForms.get(id)||{actor:'',reason:'',editedContent:''}):{actor:'',reason:'',editedContent:''};}
  updateReviewForm(id:string,patch:Partial<{actor:string;reason:string;editedContent:string}>){
    if(!this.proposals.has(id))throw Error('MANUAL_REVIEW_FORM_PROPOSAL_UNKNOWN');
    if(Object.keys(patch).some(k=>!['actor','reason','editedContent'].includes(k))||Object.values(patch).some(v=>typeof v!=='string'))throw Error('MANUAL_REVIEW_FORM_INVALID');
    const next={...this.reviewForm(id),...clone(patch)};this.reviewForms.set(id,next);
    return {ok:true,proposalId:id,workingOnly:true,reviewForm:clone(next)};
  }
  updateIntake(id:string,value:string){if(!this.proposals.has(id))throw Error('MANUAL_INTAKE_REQUEST_REQUIRED');this.intakes.set(id,String(value));return {ok:true,proposalId:id,draftOnly:true,formalTransition:false};}
  updateIntakeProvenance(id:string,patch:any){if(!this.proposals.has(id))throw Error('MANUAL_INTAKE_REQUEST_REQUIRED');if(Object.keys(patch).some(k=>!['sourceId','sourceRevisionId','sourceDigest','packageDigest'].includes(k)))throw Error('MANUAL_INTAKE_PROVENANCE_FIELD_UNKNOWN');this.intakePins.set(id,{...(this.intakePins.get(id)||{}),...clone(patch)});return this.intakeProvenance(id);}
  intakeProvenance(id:string|null){return id?clone(this.intakePins.get(id)||{}):{};}
  intake(id:string|null){return id?this.intakes.get(id)||'':'';}
  workingDraftRows(){return [...this.workingDrafts.values()].map(clone);}
  workingDraft(id:string|null){return id?clone(this.workingDrafts.get(id)||null):null;}
  private draftProvenance(row:ManualProposal){return {sourceId:text(row.provenance.sourceId),sourceRevisionId:text(row.provenance.sourceRevisionId),sourceDigest:text(row.provenance.sourceDigest),exportedPackageDigest:text(row.provenance.exportedPackageDigest)||null};}
  private proposalProvenanceIntact(row:ManualProposal){const packageDigest=text(row.provenance.exportedPackageDigest);return !!text(row.provenance.sourceId)&&same(row.revision,row.provenance.sourceRevisionId)&&digestValid(row.provenance.sourceDigest)&&same(row.sourceDigest,row.provenance.sourceDigest)&&(!packageDigest||digestValid(packageDigest))&&(!['IMPORTED','DEFERRED','REJECTED','ACCEPTED_AS_DRAFT'].includes(row.state)||digestValid(packageDigest));}
  private sameWorkingDraftProvenance(left:ManualWorkingDraft,right:ManualWorkingDraft){return same(left.provenance.sourceId,right.provenance.sourceId)&&same(left.provenance.sourceRevisionId,right.provenance.sourceRevisionId)&&same(left.provenance.sourceDigest,right.provenance.sourceDigest)&&same(left.provenance.exportedPackageDigest,right.provenance.exportedPackageDigest);}
  private workingDraftMatchesProposal(draft:ManualWorkingDraft,row:ManualProposal){const provenance=this.draftProvenance(row);return draft.sourceProposalId===row.proposalId&&draft.proposalRevision===row.revision&&same(draft.provenance.sourceId,provenance.sourceId)&&same(draft.provenance.sourceRevisionId,provenance.sourceRevisionId)&&same(draft.provenance.sourceDigest,provenance.sourceDigest)&&same(draft.provenance.exportedPackageDigest,provenance.exportedPackageDigest)&&draft.canonicalPublication===false;}
  private normalizeWorkingDraft(draft:any):ManualWorkingDraft{
    if(!draft||!text(draft.draftId)||!text(draft.sourceProposalId)||!text(draft.proposalRevision)||!draft.provenance||typeof draft.content!=='string'||!['ACCEPT','EDIT'].includes(draft.disposition)||draft.canonicalPublication!==false)throw Error('MANUAL_WORKING_DRAFT_INVALID');
    const provenance={sourceId:text(draft.provenance.sourceId),sourceRevisionId:text(draft.provenance.sourceRevisionId),sourceDigest:text(draft.provenance.sourceDigest),exportedPackageDigest:text(draft.provenance.exportedPackageDigest)||null};
    if(!provenance.sourceId||!provenance.sourceRevisionId||!digestValid(provenance.sourceDigest)||typeof draft.priorDraftId!=='string'&&draft.priorDraftId!==null&&draft.priorDraftId!==undefined)throw Error('MANUAL_WORKING_DRAFT_PROVENANCE_INVALID');
    return {draftId:text(draft.draftId),sourceProposalId:text(draft.sourceProposalId),proposalRevision:text(draft.proposalRevision),provenance,content:String(draft.content),disposition:draft.disposition,priorDraftId:text(draft.priorDraftId)||null,createdAt:text(draft.createdAt)||new Date().toISOString(),canonicalPublication:false};
  }
  private legacyDraftRows(proposals:Map<string,ManualProposal>,history:any[]){const drafts:ManualWorkingDraft[]=[];for(const event of history){if(event?.type!=='REVIEW'||!event?.draftId||!['ACCEPT','EDIT'].includes(event?.disposition))continue;const proposal=proposals.get(text(event.proposalId));if(!proposal)continue;drafts.push({draftId:text(event.draftId),sourceProposalId:proposal.proposalId,proposalRevision:proposal.revision,provenance:this.draftProvenance(proposal),content:event.disposition==='EDIT'?String(event.editedContent??proposal.content):proposal.content,disposition:event.disposition,priorDraftId:text(event.parentDraftId)||null,createdAt:text(event.at)||proposal.provenance.obtainedAt,canonicalPublication:false});}return drafts;}
  private buildWorkingDraft(row:ManualProposal,{draftId,disposition,priorDraftId=null,content}:{draftId:string;disposition:'ACCEPT'|'EDIT';priorDraftId?:string|null;content:string}):ManualWorkingDraft{return {draftId,sourceProposalId:row.proposalId,proposalRevision:row.revision,provenance:this.draftProvenance(row),content,disposition,priorDraftId:priorDraftId||null,createdAt:new Date().toISOString(),canonicalPublication:false};}
  private createInternalWorkingDraft(proposal:ManualProposal,context:DraftSinkContext={disposition:'ACCEPT'}){const disposition=context.disposition||'ACCEPT',priorDraftId=text(context.priorDraftId)||null,base=`manual-draft:${encodeURIComponent(proposal.proposalId)}:${encodeURIComponent(proposal.revision)}`;if(disposition==='ACCEPT'){const draftId=`${base}:accept`,existing=this.workingDrafts.get(draftId),candidate=this.buildWorkingDraft(proposal,{draftId,disposition,priorDraftId:null,content:proposal.content});if(existing&&(!this.workingDraftMatchesProposal(existing,proposal)||existing.disposition!=='ACCEPT'||existing.content!==candidate.content||existing.priorDraftId!==null))return {draftId,status:'CONFLICT' as const};return {draftId,status:'CREATED' as const};}const editCount=this.workingDraftRows().filter(d=>d.sourceProposalId===proposal.proposalId&&d.disposition==='EDIT').length,draftId=`${base}:edit:${editCount+1}`;if(this.workingDrafts.has(draftId))return {draftId,status:'CONFLICT' as const};return {draftId,status:'CREATED' as const};}
  private admitWorkingDraft(row:ManualProposal,receipt:{draftId:string;status:'CREATED'|'CONFLICT'},context:{disposition:'ACCEPT'|'EDIT';priorDraftId?:string|null;content:string}){if(!receipt?.draftId||receipt.status!=='CREATED')return {ok:false as const,code:receipt?.status==='CONFLICT'?'WORKING_DRAFT_IDENTITY_CONFLICT':'DRAFT_RECEIPT_INVALID'};const candidate=this.buildWorkingDraft(row,{draftId:text(receipt.draftId),disposition:context.disposition,priorDraftId:context.priorDraftId||null,content:context.content}),existing=this.workingDrafts.get(candidate.draftId);if(existing){const exact=this.workingDraftMatchesProposal(existing,row)&&existing.disposition===candidate.disposition&&existing.content===candidate.content&&existing.priorDraftId===candidate.priorDraftId;if(!exact)return {ok:false as const,code:'WORKING_DRAFT_IDENTITY_CONFLICT'};return {ok:true as const,draft:clone(existing),reused:true};}if(candidate.priorDraftId){const prior=this.workingDrafts.get(candidate.priorDraftId);if(!prior||!this.workingDraftMatchesProposal(prior,row))return {ok:false as const,code:'WORKING_DRAFT_LINEAGE_INVALID'};}this.workingDrafts.set(candidate.draftId,candidate);return {ok:true as const,draft:clone(candidate),reused:false};}
  private normalize(row:ManualProposal):ManualProposal{
    const sourceRevisionId=text(row?.provenance?.sourceRevisionId||row.revision);
    const sourceDigest=text(row?.provenance?.sourceDigest||row.sourceDigest);
    return {...clone(row),revision:text(row.revision),sourceDigest,provenance:{...clone(row.provenance),sourceId:text(row.provenance?.sourceId),sourceRevisionId,sourceDigest,obtainedBy:row.provenance?.obtainedBy||'USER_MEDIATED_EXTERNAL_AI',obtainedAt:row.provenance?.obtainedAt||new Date().toISOString(),exportedArtifactId:row.provenance?.exportedArtifactId??null,exportedPackageDigest:row.provenance?.exportedPackageDigest??null},draftId:row.draftId??null};
  }
  private put(row:ManualProposal){if(!canonicalProposalId(row?.proposalId)||!row.revision)throw Error('MANUAL_PROPOSAL_IDENTITY_REQUIRED');if(this.proposals.has(row.proposalId))throw Error('MANUAL_PROPOSAL_ALREADY_EXISTS');const normalized=this.normalize(row);this.proposals.set(normalized.proposalId,normalized);}
  rows(){return [...this.proposals.values()].map(row=>({...clone(row),id:row.proposalId}));}
  select(id:string|null){if(id!==null&&!this.proposals.has(id))throw Error('MANUAL_PROPOSAL_UNKNOWN');this.selectedId=id;return this.selected();}
  selected(){return this.selectedId?clone(this.proposals.get(this.selectedId)!):null;}
  private provenanceMatches(row:ManualProposal,input:any){
    const sourceId=text(input?.sourceId??input?.provenance?.sourceId);
    const sourceRevisionId=text(input?.sourceRevisionId??input?.revision??input?.provenance?.sourceRevisionId);
    const sourceDigest=text(input?.sourceDigest??input?.provenance?.sourceDigest);
    const packageDigest=text(input?.exportedPackageDigest??input?.packageDigest??input?.requestDigest);
    const expectedPackageDigest=text(row.provenance.exportedPackageDigest);
    return {
      sourceId:!!sourceId&&same(sourceId,row.provenance.sourceId),
      sourceRevisionId:!!sourceRevisionId&&same(sourceRevisionId,row.provenance.sourceRevisionId),
      sourceDigest:digestValid(sourceDigest)&&same(sourceDigest,row.provenance.sourceDigest),
      packageDigest:!expectedPackageDigest||(digestValid(packageDigest)&&same(packageDigest,expectedPackageDigest))
    };
  }
  private provenanceValid(row:ManualProposal,input:any){const match=this.provenanceMatches(row,input);return Object.values(match).every(Boolean);}
  private identityPin(row:ManualProposal,pin:ManualIdentityPin={}){
    return (!pin.expectedProposalId||same(pin.expectedProposalId,row.proposalId))&&
      (!pin.expectedSourceId||same(pin.expectedSourceId,row.provenance.sourceId))&&
      (!pin.expectedSourceRevisionId||same(pin.expectedSourceRevisionId,row.provenance.sourceRevisionId))&&
      (!pin.expectedSourceDigest||same(pin.expectedSourceDigest,row.provenance.sourceDigest))&&
      (!pin.expectedPackageDigest||same(pin.expectedPackageDigest,row.provenance.exportedPackageDigest));
  }
  sourceFreshness(row:ManualProposal){
    if(!this.sourceSnapshot)return {status:'CURRENT_SOURCE_NOT_VERIFIED',current:null};
    let current:ManualSourceSnapshot|null;
    try{current=this.sourceSnapshot(row.provenance.sourceId)}catch{return {status:'SOURCE_RESOLVER_UNAVAILABLE',current:null};}
    if(!current||!current.sourceId||!current.sourceRevisionId||!digestValid(current.sourceDigest))return {status:'CURRENT_SOURCE_NOT_VERIFIED',current:null};
    const exact=same(current.sourceId,row.provenance.sourceId)&&same(current.sourceRevisionId,row.provenance.sourceRevisionId)&&same(current.sourceDigest,row.provenance.sourceDigest);
    return {status:exact?'CURRENT_SOURCE_MATCH':'SOURCE_REVISION_STALE',current:clone(current)};
  }
  private expectedIdentity(row:ManualProposal,pin:ManualIdentityPin={}){
    if(!this.identityPin(row,pin))return {ok:false as const,code:'MANUAL_TARGET_OR_SOURCE_BINDING_MISMATCH'};
    const fresh=this.sourceFreshness(row);
    if(fresh.status==='SOURCE_REVISION_STALE')return {ok:false as const,code:'SOURCE_REVISION_STALE',fresh};
    if(fresh.status==='SOURCE_RESOLVER_UNAVAILABLE')return {ok:false as const,code:'SOURCE_RESOLVER_UNAVAILABLE',fresh};
    return {ok:true as const,fresh};
  }


  prepare({proposalId,revision,sourceDigest,sourceId,content=''}:{proposalId:string;revision:string;sourceDigest:string;sourceId:string;content?:string}){
    if(typeof proposalId!=='string'||!proposalId.trim()||!revision||!sourceId)throw Error('MANUAL_PREPARE_IDENTITY_REQUIRED');
    // Use one identity for declaration, storage, packets and import lookup.
    proposalId=proposalId.trim();
    if(this.proposals.has(proposalId))throw Error('MANUAL_PROPOSAL_ALREADY_EXISTS');
    // A connected source owner is a trust boundary for preparation itself.
    // A source-revision mismatch cannot be recorded as PREPARED, even if the
    // higher-level command currently performs its own optimistic check.
    if(this.sourceSnapshot){
      let current:ManualSourceSnapshot|null;
      try{current=this.sourceSnapshot(sourceId)}catch{throw Error('SOURCE_RESOLVER_UNAVAILABLE');}
      if(!current||!current.sourceId||!current.sourceRevisionId||!digestValid(current.sourceDigest))throw Error('CURRENT_SOURCE_NOT_VERIFIED');
      if(!same(current.sourceId,sourceId)||!same(current.sourceRevisionId,revision)||!same(current.sourceDigest,sourceDigest))throw Error('SOURCE_REVISION_STALE');
    }
    const valid=digestValid(sourceDigest);
    const proposal:ManualProposal=this.normalize({proposalId,revision,sourceDigest,provenance:{sourceId,sourceRevisionId:revision,sourceDigest,obtainedBy:'USER_MEDIATED_EXTERNAL_AI',obtainedAt:new Date().toISOString(),exportedArtifactId:null,exportedPackageDigest:null},content,state:valid?'PREPARED':'PROVENANCE_INVALID',draftState:'ABSENT',draftId:null});
    this.put(proposal);this.selectedId=proposalId;this.history.push({type:'PREPARED',proposalId,state:proposal.state,sourceId,sourceRevisionId:revision,sourceDigest});return clone(proposal);
  }

  export(id=this.selectedId){
    const row=id?this.proposals.get(id):null;if(!row)throw Error('MANUAL_PROPOSAL_REQUIRED');
    if(row.state==='PROVENANCE_INVALID')throw Error('MANUAL_PROVENANCE_INVALID');
    if(terminal(row.state))return {ok:false,code:'FINAL_DECISION_IMMUTABLE',proposal:clone(row)};
    if(row.state!=='PREPARED')return {ok:false,code:'PREPARED_REQUEST_REQUIRED',mutated:false,proposal:clone(row)};
    if(this.pendingExports.has(row.proposalId))return {ok:false,code:'EXPORT_ALREADY_PENDING',mutated:false,proposal:clone(row)};
    const pinned=this.expectedIdentity(row);if(!pinned.ok)return {...pinned,mutated:false,proposal:clone(row)};
    const packet={schemaVersion:2,mode:'MANUAL_ONLY',proposalId:row.proposalId,revision:row.revision,sourceId:row.provenance.sourceId,sourceRevisionId:row.provenance.sourceRevisionId,sourceDigest:row.provenance.sourceDigest,content:row.content,instruction:'Obtain any AI result externally, then import it manually. No provider call is performed by CEP.'};
    if(!this.io.exportPackage)return {ok:false,code:'EXPORT_HELPER_UNAVAILABLE',packet};
    const pendingToken=Symbol(`manual-export:${row.proposalId}`);
    this.pendingExports.set(row.proposalId,pendingToken);
    const release=()=>{if(this.pendingExports.get(row.proposalId)===pendingToken)this.pendingExports.delete(row.proposalId);};
    const admit=(result:any)=>{
      if(this.proposals.get(row.proposalId)!==row||row.state!=='PREPARED'||!this.identityPin(row,{expectedProposalId:packet.proposalId,expectedSourceId:packet.sourceId,expectedSourceRevisionId:packet.sourceRevisionId,expectedSourceDigest:packet.sourceDigest}))return {ok:false,code:'EXPORT_ACK_STALE_SOURCE',mutated:false,packet};
      const current=this.expectedIdentity(row);if(!current.ok)return {...current,mutated:false,packet};
      if(result?.ok===false||!result?.artifactId||!digestValid(result.digest))return {ok:false,code:'EXPORT_PROVENANCE_UNAVAILABLE',mutated:false,packet};
      row.state='EXPORTED';row.provenance.exportedArtifactId=String(result.artifactId);row.provenance.exportedPackageDigest=String(result.digest);
      this.history.push({type:'EXPORTED',proposalId:row.proposalId,artifactId:result.artifactId,packageDigest:result.digest,sourceId:row.provenance.sourceId,sourceRevisionId:row.provenance.sourceRevisionId,sourceDigest:row.provenance.sourceDigest});
      return {ok:true,code:'EXPORTED',packet,artifact:clone(result)};
    };
    try{const result=this.io.exportPackage(clone(packet));
      if((result as any)?.then)return Promise.resolve(result).then(admit).catch(error=>({ok:false,code:'EXPORT_HELPER_FAILED',mutated:false,error:String(error?.message||error),packet})).finally(release);
      const receipt=admit(result);release();return receipt;
    }catch(error){release();return {ok:false,code:'EXPORT_HELPER_FAILED',mutated:false,error:String((error as any)?.message||error),packet};}
  }

  import(input:any,pin:ManualIdentityPin={}){
    if(!this.io.importResult)return {ok:false,code:'IMPORT_HELPER_UNAVAILABLE',mutated:false};
    let imported:any;try{imported=this.io.importResult(input)}catch(error){return {ok:false,code:'IMPORT_HELPER_FAILED',mutated:false,error:String((error as any)?.message||error)}}
    if(imported&&typeof imported.then==='function')return {ok:false,code:'IMPORT_ASYNC_HELPER_UNSUPPORTED',mutated:false};
    const proposalId=text(imported?.proposalId);
    const row=proposalId?this.proposals.get(proposalId):null;
    if(!row){this.history.push({type:'IMPORT_REJECTED',proposalId:proposalId||null,code:'DECLARED_REQUEST_NOT_FOUND'});return {ok:false,code:'DECLARED_REQUEST_NOT_FOUND',proposal:null};}
    // The caller's selected request is a trust boundary, not a suggestion from pasted content.
    if((pin.expectedProposalId&&!same(pin.expectedProposalId,proposalId))||!this.identityPin(row,pin))return {ok:false,code:'MANUAL_TARGET_OR_SOURCE_BINDING_MISMATCH',mutated:false,proposal:clone(row)};
    const current=this.expectedIdentity(row,pin);if(!current.ok)return {...current,mutated:false,proposal:clone(row)};
    if(terminal(row.state)){this.history.push({type:'IMPORT_REJECTED',proposalId:row.proposalId,code:'FINAL_DECISION_IMMUTABLE'});return {ok:false,code:'FINAL_DECISION_IMMUTABLE',proposal:clone(row)};}
    if(row.state!=='EXPORTED'){this.history.push({type:'IMPORT_REJECTED',proposalId:row.proposalId,code:'EXPORTED_REQUEST_REQUIRED'});return {ok:false,code:'EXPORTED_REQUEST_REQUIRED',proposal:clone(row)};}
    const match=this.provenanceMatches(row,imported);
    if(!this.provenanceValid(row,imported)){
      row.state='PROVENANCE_INVALID';
      this.history.push({type:'IMPORT_PROVENANCE_MISMATCH',proposalId:row.proposalId,match,declared:{sourceId:text(imported?.sourceId??imported?.provenance?.sourceId),sourceRevisionId:text(imported?.sourceRevisionId??imported?.revision??imported?.provenance?.sourceRevisionId),sourceDigest:text(imported?.sourceDigest??imported?.provenance?.sourceDigest),packageDigest:text(imported?.exportedPackageDigest??imported?.packageDigest??imported?.requestDigest)}});
      return {ok:false,code:'PROVENANCE_INVALID',match,proposal:clone(row)};
    }
    // Preserve the original provenance-mismatch precedence. A matching envelope alone
    // does not prove that an external result contains an actual response.
    if(typeof imported?.content!=='string'||!imported.content.trim()){
      this.history.push({type:'IMPORT_REJECTED',proposalId:row.proposalId,code:'MANUAL_RESPONSE_CONTENT_REQUIRED'});
      return {ok:false,code:'MANUAL_RESPONSE_CONTENT_REQUIRED',proposal:clone(row)};
    }
    row.content=String(imported?.content??'');row.state='IMPORTED';row.provenance.obtainedBy='MANUAL_IMPORT';row.provenance.obtainedAt=new Date().toISOString();
    this.history.push({type:'IMPORTED',proposalId:row.proposalId,sourceId:row.provenance.sourceId,sourceRevisionId:row.provenance.sourceRevisionId,sourceDigest:row.provenance.sourceDigest,packageDigest:row.provenance.exportedPackageDigest});
    return {ok:true,code:'IMPORTED',provenanceEqual:true,proposal:clone(row)};
  }

  review({id=this.selectedId,disposition,actor='',reason='',editedContent=null,...pin}:{id?:string|null;disposition:HumanDisposition;actor?:string;reason?:string;editedContent?:string|null}&ManualIdentityPin){
    const row=id?this.proposals.get(id):null;if(!row)throw Error('MANUAL_PROPOSAL_REQUIRED');
    if(row.state==='PROVENANCE_INVALID')return {ok:false,code:'PROVENANCE_INVALID',proposal:clone(row)};
    const pinned=this.expectedIdentity(row,pin);if(!pinned.ok)return {...pinned,mutated:false,proposal:clone(row)};
    const authority=this.reviewAuthorityRegistry?.resolveReviewerAuthority(actor);if(!authority?.authorized||('testOnly' in authority && authority.testOnly))return {ok:false,code:'REVIEWER_AUTHORITY_UNAVAILABLE',mutated:false,proposal:clone(row)};
    const reviewContext={actor,permissionProofRef:('permissionProofRef' in authority ? authority.permissionProofRef : null),sourceRevisionId:row.provenance.sourceRevisionId,sourceDigest:row.provenance.sourceDigest,at:new Date().toISOString()};
    if(terminal(row.state)){
      if(disposition==='ACCEPT'&&row.state==='ACCEPTED_AS_DRAFT'&&row.draftState==='CREATED'&&row.draftId){const durable=this.workingDrafts.get(row.draftId);if(!durable||!this.workingDraftMatchesProposal(durable,row)||!['ACCEPT','EDIT'].includes(durable.disposition))return {ok:false,code:'WORKING_DRAFT_IDENTITY_INVALID',mutated:false,proposal:clone(row)};return {ok:true,code:'ACCEPTED_AS_DRAFT',draft:{draftId:row.draftId,status:'CREATED'},workingDraft:clone(durable),proposal:clone(row),canonicalPublication:false,idempotent:true};}
      return {ok:false,code:'FINAL_DECISION_REQUIRES_SUPERSESSION',proposal:clone(row)};
    }
    if(row.state!=='IMPORTED'&&row.state!=='DEFERRED')return {ok:false,code:'IMPORTED_PROPOSAL_REQUIRED',proposal:clone(row)};

    if(!['ACCEPT','EDIT','REJECT','DEFER','REQUEST_EVIDENCE'].includes(disposition))return {ok:false,code:'DISPOSITION_INVALID',mutated:false};
    if(disposition==='REJECT'){row.state='REJECTED';this.history.push({type:'REVIEW',...reviewContext,proposalId:row.proposalId,disposition,actor,reason});return {ok:true,code:'REJECTED',proposal:clone(row)};}
    if(disposition==='DEFER'||disposition==='REQUEST_EVIDENCE'){row.state='DEFERRED';this.history.push({type:'REVIEW',...reviewContext,proposalId:row.proposalId,disposition,actor,reason});return {ok:true,code:'DEFERRED',proposal:clone(row)};}
    if(!this.proposalProvenanceIntact(row))return {ok:false,code:'PROVENANCE_INVALID',mutated:false,proposal:clone(row)};
    if(disposition==='EDIT'){
      const currentDraft=row.draftId?this.workingDrafts.get(row.draftId):null;
      if(currentDraft?.disposition==='EDIT'&&currentDraft.content===editedContent&&this.workingDraftMatchesProposal(currentDraft,row))return {ok:true,code:'HUMAN_EDITED_WORKING_DRAFT',workingDraft:clone(currentDraft),draft:{draftId:currentDraft.draftId,status:'CREATED'},proposal:clone(row),canonicalPublication:false,idempotent:true};
      if(typeof editedContent!=='string'||!editedContent.trim())return {ok:false,code:'EDIT_CONTENT_REQUIRED',mutated:false};
      if(!this.draftSink)return {ok:false,code:'DRAFT_SINK_UNAVAILABLE',mutated:false};
      const parentDraftId=row.draftId,derivative={...clone(row),content:editedContent},draft=this.draftSink.createWorkingDraft(derivative,{disposition:'EDIT',priorDraftId:parentDraftId});
      if(!draft?.draftId||draft.draftId===parentDraftId||draft.status!=='CREATED')return {ok:false,code:draft?.status==='CONFLICT'?'WORKING_DRAFT_IDENTITY_CONFLICT':'EDIT_DRAFT_RECEIPT_INVALID',mutated:false};
      const admitted=this.admitWorkingDraft(row,draft,{disposition:'EDIT',priorDraftId:parentDraftId,content:editedContent});if(!admitted.ok)return {...admitted,mutated:false,proposal:clone(row),canonicalPublication:false};
      row.draftId=draft.draftId;row.draftState='CREATED';
      this.history.push({type:'REVIEW',...reviewContext,proposalId:row.proposalId,disposition,reason,originalContent:row.content,editedContent,parentDraftId,draftId:draft.draftId,canonicalPublication:false});
      return {ok:true,code:'HUMAN_EDITED_WORKING_DRAFT',draft:clone(draft),workingDraft:clone(admitted.draft),proposal:clone(row),originalContentPreserved:true,canonicalPublication:false};
    }
    if(row.draftId&&row.draftState==='CREATED'){
      const edited=this.workingDrafts.get(row.draftId);
      if(edited?.disposition==='EDIT'&&this.workingDraftMatchesProposal(edited,row)){row.state='ACCEPTED_AS_DRAFT';this.history.push({type:'REVIEW',...reviewContext,proposalId:row.proposalId,disposition,actor,reason,draftId:edited.draftId,acceptedEditedDraft:true,canonicalPublication:false});return {ok:true,code:'ACCEPTED_AS_DRAFT',draft:{draftId:edited.draftId,status:'CREATED'},workingDraft:clone(edited),proposal:clone(row),canonicalPublication:false};}
    }
    if(!this.draftSink)return {ok:false,code:'DRAFT_SINK_UNAVAILABLE',proposal:clone(row)};
    const draft=this.draftSink.createWorkingDraft(clone(row),{disposition:'ACCEPT',priorDraftId:null});if(!draft?.draftId||!['CREATED','CONFLICT'].includes(draft.status))return {ok:false,code:'DRAFT_RECEIPT_INVALID',mutated:false,proposal:clone(row)};if(draft.status==='CONFLICT')return {ok:false,code:'WORKING_DRAFT_IDENTITY_CONFLICT',mutated:false,proposal:clone(row),canonicalPublication:false};const admitted=this.admitWorkingDraft(row,draft,{disposition:'ACCEPT',priorDraftId:null,content:row.content});if(!admitted.ok)return {...admitted,mutated:false,proposal:clone(row),canonicalPublication:false};row.draftState='CREATED';row.draftId=draft.draftId;row.state='ACCEPTED_AS_DRAFT';
    this.history.push({type:'REVIEW',...reviewContext,proposalId:row.proposalId,disposition,actor,reason,draftId:draft.draftId,draftStatus:'CREATED',canonicalPublication:false});
    return {ok:true,code:'ACCEPTED_AS_DRAFT',draft:clone(draft),workingDraft:clone(admitted.draft),proposal:clone(row),canonicalPublication:false};
  }

  availability(id:string,payload:any={}){
    const row=this.proposals.get(payload.id??this.selectedId??'');
    if(id==='manual_ai.draft')return typeof payload.proposalId==='string'&&payload.proposalId.trim()&&payload.revision&&payload.sourceId&&digestValid(payload.sourceDigest)&&!this.proposals.has(payload.proposalId.trim())?true:'MANUAL_DECLARED_SOURCE_ID_REVISION_DIGEST_REQUIRED';
    if(id==='manual_ai.export'&&!this.io.exportPackage)return 'EXPORT_HELPER_UNAVAILABLE';
    if(id==='manual_ai.import'&&!this.io.importResult)return 'IMPORT_HELPER_UNAVAILABLE';
    if(id==='manual_ai.export')return row&&row.state==='PREPARED'&&!this.pendingExports.has(row.proposalId)&&this.expectedIdentity(row).ok?true:'Prepared current request required; no pending export';
    if(id==='manual_ai.import'){if(row?.state!=='EXPORTED'||!this.expectedIdentity(row).ok)return 'Exported current request required for provenance equality';if(payload?.input?.proposalId&&payload.input.proposalId!==row.proposalId)return 'MANUAL_TARGET_OR_SOURCE_BINDING_MISMATCH';if(payload&&payload.requireResponse===true&&!text(payload?.input?.content))return 'Paste the external response into the intake field first';return true}
    if(id==='manual_ai.review'){if(!row||!this.expectedIdentity(row,payload).ok)return 'CURRENT_SOURCE_IDENTITY_REQUIRED';const authority=this.reviewAuthorityRegistry?.resolveReviewerAuthority(payload.actor);if(!authority?.authorized||('testOnly' in authority && authority.testOnly))return 'REVIEWER_AUTHORITY_UNAVAILABLE';if(['ACCEPT','EDIT'].includes(payload.disposition)&&!this.draftSink)return 'DRAFT_SINK_UNAVAILABLE';if(!row)return 'Select a ManualProposal';if(row.state==='PROVENANCE_INVALID')return 'Imported proposal with valid provenance required for human review';return row.state==='IMPORTED'||row.state==='DEFERRED'?true:'Import and provenance equality must succeed before human review';}
    return 'Unknown Manual AI command';
  }
  /** Authoritative single-location projection of one ManualProposal (CEP-VIS-001-FINAL:
      ONE INFORMATION ITEM -> ONE AUTHORITATIVE DISPLAY LOCATION). Consumed by the typed-collection
      CENTER region; the declared state machine comes from the W05 surface profile. */
  inspect(id:string|null=this.selectedId,actor=''){
    const row=id?this.proposals.get(id):null;
    if(!row)return {ok:false as const,code:'NO_MANUAL_PROPOSAL',requirements:['proposalId','revision','sourceId','sourceRevisionId','sourceDigest']};
    const terminalState=terminal(row.state);
    /* Authoritative equality truth: a recorded mismatch carries the exact four-flag result; a
       provenance-equal import implies all four matched; otherwise no response exists yet. */
    const mismatchEntry=this.history.filter(entry=>entry.type==='IMPORT_PROVENANCE_MISMATCH'&&entry.proposalId===row.proposalId).slice(-1)[0]||null;
    const responseReceived=row.provenance.obtainedBy==='MANUAL_IMPORT';
    const provenanceMatch=mismatchEntry
      ?{sourceId:Boolean(mismatchEntry.match?.sourceId),sourceRevisionId:Boolean(mismatchEntry.match?.sourceRevisionId),sourceDigest:Boolean(mismatchEntry.match?.sourceDigest),packageDigest:Boolean(mismatchEntry.match?.packageDigest)}
      :((responseReceived&&row.state!=='PROVENANCE_INVALID')?{sourceId:true,sourceRevisionId:true,sourceDigest:true,packageDigest:true}:null);
    const sequence=(['PREPARED','EXPORTED','IMPORTED','DEFERRED','REJECTED','ACCEPTED_AS_DRAFT'] as const).map((step,index)=>({
      step:index+1,name:step,
      reached:step==='PREPARED'?true:step==='EXPORTED'?['EXPORTED','IMPORTED','DEFERRED','REJECTED','ACCEPTED_AS_DRAFT'].includes(row.state):step==='IMPORTED'?['IMPORTED','DEFERRED','REJECTED','ACCEPTED_AS_DRAFT'].includes(row.state):step==='DEFERRED'?row.state==='DEFERRED':step==='REJECTED'?row.state==='REJECTED':row.state==='ACCEPTED_AS_DRAFT',
      current:(step==='PREPARED'&&row.state==='PREPARED')||(step==='EXPORTED'&&row.state==='EXPORTED')||(step==='IMPORTED'&&row.state==='IMPORTED')||(step==='DEFERRED'&&row.state==='DEFERRED')||(step==='REJECTED'&&row.state==='REJECTED')||(step==='ACCEPTED_AS_DRAFT'&&row.state==='ACCEPTED_AS_DRAFT')
    }));
    return {
      sourceFreshness:this.sourceFreshness(row),proposalId:row.proposalId,revision:row.revision,state:row.state,draftState:row.draftState,draftId:row.draftId,
      terminal:terminalState,
      provenanceMatch,
      provenance:{sourceId:row.provenance.sourceId,sourceRevisionId:row.provenance.sourceRevisionId,sourceDigest:row.provenance.sourceDigest,obtainedBy:row.provenance.obtainedBy,obtainedAt:row.provenance.obtainedAt,exportedArtifactId:row.provenance.exportedArtifactId||'NOT_EXPORTED',exportedPackageDigest:row.provenance.exportedPackageDigest||'NOT_EXPORTED'},
      sequence,
      /* Per-disposition readiness: ACCEPT/EDIT still require reviewer authority; the default sink is
         domain-owned working state only and cannot publish canonically or grant reviewer authority. */
      dispositionReadiness:Object.fromEntries(['ACCEPT','EDIT','REJECT','DEFER','REQUEST_EVIDENCE'].map(d=>[d,
        this.availability('manual_ai.review',{id:row.proposalId,actor,disposition:d})===true?'AVAILABLE':String(this.availability('manual_ai.review',{id:row.proposalId,actor,disposition:d}))])),
      ceilings:{providerMode:this.providerMode,hiddenProviderCalls:0,automaticCanonicalPublication:false,importRequiresDeclaredExport:true,sourceRevisionDigestEqualityRequired:true,acceptCreatesDraftOnly:true,invalidProvenanceFailsClosed:true},
      governance:[
        {rule:'الذكاء الاصطناعي الخارجي أداة مساعدة للمراجعة فقط',en:'External AI is a review aid only',enforced:'MANUAL_ONLY_PROVIDER_NEUTRAL'},
        {rule:'القرار النهائي يبقى لدى المراجع البشري',en:'The final decision stays with the human reviewer',enforced:'human disposition ACCEPT/EDIT/REJECT/DEFER/REQUEST_EVIDENCE'},
        {rule:'لا قبول من دون تحقّق وتدوين (audit)',en:'No acceptance without verification and audit',enforced:'provenance equality + separate audit trail'}
      ],
      timeline:this.history.filter(entry=>entry.proposalId===row.proposalId).map(entry=>({type:entry.type,state:entry.state||entry.disposition||entry.code||'RECORDED',at:entry.at||null})),
      lastAction:this.lastAction||null,
      commandAvailability:Object.fromEntries(Object.entries({draft:['manual_ai.draft',{}],export:['manual_ai.export',{id:row.proposalId}],import:['manual_ai.import',{id:row.proposalId}],review:['manual_ai.review',{id:row.proposalId,actor}]}).map(([k,v]:any)=>{let r:any='';try{r=this.availability(v[0],v[1])}catch(e){r='ERROR'}return [k,r===true?'AVAILABLE':(typeof r==='string'?r:(r&&r.reason?r.reason:'UNAVAILABLE'))]})),
      ok:true
    };
  }
  bindCommands(bus:SemanticCommandBus){for(const id of MANUAL_AI_COMMANDS)Reflect.apply(bus.registerCommand,bus,[id,this.owner,MANUAL_AI_COMMAND_LABELS[id]||id,p=>{const exec=()=>{if(id==='manual_ai.draft')return this.prepare(p);if(id==='manual_ai.export'&&!this.io.exportPackage)return 'EXPORT_HELPER_UNAVAILABLE';
    if(id==='manual_ai.import'&&!this.io.importResult)return 'IMPORT_HELPER_UNAVAILABLE';
    if(id==='manual_ai.export')return this.export(p.id??this.selectedId);if(id==='manual_ai.import')return this.import(p.input,{expectedProposalId:p.id,expectedSourceId:p.expectedSourceId,expectedSourceRevisionId:p.expectedSourceRevisionId,expectedSourceDigest:p.expectedSourceDigest,expectedPackageDigest:p.expectedPackageDigest});return this.review(p)};let result:any;const recorded=(value:any)=>{this.lastAction={commandId:id,ok:value?.ok!==false,code:String(value?.code||value?.state||'RECORDED'),proposalId:value?.proposal?.proposalId??p?.id??null,at:new Date().toISOString()};return value;};try{result=exec()}catch(error){this.lastAction={commandId:id,ok:false,code:String((error as any)?.message||error),at:new Date().toISOString()};throw error}return result?.then?result.then(recorded):recorded(result);},p=>this.availability(id,p)]);return bus;}
  diagnosticProjection(){return {owner:this.owner,providerMode:this.providerMode,hiddenProviderCalls:0,automaticCanonicalPublication:false,selectedId:this.selectedId,proposals:this.rows(),workingDrafts:this.workingDraftRows(),history:clone(this.history),truth:{importRequiresDeclaredExport:true,sourceRevisionDigestEqualityRequired:true,acceptCreatesDraftOnly:true,workingDraftOwner:this.owner}};}
}
