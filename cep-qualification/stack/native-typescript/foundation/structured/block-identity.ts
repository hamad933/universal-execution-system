/** Fresh authored identities are independent of restored IDs and host lifetimes. */
export function allocateStructuredBlockId(source='block',exists:(id:string)=>boolean=()=>false):string{
 if(typeof globalThis.crypto?.randomUUID!=='function')throw Error('SECURE_BLOCK_IDENTITY_PROVIDER_REQUIRED');
 let id:string;do{id=`${String(source).replace(/[^a-z0-9_-]/gi,'-').slice(0,48)}-${crypto.randomUUID()}`;}while(exists(id));return id;
}
