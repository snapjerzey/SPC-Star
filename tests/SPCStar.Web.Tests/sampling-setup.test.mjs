import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
function extract(name){const start=source.indexOf(`function ${name}(`);const next=/\n(?:async )?function /.exec(source.slice(start+1));return source.slice(start,next?start+1+next.index:source.length);}
function context(){const c=vm.createContext({normalizedInspectionItemName:x=>String(x||'').toLowerCase(),isBoxNumberInspectionPlan:()=>false});for(const name of ['inspectionMeasuringPlaces','physicalSampleQuantity','setupSamplingFromPlan','measurementSampleLabel','inspectionEntryCount','inspectionSampleQuantityLabel'])vm.runInContext(extract(name),c);return c;}
test('Standard Front/Back and Upper/Lower are editable setup choices with per-phase samples and live totals',()=>{
 assert.match(extract('setupVariableRowTemplate'),/setup-sample-layout/);assert.match(extract('setupVariableRowTemplate'),/value="Standard"/);
 assert.match(extract('setupVariableRowTemplate'),/value="FrontBack"/);assert.match(extract('setupVariableRowTemplate'),/value="LowerUpper"/);
 assert.match(extract('setupVariableRowTemplate'),/Samples \/ section/);assert.match(extract('setupPhaseRowTemplate'),/setup-sampling-total/);
 assert.match(source,/sampleLayout: variable.sampling.layout/);
});
test('configured sampling determines field labels and quantities for any part or variable name',()=>{
 const c=context();
 for(const layout of ['Standard','FrontBack','LowerUpper'])for(const places of [1,2]){
  const sections=layout==='Standard'?1:2;
  const plan={partNum:'NEW',characteristicName:'Any dimension',characteristicType:'Variable',sampleLayout:layout,samplesPerSection:3,measurementsPerSample:places,sampleSize:sections*3*places};
  assert.equal(c.inspectionEntryCount(plan),plan.sampleSize);
  const last=c.measurementSampleLabel(plan,plan.sampleSize-1);
  assert.equal(last,(layout==='FrontBack'?'Back - ':layout==='LowerUpper'?'Upper - ':'')+'Sample 3'+(places>1?' - Place 2':''));
  assert.match(c.inspectionSampleQuantityLabel(plan),/Sample size 3 pieces/);
 }
 const standard={partNum:'70305',characteristicName:'Jaw Height',characteristicType:'Variable',sampleLayout:'Standard',measurementsPerSample:1,samplesPerSection:3,sampleSize:3};
 assert.equal(c.inspectionMeasuringPlaces(standard).length,0);assert.equal(c.measurementSampleLabel(standard,2),'Sample 3');
});
test('70305 existing quantities load without doubling samples or silently opting into new settings',()=>{
 const c=context();
 for(const [name,count,physical,expected] of [['Jaw Width',4,4,2],['Jaw Height',8,4,2],['Overall Visual',1,4,2]]){
  const plan={partNum:'70305',characteristicName:name,characteristicType:name==='Overall Visual'?'Attribute':'Variable',sampleLayout:'FrontBack',sampleSize:count,physicalSampleSize:physical};
  assert.equal(c.setupSamplingFromPlan(plan).samplesPerSection,expected);
  assert.equal(c.setupSamplingFromPlan(plan).measurementsPerSample,name==='Jaw Height'?2:1);
 }
 const attribute={characteristicType:'Attribute',sampleLayout:'LowerUpper',samplesPerSection:3,measurementsPerSample:1,sampleSize:1};
 assert.equal(c.inspectionEntryCount(attribute),2);
});
test('sampling preview updates totals and keeps single-piece labels clear',()=>{
 const total={};const values={'.setup-sample-layout':{value:'Standard'},'.setup-characteristic-type':{value:'Variable'},'.setup-measurements-per-sample':{value:'1'}};
 const phase={classList:{toggle(){}},querySelector:selector=>({'.setup-sampling-total':total,'.setup-phase-sample-size':{value:'1'},'.setup-phase-required':{checked:true}})[selector]};
 const row={querySelector:selector=>values[selector],querySelectorAll:()=>[phase]};
 const c=vm.createContext({});vm.runInContext(extract('updateSetupSamplingPreview'),c);
 c.updateSetupSamplingPreview(row);assert.equal(total.textContent,'1 piece total\n1 reading total');
 values['.setup-sample-layout'].value='FrontBack';c.updateSetupSamplingPreview(row);assert.equal(total.textContent,'1 Front + 1 Back\n2 pieces total\n2 readings total');
 values['.setup-characteristic-type'].value='Attribute';c.updateSetupSamplingPreview(row);assert.equal(total.textContent,'1 Front + 1 Back\n2 pieces total\n2 results total');
 values['.setup-sample-layout'].value='LowerUpper';c.updateSetupSamplingPreview(row);assert.equal(total.textContent,'1 Upper + 1 Lower\n2 pieces total\n2 results total');
});

test('sampling summary distinguishes pieces and readings for multiple measurements per sample',()=>{
 const total={};const samples={value:'3'};const required={checked:true};
 const values={'.setup-sample-layout':{value:'LowerUpper'},'.setup-characteristic-type':{value:'Variable'},'.setup-measurements-per-sample':{value:'2'}};
 const phase={classList:{toggle(){}},querySelector:selector=>({'.setup-sampling-total':total,'.setup-phase-sample-size':samples,'.setup-phase-required':required})[selector]};
 const row={querySelector:selector=>values[selector],querySelectorAll:()=>[phase]};
 const c=vm.createContext({});vm.runInContext(extract('updateSetupSamplingPreview'),c);
 c.updateSetupSamplingPreview(row);assert.equal(total.textContent,'3 Upper + 3 Lower\n6 pieces total\n12 readings total');
 values['.setup-sample-layout'].value='Standard';c.updateSetupSamplingPreview(row);assert.equal(total.textContent,'3 pieces total\n6 readings total');
 values['.setup-characteristic-type'].value='Attribute';c.updateSetupSamplingPreview(row);assert.equal(total.textContent,'3 pieces total\n1 result total');
 required.checked=false;c.updateSetupSamplingPreview(row);assert.equal(total.textContent,'-');
 required.checked=true;samples.value='';c.updateSetupSamplingPreview(row);assert.equal(total.textContent,'-');
 samples.value='1.5';c.updateSetupSamplingPreview(row);assert.equal(total.textContent,'-');
});
