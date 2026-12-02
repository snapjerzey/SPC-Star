import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
const c=vm.createContext({isBoxNumberInspectionPlan:()=>false});
for(const name of ['escapeHtml','normalizedInspectionItemName','inspectionMeasuringPlaces','measurementSampleLabel','inspectionSampleQuantityLabel','inspectionEntryCount','renderInspectionSampleInputs']){
 const start=source.indexOf(`function ${name}(`);
 vm.runInContext(source.slice(start,source.indexOf('\nfunction ',start+1)),c);
}
test('61033 is one variable with six Lower and six Upper readings, each identifying piece and place',()=>{
 const plan={partNum:'61033',characteristicName:'Semi Shears to Spring Top',characteristicType:'Variable',sampleLayout:'LowerUpper',sampleSize:12,physicalSampleSize:6};
 assert.equal(c.inspectionEntryCount(plan),12);
 assert.equal(c.inspectionSampleQuantityLabel(plan),'Sample size 3 pieces per location / 2 places per piece');
 const expected=['Lower','Upper'].flatMap(side=>[1,2,3].flatMap(sample=>[1,2].map(place=>`${side} - Sample ${sample} - Place ${place}`)));
 assert.deepEqual(Array.from({length:12},(_,i)=>c.measurementSampleLabel(plan,i)),expected);
 const html=c.renderInspectionSampleInputs(plan,0,12,'.0',3,'.0',false);
 assert.equal((html.match(/class="sample-side-group"/g)||[]).length,2);
 assert.equal((html.match(/class="sample-piece-group"/g)||[]).length,6);
 assert.match(html,/<legend>Lower<\/legend>/);assert.match(html,/<legend>Upper<\/legend>/);
 assert.equal((html.match(/<input /g)||[]).length,12);
 assert.equal((html.split('<legend>Upper</legend>')[0].match(/<input /g)||[]).length,6);
 assert.doesNotMatch(html,/Front|Back/);
 assert.match(html,/<legend>Sample 3<\/legend>/); assert.match(html,/>Place 2/);
});
