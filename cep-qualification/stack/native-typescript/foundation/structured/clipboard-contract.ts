export const CLIPBOARD_TRUST_CONTRACT=Object.freeze({
  id:'StructuredClipboardContract',
  version:'1.0.0',
  compatibility:'SEMVER',
  owner:'Structured Family',
  canonicalOwner:'StructuredClipboardTrustOwner',
  payloadKind:'cep.structured-fragment',
  payloadVersion:1,
  policyRevision:'structured-clipboard-trust-w2b-r1'
});

export const CLIPBOARD_TRUST_POLICY=Object.freeze({
  maxPayloadRoots:Number.MAX_SAFE_INTEGER,
  htmlTrustPolicy:'REJECT_UNSAFE_HTML',
  recursiveIdentityReseed:true,
  mutationMode:'edit-only',
  allowClipboardDOMIdentity:false
});

// Cross-host transfers are limited to compatible authored structured owners.
// The provider still independently verifies each document's provenance and authority.
const AUTHORED_TRANSFER_DOMAINS=new Set(['library','learn','note-content']);
export function compatibleStructuredMoveDomains(source,target){
  return typeof source==='string'&&!!source&&(source===target||AUTHORED_TRANSFER_DOMAINS.has(source)&&AUTHORED_TRANSFER_DOMAINS.has(target));
}
