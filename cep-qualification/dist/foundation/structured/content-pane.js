/** Presentation-only handoff. The table/image binders retain semantic mutation ownership. */








export function contentPaneTrigger(doc         ,label       ,kind                ){
  const trigger=doc.createElement('button');trigger.type='button';trigger.className='btn structured-object-trigger';
  trigger.dataset.structuredObjectTrigger=kind;trigger.textContent='⋯';trigger.title=label;
  trigger.setAttribute('aria-label',label);trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-expanded','false');
  return trigger;
}
