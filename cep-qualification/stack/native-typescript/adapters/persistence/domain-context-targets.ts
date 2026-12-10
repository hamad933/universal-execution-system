import {decodeVisualWorking} from './visual-working-codec.js';

/** Only current authored objects are link destinations. History, receipts,
 * catalog snapshots and published revisions are never selectable objects. */
export function domainContextObjects(domain:string,payload:any):any[]{
 const value=domain==='visualize'?decodeVisualWorking(payload):payload;
 const rows=domain==='visualize'?value?.nodes:domain==='enterprise'?value?.relationState?.nodes:domain==='labs'?value?.definition?.tasks:domain==='scenarios'?(value?.definition?.phases||[]).flatMap(phase=>phase.elements||[]):[];
 const seen=new Set<string>();return (rows||[]).filter(row=>{const id=row.representationId||row.id;if(typeof id!=='string'||seen.has(id))return false;seen.add(id);return true;}).map(row=>({...row,id:row.representationId||row.id}));
}
