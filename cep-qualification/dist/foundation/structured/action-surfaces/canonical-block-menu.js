import {revealViewportTarget,viewportIntentEpoch} from '../../global/viewport-intent.js';
import {bindAdjacentCommandMenus,placeAdjacentCommandPanel} from './presentation-host.js';
import {renderBlockCommandMenu} from './block-command-menu.js';
import {createStructuredTable} from '../table.js';
import {productText as T,structuredBlockLabel} from '../../global/preferences/language-policy.js';
import {writeSystemClipboard,assertStructuredImageCutProjection} from '../../global/system-clipboard.js';
import {captureStructuredCutBoundary,commitStructuredCutBoundary,cancelStructuredCutBoundary,settleStructuredCutBoundary} from '../viewport-anchor.js';
import {revealStructuredTablePath} from '../table-row-window.js';
import {dispatchStructuredPaste,readStructuredSystemPaste,settleClipboardPresentation,attemptClipboardPresentation} from '../clipboard-intent.js';

export const BLOCK_MENU_ACTION_IDS=Object.freeze({insertBefore:'insert.before',insertAfter:'insert.after',insertFirstChild:'insert.firstChild',insertLastChild:'insert.lastChild',duplicate:'block.duplicate',up:'block.moveUp',down:'block.moveDown',moveStart:'block.moveStart',moveEnd:'block.moveEnd',indent:'block.indent',outdent:'block.outdent',delete:'block.delete'});
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const svg=id=>`<svg class="icon" aria-hidden="true"><use href="#${id}"></use></svg>`;

