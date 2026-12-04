import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const source=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
function load(c,name,async=false){
 const start=source.indexOf(`${async?'async ':''}function ${name}(`);
 const next=/\n(?:async )?function /.exec(source.slice(start+1));
 vm.runInContext(source.slice(start,next?start+1+next.index:source.length),c);
}
test('First material save updates job choices immediately and does not duplicate the assignment',()=>{
 const fields={jobNum:{value:'JOB'},partNum:{value:'70310'}};
 const c=vm.createContext({state:{snapshot:{jobs:[],parts:[{partNum:'70307'},{partNum:'70310'}]}},$:id=>fields[id],refreshWorkJobPartChoices:()=>{}});
 for(const name of ['rememberJobPart','updateJobFromPart','workJobPartMismatchMessage'])load(c,name);
 c.rememberJobPart('JOB','70307');c.rememberJobPart('JOB','70307');
 assert.equal(c.state.snapshot.jobs.length,1);
 assert.match(c.workJobPartMismatchMessage('JOB','70310'),/70307/);
 c.updateJobFromPart();assert.equal(fields.jobNum.value,'');
});
test('Saved history blocks a stale browser before materials or inspection load; conflicting history is not guessed',()=>{
 const c=vm.createContext({state:{snapshot:{jobs:[]}}});load(c,'workJobPartMismatchMessage');
 const history=[{jobNum:'JOB',partNum:'70307',entryType:'Material'}];
 assert.match(c.workJobPartMismatchMessage('JOB','70310',history),/70307/);
 assert.equal(c.workJobPartMismatchMessage('JOB','70307',history),'');
 assert.match(c.workJobPartMismatchMessage('JOB','70307',[...history,{jobNum:'JOB',partNum:'70310'}]),/multiple parts/);
 const start=source.indexOf('async function loadContext('),end=source.indexOf('\nfunction renderEmptyContext(',start);
 const body=source.slice(start,end);
 assert.ok(body.indexOf('savedJobPartMismatch')<body.indexOf('const phaseGate'));
 assert.ok(body.indexOf('savedJobPartMismatch')<body.indexOf('requiredMaterialIssueGate('));
});
test('Material save refuses a known part mismatch without posting or clearing the operator lot entry',async()=>{
 let posts=0;const lot={value:'LOT-NEW'},message={};
 const row={dataset:{materialName:'Raw'},querySelector:s=>s==='.material-part-input'?{value:'RAW'}:s==='.material-lot-input'?lot:{value:'Material change'}};
 const c=vm.createContext({state:{snapshot:{jobs:[{jobNum:'JOB',partNum:'70307'}]},user:{userName:'operator'}},
  selectedValues:()=>({jobNum:'JOB',resourceId:'M',set:{partNum:'70310'}}),document:{querySelectorAll:()=>[row]},$:()=>message,
  api:async()=>posts++,MAX_LOT_NUMBER_LENGTH:20});
 load(c,'workJobPartMismatchMessage');load(c,'saveMaterialChange',true);
 await c.saveMaterialChange({preventDefault(){}});
 assert.equal(posts,0);assert.equal(lot.value,'LOT-NEW');assert.match(message.textContent,/70307/);
});
