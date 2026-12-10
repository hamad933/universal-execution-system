/** Presentation-only handoff. The table/image binders retain semantic mutation ownership. */
export type ContentPaneRequest={
  anchor:HTMLElement; blockId:string; title:string; owner:string; content:HTMLElement;
  signal:AbortSignal; onClose?:()=>void; initialFocus?:()=>HTMLElement|null; selectionToolbar?:boolean;
  visualAnchor?:()=>HTMLElement|null; inlineAfter?:HTMLElement;
  contextMenu?:{items:Array<{id:string;label:string;group:string;enabled:boolean;reason?:string}>;invoke:(id:string)=>void;preview?:(id:string|null)=>void};
};
export type ContentPaneHandle={close:(restore?:boolean)=>void;reposition?:()=>void};
export type OpenContentPane=(request:ContentPaneRequest)=>ContentPaneHandle|null;
export function contentPaneTrigger(doc:Document,label:string,kind:'table'|'image'){
  const trigger=doc.createElement('button');trigger.type='button';trigger.className='btn structured-object-trigger';
  trigger.dataset.structuredObjectTrigger=kind;trigger.textContent='⋯';trigger.title=label;
  trigger.setAttribute('aria-label',label);trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-expanded','false');
  return trigger;
}