/** Bind the donor component to an actual UnifiedEditor adapter. No second mutation engine. */
export function mountCanonicalBlockMenu({menu,host,blockId,preferences,presentation,invoker,root,render,openInsertion}    ){
 const adapter=host.adapter,block=adapter.findBlockRef(blockId)?.block;if(!block)return false;
 const f=(window       ).CEPFoundation,workspace=f?.workspace;
 const context={mode:host.mode,blockId,route:'structured-block-menu'},identity=adapter.identity(),activation=adapter.transactionOwner.activeDocumentGeneration;
 const valid=()=>{const current=adapter.identity();return root?.isConnected&&!root.closest('[hidden],[inert]')&&adapter.transactionOwner.activeDocumentGeneration===activation&&current.id===identity.id&&current.workingRevision===identity.workingRevision&&current.committedRevision===identity.committedRevision&&!!adapter.findBlockRef(blockId);};
 const table=block.type==='table'?root?.querySelector('[data-structured-table="'+CSS.escape(blockId)+'"]'):null;
 // The table owner retains the exact marked range while a legitimate
 // command surface owns focus. Never infer a whole table from a lost caret.
 const queryCellClipboard=()=>{if(!table)return null;const detail={origin:table,target:null};root.dispatchEvent(new CustomEvent('structured-table-clipboard-query',{detail}));return detail.target;};
 const cellClipboard=queryCellClipboard(),cells=cellClipboard?.ids||[];
 const cellTargetCurrent=()=>cellClipboard?cellClipboard.available&&cellClipboard.current():!queryCellClipboard();
 const explicitClipboardTarget=()=>{if(!cellTargetCurrent())throw Error('TABLE_CLIPBOARD_TARGET_CHANGED');return cells.length?{blockId,tableCellIds:cells}:{blockId,wholeBlock:true,subtree:true};};
 const availability=(id,_surface,extra={})=>id==='note.new'?{enabled:adapter===f?.structured&&f?.registry?.availability('foundation.note',{blockId})?.enabled===true}:adapter.availability(id,{...context,...extra});
 const types=adapter.treeKernel.blockTypes;
 const tablePositions=[['insert.before',T('جدول قبل العنصر','Table before block')],['insert.after',T('جدول بعد العنصر','Table after block')],['insert.lastChild',T('جدول داخل العنصر','Table inside block')]];
 const richInsertActions=tablePositions.map(([id,label])=>{const d=adapter.actionDescriptorOwner.describe(id,{...context,type:'table'});return {id,label,enabled:d.enabled,reason:d.reason};}).filter(a=>a.id!=='insert.lastChild'||a.enabled);
 menu.innerHTML=renderBlockCommandMenu(block,{context:{surfaceKey:'main',id:blockId},getStore:()=>adapter.snapshot(),findRef:(_blocks,id)=>adapter.findBlockRef(id),availability,canOwnChildren:type=>adapter.treeKernel.canOwnChildren(type),TYPE:type=>({...types.find(t=>t.type===type),label:structuredBlockLabel(type)}),BLOCK_TYPES:types,subtreeCount:b=>{let count=0;adapter.treeKernel.walk([b],()=>count++);return count;},svg,esc,T,structuredBlockLabel,preferences,richInsertActions});
 if(cellClipboard&&host.mode==='edit'&&!adapter.readOnly){const command=menu.querySelector('[data-menu-cmd="pasteSource"]');if(command){command.disabled=!cellClipboard.available;command.setAttribute('aria-disabled',String(!cellClipboard.available));}}
 menu.dataset.actionDescriptorOwner=adapter.actionDescriptorOwner.owner;
 menu.dataset.documentId=identity.id;menu.dataset.workingRevision=String(identity.workingRevision);
 menu.setAttribute('role','dialog');menu.setAttribute('aria-modal','false');
 const descriptors=adapter.actionDescriptors('block-menu',context).descriptors;
 for(const [cmd,id] of Object.entries(BLOCK_MENU_ACTION_IDS)){
  const item=descriptors.find(d=>d.actionId===id),button=menu.querySelector(`[data-menu-cmd="${cmd}"]`);if(!item||!button)continue;
  button.dataset.canonicalAction=id;button.dataset.structuredActionId=id;button.disabled=!item.enabled;button.title=item.reason||'';button.setAttribute('aria-disabled',String(!item.enabled));
 }
 for(const button of menu.querySelectorAll('[data-menu-convert]')){const a=adapter.availability('block.convert',{...context,to:button.dataset.menuConvert});button.disabled=!a.enabled;button.title=a.reason||'';}
 const filter=()=>{const q=menu.querySelector('[data-block-menu-search]').value.trim().toLowerCase();menu.querySelectorAll('[data-menu-searchable]').forEach(n=>n.hidden=!!q&&!`${n.dataset.menuSearchable} ${n.textContent} ${n.dataset.canonicalAction||''}`.toLowerCase().includes(q));menu.querySelectorAll('details.menu-disclosure').forEach(d=>{const matches=[...d.querySelectorAll('[data-menu-searchable]')].some((n    )=>!n.hidden);d.hidden=!!q&&d.querySelector('summary').hidden&&!matches;d.open=!!q&&matches;});menu.querySelectorAll('.menugroup').forEach(g=>g.hidden=!!q&&![...g.querySelectorAll('[data-menu-searchable]')].some((n    )=>!n.hidden));};
 menu.querySelector('[data-block-menu-search]').oninput=filter;
 const placeFlyout=placeAdjacentCommandPanel;bindAdjacentCommandMenus(menu);
 const close=()=>presentation.closeSurface('block-menu',{restore:true,reason:'explicit'});
 const finish=result=>{if(result?.ok===false){workspace?.status(result.reason||result.code,'error');return result;}if(result?.clipboardCut){settleClipboardPresentation(root,()=>{close();render();return !result.cutBoundary?false:viewportIntentEpoch(root.ownerDocument)===result.cutBoundary.viewport.intentEpoch?settleStructuredCutBoundary(result.cutBoundary,adapter,root,id=>revealStructuredTablePath(root,adapter.structurePath(id))):'superseded';});}else{close();render();}return result;};
 const confirm=(actionId,message,execute,onCancel=null)=>{close();return f.wave4Assembly.requestConfirmation({actionId,risk:{actionId,sourceOwner:adapter.owner,destructive:true,confirmationRequired:true,riskCode:'STRUCTURED_SUBTREE_OR_FORMAT_LOSS',canonicalTruth:{owner:adapter.owner,documentId:identity.id,workingRevision:identity.workingRevision,blockId},copy:{title:T('تأكيد التغيير','Confirm change'),message,confirmLabel:T('تأكيد','Confirm'),cancelLabel:T('إلغاء','Cancel')},scope:{family:'structured',documentId:identity.id,blockId}}},{onReceipt:receipt=>{if(receipt?.accepted&&receipt.code==='CONFIRMED'){if(!valid()){onCancel?.();workspace.status(T('تغير المستند؛ أعد فتح الأمر.','Document changed; reopen the command.'),'error');return;}const result=execute();if(result?.then)void result.then(finish,error=>workspace?.status(String(error?.message||error),'error'));else finish(result);}else onCancel?.();}});};
 menu.onpointerdown=e=>{if(!(e.target           ).closest('input,summary'))e.preventDefault();};
 const handleMenuCommand=async event=>{event.stopPropagation();
  const target=event.target           ,summary=target.closest('summary');
  if(summary){const details=summary.closest('details');menu.querySelectorAll('details.menu-disclosure').forEach(d=>{if(d!==details)(d                      ).open=false;});requestAnimationFrame(()=>{summary.setAttribute('aria-expanded',String((details                      ).open));placeFlyout(details);});return;}
  const button=target.closest('button')                     ;if(!button||button.disabled)return;
  if(button.dataset.action==='close-block-menu'){close();return;}
  if(!valid()){close();workspace?.status(T('تغير المستند؛ أعد فتح الأمر.','Document changed; reopen the command.'),'error');return;}
  try{
   const typedInsert=button.dataset.menuInsertTable;
   if(typedInsert){
    if(!tablePositions.some(([id])=>id===typedInsert))return;
    const typedContext={...context,type:'table'};
    const descriptor=adapter.actionDescriptorOwner.describe(typedInsert,typedContext);if(!descriptor.enabled)return;
    const table=createStructuredTable(adapter._allocateCommandBlockId('table-menu'));
    const result=adapter.executeStructuredAction(typedInsert,{...typedContext,block:table});
    finish(result);
    if(result?.changed){const epoch=viewportIntentEpoch(root.ownerDocument);requestAnimationFrame(()=>{if(!root.isConnected||root.closest('[hidden],[inert]')||viewportIntentEpoch(root.ownerDocument)!==epoch||adapter.identity().id!==identity.id)return;const cell=root.querySelector('[data-table-cell="'+CSS.escape(table.children[0].id)+'"] [contenteditable="true"]');if(cell){cell.focus({preventScroll:true});revealViewportTarget(cell,{scope:root,caret:true});}});}
    return;
   }
   const id=button.dataset.canonicalAction,cmd=button.dataset.menuCmd;
   if(cmd==='copyMarkdown'||cmd==='copyPlain'){
    await writeSystemClipboard(adapter.projectSystemClipboard({explicitTarget:explicitClipboardTarget(),clipboardMode:cmd==='copyMarkdown'?'markdown':'plain',preferences,document:menu.ownerDocument}));
    close();
    return;
   }
   if(cmd==='pasteMarkdown'||cmd==='pastePlain'||cmd==='pasteSource'){
    if(cellClipboard){
      if(cmd==='pasteMarkdown')throw Error('TABLE_PASTE_USE_EXPLICIT_VALUES');
      if(!cellTargetCurrent()||host.mode!=='edit'||adapter.readOnly)throw Error('TABLE_PASTE_TARGET_CHANGED');
      const data=await readStructuredSystemPaste(menu.ownerDocument,{textOnly:cmd==='pastePlain'});
      const result=await cellClipboard.paste(data,{guard:()=>valid()&&menu.isConnected&&!menu.hidden&&menu.onclick===handleMenuCommand&&host.mode==='edit'&&!adapter.readOnly});
      if(result?.ok!==true)throw Error(result?.code||'TABLE_PASTE_FAILED');close();return;
    }
    if(host.mode!=='edit'||adapter.readOnly)throw Error('EDIT_MODE_REQUIRED');
    const editable=Array.from(root?.querySelectorAll('[contenteditable="true"][data-editable-block], [contenteditable="true"][data-structured-editable]')||[])
      .find((element            )=>element.closest             ('[data-block-id]')?.dataset.blockId===blockId)                         ;
    if(!editable||cmd==='pasteMarkdown'&&['toggle','code'].includes(block.type))throw Error('STRUCTURED_PASTE_TARGET_UNAVAILABLE');
    const doc=editable.ownerDocument,selection=doc.getSelection(),range=selection?.rangeCount&&editable.contains(selection.getRangeAt(0).commonAncestorContainer)?selection.getRangeAt(0).cloneRange():null;
    const data=await readStructuredSystemPaste(doc,{textOnly:cmd!=='pasteSource'});
    if(!valid()||!editable.isConnected||!menu.isConnected||menu.hidden||menu.onclick!==handleMenuCommand||host.mode!=='edit'||adapter.readOnly)throw Error('STRUCTURED_PASTE_TARGET_CHANGED');
    if(!data.types.length)throw Error('EMPTY_CLIPBOARD_FRAGMENT');
    presentation.closeSurface('block-menu',{restore:false,reason:'clipboard'});
    editable.focus({preventScroll:true});
    const target=range||doc.createRange();
    if(!range){target.selectNodeContents(editable);target.collapse(false);}
    selection?.removeAllRanges();selection?.addRange(target);
    dispatchStructuredPaste(editable,data,cmd==='pasteMarkdown'?'markdown':cmd==='pastePlain'?'plain':'source',{queue:true});
    return;
   }
   if(id){const descriptor=adapter.actionDescriptorOwner.describe(id,context);if(!descriptor.enabled)return;
    if(id.startsWith('insert.')){presentation.closeSurface('block-menu',{restore:false,reason:'insertion'});openInsertion({host,target:descriptor.target,request:{ok:true,status:'INSERTION_REQUEST'},invoker,returnFocus:root});return;}
    if(descriptor.confirmation?.required){confirm(id,T('سيحذف هذا الأمر الكتلة والعناصر الداخلية.','This removes the block and its children.'),()=>adapter.executeStructuredAction(id,{...context,confirmed:true}));return;}
    finish(adapter.executeStructuredAction(id,context));return;
   }
   let command=null,payload    ={...context};
   if(button.hasAttribute('data-menu-convert')){command='block.convert';payload.to=button.dataset.menuConvert;}
   if(button.hasAttribute('data-menu-align')){command='block.align';payload.value=button.dataset.menuAlign;}
   if(button.hasAttribute('data-menu-dir')){command='block.direction';payload.value=button.dataset.menuDir;}
   if(button.hasAttribute('data-menu-bg')){command='block.background';payload.value=button.dataset.menuBg;}
   if(button.hasAttribute('data-menu-clear'))command='block.clearStyle';
   if(cmd==='plainText')command='block.plainText';
   if(command){const template=document.createElement('template');template.innerHTML=block.type==='toggle'?(block.titleHtml||esc(block.title||'')):(block.html||'');payload.sourceHtml=block.type==='toggle'?(block.titleHtml||esc(block.title||'')):(block.html||'');payload.sourceText=block.codeText??template.content.textContent;
    const execute=()=>adapter.executeSharedCommand(command,payload);
    if(command==='block.convert'&&payload.to==='code'&&/<(?!br\b)[a-z][^>]*>/i.test(payload.sourceHtml)){confirm(command,T('سيصبح النص المنسق كودًا؛ سيُحفظ المحتوى مع إزالة التنسيق الغني.','Convert formatted text to code, retaining content and removing rich formatting.'),()=>{payload.lossAccepted=true;return execute();});return;}
    finish(execute());return;
   }
   if(cmd==='copy'||cmd==='cut'){
    if(!cellTargetCurrent())throw Error('TABLE_CLIPBOARD_TARGET_CHANGED');
    if(cellClipboard){
      const result=await cellClipboard.transfer(cmd,{guard:()=>valid()&&menu.isConnected&&!menu.hidden&&menu.onclick===handleMenuCommand&&(cmd==='copy'||host.mode==='edit'&&!adapter.readOnly)});
      if(result?.ok!==true)throw Error(result?.code||'TABLE_CLIPBOARD_UNCONFIRMED');
      close();return;
    }
    let projection=adapter.projectSystemClipboard({explicitTarget:explicitClipboardTarget(),clipboardMode:cmd==='cut'?'formatted':preferences.clipboardMode,preferences,document:menu.ownerDocument});
    if(cmd==='cut'){assertStructuredImageCutProjection(projection);if(host.mode!=='edit'||adapter.readOnly)throw Error('EDIT_MODE_REQUIRED');projection=adapter.clipboardOwner.prepareSystemCut(projection);}
    let receipt;try{receipt=await writeSystemClipboard(projection);}catch(error){if(projection.moveToken)adapter.clipboardOwner.abandonSystemCut(projection);throw error;}
    if(cmd==='copy'){if(receipt.mode==='plain-fallback')workspace?.status(T('نُسخ النص دون التنسيق.','Copied plain text; formatted clipboard unavailable.'),'error');close();return;}
    if(receipt.mode==='plain-fallback'){if(projection.moveToken)adapter.clipboardOwner.abandonSystemCut(projection);throw Error(T('تعذّر نسخ التنسيق؛ بقي العنصر في مكانه.','Formatted clipboard unavailable. The block remains in place.'));}
    const clipboardCurrent=()=>valid()&&menu.isConnected&&!menu.hidden&&menu.onclick===handleMenuCommand&&host.mode==='edit'&&!adapter.readOnly;
    if(!clipboardCurrent()){if(projection.moveToken)adapter.clipboardOwner.abandonSystemCut(projection);throw Error('DOCUMENT_CHANGED_AFTER_COPY');}
    const descriptor=adapter.actionDescriptorOwner.describe('block.delete',context);
    if(!descriptor.enabled){adapter.clipboardOwner.abandonSystemCut(projection);throw Error(descriptor.reason||'STRUCTURED_CUT_TARGET_UNAVAILABLE');}
    const complete=async(current=clipboardCurrent)=>{try{if(!current()||host.mode!=='edit'||adapter.readOnly)throw Error('STRUCTURED_CUT_TARGET_CHANGED');const cutBoundary=attemptClipboardPresentation(root,()=>captureStructuredCutBoundary(adapter,root,projection.canonicalPayload.blocks));try{await adapter.clipboardOwner.completeSystemCut(projection,receipt,{mode:host.mode,current:()=>current()&&host.mode==='edit'&&!adapter.readOnly});}catch(error){attemptClipboardPresentation(root,()=>cancelStructuredCutBoundary(cutBoundary));throw error;}attemptClipboardPresentation(root,()=>commitStructuredCutBoundary(cutBoundary,adapter));return {ok:true,changed:true,clipboardCut:true,cutBoundary};}catch(error){adapter.clipboardOwner.abandonSystemCut(projection);return {ok:false,code:error.message,reason:error.reason||error.message};}};
    // Cut is a recoverable native move, not an unbacked subtree deletion.
    finish(await complete());return;
   }
   if(cmd==='copylink'){const url=new URL(location.href);url.searchParams.set('sourceDocumentId',identity.id);url.hash='block-'+blockId;await writeSystemClipboard({plain:url.href});close();return;}
   if(cmd==='toggleOpen'){finish({ok:true,document:host.updateContent(blockId,{open:block.open===false})});return;}
   if(cmd==='addStickyNote'){close();await f.registry.execute('foundation.note',{blockId,route:'block-menu'});return;}
   if(cmd==='keyboardContract'){close();workspace.picker(T('اختصارات هذا القسم','Section shortcuts'),`<p>Enter · ${T('إضافة قسم تالٍ','Insert next section')}</p><p>Shift+Enter · ${T('فاصل سطر في العنوان','Insert title line break')}</p><p>Ctrl+Enter · ${T('إضافة فقرة داخلية','Insert child paragraph')}</p><p>Shift+F10 · ${T('أوامر العنصر','Block commands')}</p>`,{invoker});}
  }catch(error){workspace?.status(String(error.message||error),'error');}
 };
 menu.onclick=handleMenuCommand;
 menu.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}};
 return true;
}
