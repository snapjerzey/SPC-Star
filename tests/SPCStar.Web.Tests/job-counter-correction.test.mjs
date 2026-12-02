import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
const start=source.indexOf('function canCorrectJobMachineCounter(');
const fn=source.slice(start,source.indexOf('\nfunction ',start+1));
test('operators can correct their own completed and failed counters, not other history or other operators',()=>{
 const c=vm.createContext({state:{user:{userName:'Operator'}},hasPermission:p=>p==='CanEnterInspections',canEditInspectionHistory:()=>false});vm.runInContext(fn,c);
 for(const entryType of ['PhaseComplete','InspectionFailed']){
  assert.equal(c.canCorrectJobMachineCounter({entryType,operatorUserId:'operator'}),true);
  assert.equal(c.canCorrectJobMachineCounter({entryType,operatorUserId:'Other'}),false);
 }
 assert.equal(c.canCorrectJobMachineCounter({entryType:'Note',operatorUserId:'operator'}),false);
});
test('read-only users never get counter correction buttons',()=>{
 const c=vm.createContext({state:{user:{userName:'QA'}},hasPermission:()=>false,canEditInspectionHistory:()=>false});vm.runInContext(fn,c);
 assert.equal(c.canCorrectJobMachineCounter({entryType:'PhaseComplete',operatorUserId:'QA'}),false);
});
test('counter corrections clear stale scheduling caches without clearing unsaved readings',()=>{
 const start=source.indexOf('async function saveJobMachineCounter('),body=source.slice(start,source.indexOf('\nfunction ',start+1));
 assert.match(body,/expectedMachineCounter: entry.machineCounter/);
 assert.match(body,/completedMachineCounterBaselines.delete/);
 assert.match(body,/loadVariableContexts/);
 assert.match(body,/renderJobNotes\(history\)/);
 assert.doesNotMatch(body,/renderMeasurement|\.reset\(|measurementInputs.*clear/);
 assert.match(body,/Correction saved. Reload/);
});
