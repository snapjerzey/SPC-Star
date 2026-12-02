import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
const c=vm.createContext({isBoxNumberInspectionPlan:()=>false,isCuttingEdgeNeedleBlankL3:()=>false});
for(const name of ['escapeHtml','normalizedInspectionItemName','inspectionMeasuringPlaces','measurementSampleLabel',
 'inspectionSampleQuantityLabel','inspectionEntryCount','renderInspectionSampleInputs']){
 const start=source.indexOf(`function ${name}(`);
 vm.runInContext(source.slice(start,source.indexOf('\nfunction ',start+1)),c);
}
const plan=(partNum,characteristicName,sampleSize,extra={})=>({partNum,characteristicName,sampleSize,
 characteristicType:'Variable',...extra});
const render=p=>c.renderInspectionSampleInputs(p,0,c.inspectionEntryCount(p),'.0',3,'.0',false);
test('all multi-measurement samples use the shared fieldset and responsive input styles',()=>{
 const css=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/styles.css',import.meta.url),'utf8');
 assert.match(css,/\.sample-piece-group\s*\{[^}]*min-width: 0;[^}]*border: 1px solid #cbd5e1;/);
 assert.match(css,/\.sample-piece-group legend\s*\{[^}]*font-size: 14px;/);
 assert.match(css,/\.sample-piece-inputs\s*\{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
 assert.match(css,/\.sample-piece-layout\s*\{[^}]*minmax\(min\(100%, 220px\), 1fr\)/);
});
function check(p,pieces,label,locations){
 const before=JSON.stringify(p),html=render(p);
 assert.equal(c.inspectionSampleQuantityLabel(p),label);
 assert.equal((html.match(/class="sample-piece-group"/g)||[]).length,pieces);
 assert.equal((html.match(/<input /g)||[]).length,p.sampleSize);
 assert.deepEqual([...html.matchAll(/data-sample-index="(\d+)"/g)].map(m=>Number(m[1])),Array.from({length:p.sampleSize},(_,i)=>i));
 for(const location of locations)assert.equal((html.match(new RegExp(`>${location}`,'g'))||[]).length,pieces);
 assert.equal(JSON.stringify(p),before);
}
test('70123 shows one piece with two places, not two samples',()=>{
 for(const name of ['Contact Centered On Arm','Terminal Legs Bend']){
  for(const inspectionPhase of ['Setup','Startup','In Process','Coil Change']){
   check(plan('70123',name,2,{inspectionPhase}),1,'Sample size 1 piece / 2 places per piece',['Place 1','Place 2']);
   assert.equal(c.measurementSampleLabel(plan('70123',name,2),1),'Sample 1 - Place 2');
  }
 }
});
test('70306 groups two weld nubs under each of three pieces in every configured phase',()=>{
 for(const inspectionPhase of ['Setup','Startup','In Process','Coil Change'])
  check(plan('70306','Weld Nub Dia. (2X)',6,{inspectionPhase}),3,'Sample size 3 pieces / 2 nubs per piece',['Weld nub 1','Weld nub 2']);
});
test('Jaw Height keeps Front and Back and groups both places within each physical sample',()=>{
 for(const part of ['70305','70307','70310']){
  for(const phase of ['Setup','Startup','In Process']){
   const size=phase==='In Process'?8:4;
   const p=plan(part,'Jaw Height',size,{inspectionPhase:phase,sampleLayout:'FrontBack',physicalSampleSize:size/2});
   check(p,size/2,`Sample size 2 pieces ${phase==='In Process'?'per side':'total'} / 2 places per piece`,['Place 1','Place 2']);
   const html=render(p);
   assert.equal((html.match(/class="sample-side-group"/g)||[]).length,2);
   assert.match(html,/<legend>Front<\/legend>/);assert.match(html,/<legend>Back<\/legend>/);
  }
 }
});
test('all 15 Cutting Edge L3 parts show three Setup pieces or one End of Spool piece, each Left and Right',()=>{
 for(const part of ['61046','61047','61048','61049','61050','61051','61052','61053','61358','61360','61366','61368','61370','61372','61374']){
  for(const phase of ['Setup','End of Spool']){
   const pieces=phase==='Setup'?3:1;
   check(plan(part,'Polished L3',pieces*2,{inspectionPhase:phase,productGroup:'Ethicon Cutting Edge - Needles'}),
    pieces,`Sample size ${pieces} ${pieces===1?'piece':'pieces'} / 2 sides per piece`,['Left','Right']);
  }
 }
});
test('unrelated parts, names, counts and attributes are not given invented measuring places',()=>{
 for(const p of [plan('70122','Contact Centered On Arm',2),plan('70123','Other dimension',2),
  plan('70306','Weld Nub Height',6),plan('70123','Contact Centered On Arm',3),
  plan('71096','Polished L3',6,{productGroup:'Ethicon Cutting Edge - Drilled'}),
  plan('61046','Polished L4',6,{productGroup:'Ethicon Cutting Edge - Needles'}),
  plan('61046','Polished L30',6,{productGroup:'Ethicon Cutting Edge - Needles'}),
  plan('70123','Contact Centered On Arm',2,{characteristicType:'Attribute'})]){
  assert.equal(c.inspectionMeasuringPlaces(p).length,0);
  assert.doesNotMatch(render(p),/sample-piece-group/);
 }
});
