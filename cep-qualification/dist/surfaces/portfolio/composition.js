import {CollectionTableMatrixPresentationCore,                                       } from '../../foundation/collection/table-matrix.js';
import {defineContextDescriptorProvider} from '../../foundation/global/context-descriptor-contract.js';
import {createFamilyWorkspaceBinding} from '../../foundation/workspace-host.js';
import {AuditProvenanceInteractionCore} from '../../foundation/audit/provenance.js';
import {W04PortfolioDomain,CANONICAL_GROUP_SOURCE_UNAVAILABLE,createPortfolioCompareProvider,createPortfolioProvenanceProvider} from '../../adapters/portfolio/domain.js';
import {installPortfolioPresentationStyle} from './presentation-style.js';
import {installPortfolioLeftComposition} from './left-views.js';
import {portfolioLocale} from './i18n.js';

export const PORTFOLIO_SURFACE_ID='portfolio';
const copy=()=>portfolioLocale()==='ar'?{
 ref:'المرجع',state:'حالة المصدر',scope:'نطاق العرض',scopeTab:'التحديد والعرض',selected:'المرجع المحدد',refs:'المراجع في العرض',none:'لا يوجد مرجع محدد',organization:'التنظيم',organizationTab:'التجميع',official:'المجموعات الرسمية',officialAvailable:'متاحة من المصادر المتصلة',officialUnavailable:'غير متاحة حاليًا',selectedGrouping:'التجميع المحدد',ungrouped:'غير مجمّع',personal:'مجموعة شخصية',filters:'العرض الحالي',filterTab:'المرشح',activeFilter:'المرشح',all:'كل المراجع',outside:'خارج العرض',export:'التصدير',exportTab:'نطاق التصدير',members:'المراجع المصدّرة',note:'المعنى',exportMeaning:'التصدير إسقاط للمراجع وبيانات التنظيم، وليس نشرًا لحقيقة مرجعية.',summary:'تنظيم مراجع المحفظة دون نقل ملكية الحقيقة من مصادرها.'
}:{
 ref:'Reference',state:'Source state',scope:'View scope',scopeTab:'Selection and view',selected:'Selected reference',refs:'References in view',none:'No reference selected',organization:'Organization',organizationTab:'Grouping',official:'Official groups',officialAvailable:'Available from connected sources',officialUnavailable:'Not available right now',selectedGrouping:'Selected grouping',ungrouped:'Ungrouped',personal:'Personal collection',filters:'Current view',filterTab:'Filter',activeFilter:'Filter',all:'All references',outside:'Outside this view',export:'Export',exportTab:'Export scope',members:'Exported references',note:'Meaning',exportMeaning:'Export is a projection of references and curation metadata, not publication of canonical truth.',summary:'Curate Portfolio references without moving canonical truth away from source owners.'
};

