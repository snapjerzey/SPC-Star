import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const source=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
function extract(name){const start=new RegExp(`^(?:async )?function ${name}\\(`,'m').exec(source).index;
 const next=/\n(?:async )?function /.exec(source.slice(start+1));return source.slice(start,next?start+1+next.index:source.length);}
test('Job selection preserves the part lock and always labels the button Load Inspection',()=>{
 const fields={jobNum:{value:'NEW'},partNum:{value:'70307'},loadInspectionButton:{textContent:''}};
 const c=vm.createContext({state:{snapshot:{jobs:[{jobNum:'EXISTING',partNum:'70310'}]}},$:id=>fields[id]});
 for(const name of ['rememberJobPart','updateJobPartLock'])vm.runInContext(extract(name),c);
 c.updateJobPartLock();assert.equal(fields.partNum.readOnly,false);assert.equal(fields.loadInspectionButton.textContent,'Load Inspection');
 c.rememberJobPart('NEW','70307');c.updateJobPartLock();assert.equal(fields.partNum.readOnly,true);assert.equal(fields.loadInspectionButton.textContent,'Load Inspection');
 fields.jobNum.value='EXISTING';c.updateJobPartLock();assert.equal(fields.partNum.value,'70310');assert.equal(fields.partNum.readOnly,true);assert.equal(fields.loadInspectionButton.textContent,'Load Inspection');
 fields.jobNum.value='ANOTHER';c.updateJobPartLock();assert.equal(fields.partNum.readOnly,false);assert.equal(fields.loadInspectionButton.textContent,'Load Inspection');
 fields.jobNum.value='';c.updateJobPartLock();assert.equal(fields.loadInspectionButton.textContent,'Load Inspection');
});
test('Loading an existing job missing from the cached list renders its configured inspection',async()=>{
 const fields={jobNum:{value:'71008'},partNum:{value:'71008'},operationCode:{value:'OP'},inspectionPhase:{value:'Setup'},loadInspectionButton:{},entryMessage:{textContent:''}};
 const calls=[];const set={partNum:'71008',activePhase:'Setup',plans:[{characteristicName:'L30'}]};let rendered=0;
 const contexts=[{inspectionPlan:set.plans[0],activeLock:null}];
 const c=vm.createContext({state:{snapshot:{jobs:[]},phaseGateHistoryCache:new Map()},$:id=>fields[id],
  selectedValues:()=>({jobNum:'71008',resourceId:'ETH-2',set}),workJobPartMismatchMessage:()=>'',normalizeInspectionPhase:x=>x,operationKeyFor:()=> 'OP',
  api:async(path)=>{calls.push(path);return path.endsWith('/load')?{jobNum:'71008',partNum:'71008'}:[];},
  requiredPhaseGate:async()=>({allowed:true}),requiredMaterialIssueGate:()=>({allowed:true}),
  renderEmptyContext:()=>assert.fail('Existing job must load its inspection'),saveCurrentWorkContext(){},renderContext(){rendered++;},
  loadVariableContexts:async()=>contexts,activeLockFromContexts:()=>null,renderLock(){},renderVariables(){},renderMeanSummary(){},renderTrendChoices(){},loadTrend(){}});
 for(const name of ['rememberJobPart','updateJobPartLock','loadContext'])vm.runInContext(extract(name),c);
 await c.loadContext();
 assert.deepEqual(calls,['/jobs/71008/load','/jobs/71008/history']);assert.equal(rendered,1);
 assert.equal(c.state.snapshot.jobs.length,1);assert.equal(c.state.snapshot.jobs[0].jobNum,'71008');
 assert.equal(c.state.selectedPlans,set.plans);assert.equal(c.state.contexts,contexts);
 assert.equal(fields.partNum.readOnly,true);assert.equal(fields.loadInspectionButton.textContent,'Load Inspection');
});
test('Load saves the job before materials/history and keeps the field locked after a missing-material message',async()=>{
 const fields={jobNum:{value:'NEW'},partNum:{value:'70307'},operationCode:{value:'OP'},inspectionPhase:{value:'Setup'},loadInspectionButton:{}};
 const calls=[];const set={partNum:'70307',activePhase:'Setup',plans:[{}]};
 const c=vm.createContext({state:{snapshot:{jobs:[]},phaseGateHistoryCache:new Map()},$:id=>fields[id]||{classList:{remove(){}}},
  selectedValues:()=>({jobNum:fields.jobNum.value,resourceId:'M',set}),workJobPartMismatchMessage:()=>'',normalizeInspectionPhase:x=>x,
  api:async(path,options)=>{calls.push(path);if(path.endsWith('/load')){assert.equal(fields.partNum.readOnly,true);return{jobNum:'NEW',partNum:'70307'};}return[];},
  requiredPhaseGate:async()=>({allowed:true}),requiredMaterialIssueGate:()=>({allowed:false,message:'Save material first'}),
  renderEmptyContext:()=>{},renderConfiguredMaterialFields:()=>{},document:{querySelector:()=>null}});
 for(const name of ['rememberJobPart','updateJobPartLock','loadContext'])vm.runInContext(extract(name),c);
 await c.loadContext();assert.deepEqual(calls,['/jobs/NEW/load','/jobs/NEW/history']);
 assert.equal(c.state.snapshot.jobs[0].partNum,'70307');assert.equal(fields.partNum.readOnly,true);
});
test('Job creation endpoint is an authenticated atomic operational save, not a setup change',()=>{
 const api=fs.readFileSync(new URL('../../src/SPCStar.Api/Program.cs',import.meta.url),'utf8');
 const block=api.slice(api.indexOf('app.MapPost("/jobs/{jobNum}/load"'),api.indexOf('app.MapPost("/jobs/{jobNum}/tags"'));
 assert.match(block,/writes.RunOperational\(jobNum/);assert.match(block,/JobLoadService/);
 const auth=fs.readFileSync(new URL('../../src/SPCStar.Api/WriteAccessMiddleware.cs',import.meta.url),'utf8');
 assert.match(auth,/path.EndsWith\("\/load",StringComparison.OrdinalIgnoreCase\)/);
});
