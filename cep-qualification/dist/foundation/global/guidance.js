import {productText} from './preferences/language-policy.js';

/** Domain keys stay reachable; the global guidance preference controls their initial disclosure. */
export const GUIDANCE_CLASSIFICATIONS=Object.freeze([
  {selector:'.vis-legend,.vis-pathlegend',kind:'DOMAIN_LEGEND',consumer:'visualize'},
  {selector:'.ent-legend',kind:'DOMAIN_LEGEND',consumer:'enterprise'},
  {selector:'.a-legend',kind:'DOMAIN_LEGEND',consumer:'audit'},
  {selector:'.bk-legend',kind:'DOMAIN_LEGEND',consumer:'backup'},
  {selector:'.w03l-legend',kind:'DOMAIN_LEGEND',consumer:'labs'},
  {selector:'.w03-legend',kind:'DOMAIN_LEGEND',consumer:'scenarios'}
]);
const applied=new WeakMap();
const remembered=new Map();
export function applyGuidancePolicy(root,enabled=true){
  if(!root?.querySelectorAll)return [];
  const doc=root.ownerDocument||root,receipts=[];
  if(doc.body)doc.body.dataset.foundationGuidance=enabled?'on':'off';
  for(const policy of GUIDANCE_CLASSIFICATIONS){
    for(const [index,node] of [...root.querySelectorAll(policy.selector)].entries()){
      if(node.closest('[data-workbench-aid]'))continue;
      const key=policy.consumer+':'+policy.selector+':'+(node.id||index);
      let disclosure=node;
      if(!node.matches('details[data-guidance-kind]')){
        disclosure=doc.createElement('details');disclosure.className=node.className+' cep-guidance-disclosure';
        disclosure.dataset.guidanceKind=policy.kind;disclosure.dataset.guidanceConsumer=policy.consumer;
        const summary=doc.createElement('summary');summary.dataset.guidanceLabel='true';
        node.before(disclosure);node.className='cep-guidance-body';disclosure.append(summary,node);
        disclosure.addEventListener('toggle',()=>{if(disclosure.isConnected)remembered.set(key,{enabled:applied.get(disclosure),open:disclosure.open});});
      }
      disclosure.querySelector('[data-guidance-label]').textContent=productText('مفتاح العرض','Legend',doc);
      if(applied.get(disclosure)!==enabled){const prior=remembered.get(key);disclosure.open=prior?.enabled===enabled?prior.open:Boolean(enabled);applied.set(disclosure,enabled);remembered.set(key,{enabled,open:disclosure.open});}
      receipts.push({consumer:policy.consumer,kind:policy.kind,reachable:true,expanded:disclosure.open});
    }
  }
  root.querySelectorAll('[data-guidance-kind="CONTEXTUAL_OPTIONAL"]').forEach(node=>{node.hidden=!enabled;});
  return receipts;
}
