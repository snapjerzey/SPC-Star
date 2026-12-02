import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
const context=vm.createContext({isCuttingEdgeNeedleBlankL3:()=>false});
for(const name of ['escapeHtml','normalizedInspectionItemName','inspectionMeasuringPlaces','measurementSampleLabel','renderInspectionSampleInputs']){
 const start=source.indexOf(`function ${name}(`);
 vm.runInContext(source.slice(start,source.indexOf('\nfunction ',start+1)),context);
}
test('Upper and Lower each group their six readings into three physical samples with two places',()=>{
 for(const side of ['Upper','Lower']){
  for(const inspectionPhase of ['Setup','Startup','In Process']){
   const plan={partNum:'61033',characteristicName:`Semi Shears to Spring Top - ${side}`,
    characteristicType:'Variable',sampleSize:6,inspectionPhase};
   const before=JSON.stringify(plan);
   const html=context.renderInspectionSampleInputs(plan,4,6,'.0',3,'.0',false);
   assert.equal((html.match(/<fieldset/g)||[]).length,3);
   assert.equal((html.match(/<input /g)||[]).length,6);
   for(const sample of [1,2,3]){
    const group=html.split(`<legend>Sample ${sample}</legend>`)[1].split('</fieldset>')[0];
    assert.match(group,/>Place 1/);assert.match(group,/>Place 2/);
    assert.equal((group.match(/<input /g)||[]).length,2);
   }
   assert.deepEqual([...html.matchAll(/data-sample-index="(\d+)"/g)].map(m=>Number(m[1])),[0,1,2,3,4,5]);
   assert.equal(JSON.stringify(plan),before);
  }
 }
});
test('other 61033 dimensions keep their normal layout',()=>{
 const html=context.renderInspectionSampleInputs({partNum:'61033',characteristicName:'Overall Width - Lower',
  characteristicType:'Variable',sampleSize:3},0,3,'.',3,'',false);
 assert.doesNotMatch(html,/sample-piece-group/);
 assert.equal((html.match(/<input /g)||[]).length,3);
});
