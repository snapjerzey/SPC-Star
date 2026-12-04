import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
function extract(name){const start=source.indexOf(`function ${name}(`);return source.slice(start,source.indexOf('\nfunction ',start+1));}
const context=vm.createContext({INSPECTION_PHASES:['Startup','Setup','In Process','Coil Change','Spool','End of Spool'],normalizeInspectionPhase:p=>p,inspectionMeasuringPlaces:()=>[],physicalSampleQuantity:()=>null});
vm.runInContext(extract('setupSamplingFromPlan'),context);
vm.runInContext(extract('setupVariableGroups'),context);
vm.runInContext(extract('phaseSettingsFromPlan'),context);
const plan=(name,phase,order)=>({characteristicName:name,characteristicType:'Variable',inspectionPhase:phase,displayOrder:order,sampleSize:1});
function order(plans){return Array.from(context.setupVariableGroups(plans),g=>g.master.characteristicName);}
test('setup list does not mix compacted in-process orders with setup-only variables',()=>{
 const plans=[plan('L30','In Process',1),plan('Radius','In Process',2),plan('T DIM','Setup',1),plan('L30','Setup',2),plan('Radius','Setup',3)];
 assert.deepEqual(order(plans),['T DIM','L30','Radius']);
 assert.deepEqual(order([...plans].reverse()),['T DIM','L30','Radius']);
 const moved=plans.map(p=>({...p,displayOrder:p.inspectionPhase==='Setup'?(p.characteristicName==='L30'?1:p.characteristicName==='T DIM'?2:3):p.displayOrder}));
 assert.deepEqual(order(moved),['L30','T DIM','Radius']);
});
test('grouping does not mutate saved plans or any phase settings',()=>{
 const plans=[plan('A','In Process',1),plan('B','Setup',1),plan('A','Setup',2)];
 const before=JSON.stringify(plans); const groups=context.setupVariableGroups(plans);
 assert.equal(JSON.stringify(plans),before);
 assert.equal(groups.find(g=>g.master.characteristicName==='A').master.phaseSettings.length,2);
});
test('equally complete phases use Setup consistently and narrower phases retain their variables',()=>{
 assert.deepEqual(order([plan('A','Startup',1),plan('B','Startup',2),plan('B','Setup',1),plan('A','Setup',2),plan('C','End of Spool',3)]),['B','A','C']);
});
test('a variable exclusive to a narrower phase can retain its requested global position',()=>{
 assert.deepEqual(order([plan('A','Setup',2),plan('B','Setup',3),plan('C','End of Spool',1)]),['C','A','B']);
});
