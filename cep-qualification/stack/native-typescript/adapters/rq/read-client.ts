import {createLocalPersistenceClient} from '../persistence/local-persistence-client.js';
export class ResearchQualityReadClient{
  client:any;
  constructor(client=createLocalPersistenceClient()){this.client=client;}
  async workbench(){const receipt=await this.client.request('GET','/v1/rq/workbench');if(!receipt?.ok)throw Object.assign(new Error(receipt?.code||'RQ_PROVIDER_UNAVAILABLE'),{receipt});return receipt;}
  async search(query=''){const receipt=await this.client.request('GET','/v1/rq/search?'+new URLSearchParams({q:String(query)}));if(!receipt?.ok)throw Object.assign(new Error(receipt?.code||'RQ_PROVIDER_UNAVAILABLE'),{receipt});return receipt;}
}