export function createPortfolioSurfaceComposition({domain=new W04PortfolioDomain(),analyticalCompareOwner=null}={}){
 const tableAdapter                                        ={adapterId:'portfolio.memberships',rows:()=>domain.projectMembers(),rowId:r=>r.id,rowLabel:r=>r.title,searchableText:r=>`${r.title} ${r.refType} ${r.sourceRef} ${r.state} ${r.groupingRef||''} ${r.groupingKind||''} ${r.groupingState}`,get columns(){const T=copy();return [{id:'reference',label:T.ref,cell:r=>({text:r.title,secondary:`${r.refType} · ${r.sourceRef}`,direction:'auto'         })},{id:'state',label:T.state,cell:r=>({text:r.state,direction:'auto'         })}];},actions:()=>[{id:'portfolio.curate',label:'Curate',enabled:true},{id:'portfolio.group',label:'Group',enabled:true},{id:'portfolio.export',label:'Export references',enabled:true}]};
 installPortfolioPresentationStyle();
 const collection=new CollectionTableMatrixPresentationCore(tableAdapter);
 const compareProvider=createPortfolioCompareProvider(domain),compareOwner=analyticalCompareOwner;
 if(compareOwner){if(compareOwner.ownerToken!=='AnalyticalCompare')throw Error('CENTRAL_ANALYTICAL_COMPARE_REQUIRED');if(!compareOwner.providerIds().includes(compareProvider.descriptor().providerId))compareOwner.registerProvider(compareProvider);}
 const provenanceProvider=createPortfolioProvenanceProvider(domain),provenance=new AuditProvenanceInteractionCore(provenanceProvider);if(domain.records[0])provenance.refresh({id:domain.records[0].id});
 if(typeof document!=='undefined')installPortfolioLeftComposition(domain       ,collection       );
 const contextProvider=defineContextDescriptorProvider({id:'portfolio.context',family:'portfolio',owner:domain.owner,describe:({id}    ={})=>{
   const T=copy(),view=domain.view(),row=domain.projectMembers().find(item=>item.id===(id??domain.records[0]?.id))||null,cap=domain.groupingCapability(),outside=Math.max(0,domain.records.length-view.counts.references),exp=domain.export();
   const groupValue=row?.groupingRef?(row.groupingKind==='PERSONAL_COLLECTION'?`${T.personal} · ${row.groupingRef}`:`${row.groupingKind} · ${row.groupingRef}`):T.ungrouped;
   return {id:`portfolio:${row?.id||'empty'}`,providerId:'portfolio.context',family:'portfolio',subject:row?row.title:T.none,eyebrow:portfolioLocale()==='ar'?'المحفظة':'Portfolio',summary:row?`${row.refType} · ${row.state}`:T.summary,domainOwner:domain.owner,revisionToken:row?.revisionId||null,lenses:[
    {id:'scope',label:T.scope,tabs:[{id:'scope',label:T.scopeTab,fields:[{id:'selected',label:T.selected,value:row?`${row.id} @ ${row.revisionId}`:T.none,technical:Boolean(row)},{id:'references',label:T.refs,value:String(view.counts.references)}]}]},
    {id:'organization',label:T.organization,tabs:[{id:'organization',label:T.organizationTab,fields:[{id:'official',label:T.official,value:cap.state===CANONICAL_GROUP_SOURCE_UNAVAILABLE?T.officialUnavailable:T.officialAvailable},{id:'selected-grouping',label:T.selectedGrouping,value:groupValue,technical:Boolean(row?.groupingRef)}]}]},
    {id:'filters',label:T.filters,tabs:[{id:'filter',label:T.filterTab,fields:[{id:'active',label:T.activeFilter,value:view.query||T.all},{id:'outside',label:T.outside,value:String(outside)}]}]},
    {id:'export',label:T.export,tabs:[{id:'export',label:T.exportTab,fields:[{id:'members',label:T.members,value:String(exp.members?.length??0)},{id:'note',label:T.note,value:T.exportMeaning}]}]}
   ]};
 }});
 return {surface:PORTFOLIO_SURFACE_ID,workspaceBinding:createFamilyWorkspaceBinding({id:'portfolio.workspace',family:'global',domainKind:'portfolio',label:'Portfolio'}),domain,collection,tableAdapter,compareOwner,compareProvider,provenance,provenanceProvider,contextProvider,toolbarCommandIds:['portfolio.curate','portfolio.filter','portfolio.export','portfolio.group','portfolio.updateEntry','portfolio.moveEntry','portfolio.restoreEntry'],bottomProjection:(id=domain.records[0]?.id)=>id?{inspection:domain.get(id),provenance:provenanceProvider.read({id}),exportPreparation:domain.export()}:{inspection:null,provenance:provenanceProvider.read({}),exportPreparation:domain.export()},slots:{TOP:'shared',TOOLBAR:'shared',LEFT:'collection',CENTER:'CurationProjectionWorkbench',RIGHT:'shared-context-inspector',BOTTOM:'shared-bottom-shell/domain-projection',TRANSIENT:'shared'},truth:{canonicalSourceCopies:0,canonicalSourceDeleteAuthority:false,groupingCapability:domain.groupingCapability().state}};
}
