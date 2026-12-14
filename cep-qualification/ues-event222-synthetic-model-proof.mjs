import assert from 'node:assert/strict';
import {runModelTests} from './dist/model-tests.js';
import {existsSync} from 'node:fs';
for(const name of ['adapters/library-fixtures','adapters/balanced6-acceptance-data','adapters/today/acceptance-data']){
  assert.equal(existsSync('stack/native-typescript/'+name+'.ts'),false,name);
  assert.equal(existsSync('dist/'+name+'.js'),false,name);
}
const results=runModelTests();
assert.ok(Array.isArray(results)&&results.length>0,'EMPTY_MODEL_SUITE');
const fails=results.filter(x=>x.status!=='PASS');
console.log('CEP_SYNTHETIC_MODEL_SUITE',JSON.stringify({count:results.length,passed:results.length-fails.length,failed:fails.length,failures:fails.map(x=>({id:x.id,error:x.error,status:x.status})),classification:'MODEL_NOT_BROWSER',legacyCorpusAbsent:true}));
assert.equal(fails.length,0,'MODEL_SUITE_FAILURE');
