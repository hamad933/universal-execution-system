import {relatedContextIdentity} from './related-context-navigation.js';
import {productText as T} from '../foundation/global/preferences/language-policy.js';
import {defineContextDescriptorProvider} from '../foundation/global/context-descriptor-contract.js';

const list=value=>Array.isArray(value)?value:[];
const scalar=value=>value==null?'':typeof value==='string'||typeof value==='number'||typeof value==='boolean'?value:JSON.stringify(value);
const DETAIL_LENSES=Object.freeze([
  ['sources','المصادر','Sources'],['relations','العلاقات','Relations'],['labs','المختبرات','Labs'],['projects','المشاريع','Projects'],
  ['evidence','الأدلة','Evidence'],['notes','الملاحظات','Notes'],['history','السجل','History']
]);
const itemLabel=(item,fallback)=>String(item?.title||item?.label||item?.name||item?.id||fallback);
const itemDetail=item=>String(item?.kind||item?.status||item?.target||item?.type||item?.summary||'');
const itemFields=(items,prefix,label)=>{
  const rows=[];for(const [index,item] of list(items).slice(0,12).entries()){rows.push({id:`${prefix}-${index+1}-label`,label:`${label} ${index+1}`,value:itemLabel(item,`${label} ${index+1}`),action:(()=>{const identity=relatedContextIdentity(item,({source:'source',lab:'lab',project:'project',evidence:'evidence'})[prefix]);return identity?{kind:'related-context',...identity}:null;})()});const detail=itemDetail(item);if(detail)rows.push({id:`${prefix}-${index+1}-detail`,label:T('الحالة / النوع','State / type'),value:detail});}return rows;
};
const oneTab=(id,label,fields,emptyMessage)=>({id:`${id}-summary`,label,emptyMessage,fields});

export function createLibraryStructuredContextProvider(adapter){
  if(!adapter||typeof adapter.identity!=='function'||typeof adapter.snapshot!=='function'||typeof adapter.selectedFragmentIdentity!=='function')throw Error('LIBRARY_STRUCTURED_ADAPTER_REQUIRED');
  return defineContextDescriptorProvider({
    id:'library-structured-context',
    family:'structured',
    owner:'LibraryStructuredContextDescriptorProvider',
    isApplicable:()=>adapter.domainKind==='library'&&Boolean(adapter.identity()?.id),
    describe:()=>{
      const identity=adapter.identity(),document=adapter.transactionOwner?.readonlySnapshot?.()??adapter.snapshot(),context=adapter.metadata?.context||{},sourceBinding=adapter.sourceBinding||{};
      const selection=adapter.selection?.descriptor?.({reconcile:false})||{blockIds:[],anchorBlockId:null,focusBlockId:null},blockIds=list(selection?.blockIds),notes=list(context.notes).filter(note=>{const binding=note?.binding||{};return (binding.documentId||binding.kuId)===identity.id;});
      const tx=typeof adapter.transactionDescriptor==='function'?adapter.transactionDescriptor():null,scope=blockIds.length>1?'selection':blockIds.length===1?'block':'ku';
      const fieldsByLens={
        overview:[
          {id:'document-id',label:T('معرّف الوحدة','Knowledge unit ID'),value:identity.id,technical:true},
          {id:'document-title',label:T('العنوان','Title'),value:document.title||identity.id},
          {id:'working-revision',label:T('المراجعة','Revision'),value:identity.workingRevision??identity.revision??'',technical:true},
          {id:'context-scope',label:T('النطاق المتاح','Available scope'),value:scope,technical:true},
          {id:'selected-count',label:T('الكتل المحددة','Selected blocks'),value:blockIds.length,technical:true},
          {id:'selected-ids',label:T('معرّفات التحديد','Selected IDs'),value:blockIds.join(', '),technical:true},
          {id:'tags',label:T('التصنيف','Tags'),value:list(document.tags).join(' · ')},
          {id:'source-truth',label:T('حقيقة المصدر','Source truth'),value:sourceBinding.truth||adapter.metadata?.consumerTruth||'UNBOUND',technical:true}
        ],
        sources:itemFields(sourceBinding.sources,'source',T('المصدر','Source')),
        relations:itemFields(context.relations,'relation',T('العلاقة','Relation')),
        labs:itemFields(context.labs,'lab',T('المختبر','Lab')),
        projects:itemFields(context.projects,'project',T('المشروع','Project')),
        evidence:itemFields(context.evidence,'evidence',T('دليل','Evidence')),
        notes:notes.flatMap((note,index)=>[
          {id:`note-${index+1}-title`,label:T('ملاحظة','Note')+' '+(index+1),value:note.title||T('ملاحظة بلا عنوان','Untitled note')},
          {id:`note-${index+1}-binding`,label:T('الارتباط','Binding'),value:scalar(note.binding?.blockId||note.binding?.documentId||note.binding?.kuId||identity.id),technical:true}
        ]).slice(0,24),
        history:[
          {id:'history-owner',label:T('المالك','Owner'),value:tx?.owner||adapter.transactionOwner?.owner||'StructuredTransactionHistoryRecoveryOwner',technical:true},
          {id:'history-index',label:T('الموضع','Position'),value:tx?.historyIndex??'',technical:true},
          {id:'history-length',label:T('الإطارات','Frames'),value:tx?.historyLength??adapter.history?.length??0,technical:true},
          {id:'dirty',label:T('حالة العمل','Working state'),value:tx?.dirty===true?'working changes':'clean'}
        ]
      };
      const empty={sources:T('لا توجد مصادر مرتبطة.','No linked sources.'),relations:T('لا توجد علاقات مرتبطة.','No linked relations.'),labs:T('لا توجد مختبرات مرتبطة.','No linked labs.'),projects:T('لا توجد مشاريع مرتبطة.','No linked projects.'),evidence:T('لا توجد مؤشرات أدلة مرتبطة.','No linked evidence references.'),notes:T('لا توجد ملاحظات مرتبطة.','No linked notes.'),history:T('لا يوجد سجل متاح.','No history available.')};
      return {
        id:`library:${identity.id}`,
        providerId:'library-structured-context',
        family:'structured',
        subject:document.title||identity.id,
        eyebrow:T('المكتبة / مستند منظّم','Library / Structured'),
        summary:T('عرض سياق المكتبة؛ يحتفظ المستند المنظّم بالمحتوى والتحديد.','Library context; content and selection remain with the structured document.'),
        domainOwner:adapter.owner,
        revisionToken:identity.workingRevision??identity.revision??null,
        lenses:[
          {id:'document',label:T('المستند','Document'),tabs:[
            {id:'overview',label:T('نظرة عامة','Overview'),fields:[
              {id:'document-id',label:T('معرّف المستند','Document ID'),value:identity.id,technical:true},
              {id:'document-title',label:T('العنوان','Title'),value:document.title||''},
              {id:'working-revision',label:T('مراجعة العمل','Working revision'),value:identity.workingRevision??identity.revision??'',technical:true},
              {id:'domain-kind',label:T('المجال','Domain'),value:adapter.domainKind,technical:true},
              {id:'source-truth',label:T('حقيقة المصدر','Source truth'),value:sourceBinding.truth||adapter.metadata?.consumerTruth||'UNBOUND',technical:true},
              {id:'source-classification',label:T('تصنيف المصدر','Source classification'),value:sourceBinding.classification||adapter.metadata?.sourceClassification||'UNBOUND',technical:true}
            ]},
            {id:'selection',label:T('التحديد','Selection'),emptyMessage:T('لا يوجد تحديد في المستند','No Structured selection'),fields:[
              {id:'selected-count',label:T('الكتل المحددة','Selected blocks'),value:blockIds.length,technical:true},
              {id:'selected-ids',label:T('معرّفات التحديد','Selected IDs'),value:blockIds.join(', '),technical:true},
              {id:'anchor',label:T('مرساة التحديد','Anchor'),value:selection?.anchorBlockId||'',technical:true},
              {id:'focus',label:T('تركيز التحديد','Focus'),value:selection?.focusBlockId||'',technical:true}
            ]}
          ]},
          ...DETAIL_LENSES.map(([id,ar,en])=>({id,label:T(ar,en),tabs:[oneTab(id,T(ar,en),fieldsByLens[id]||[],empty[id]||T('لا توجد بيانات سياق.','No context data.'))] }))
        ]
      };
    }
  });
}
