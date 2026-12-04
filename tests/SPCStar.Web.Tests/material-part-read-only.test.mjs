import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const source=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
function render(fields,user){
 const rows={innerHTML:''};
 const c=vm.createContext({state:{user,snapshot:{partMaterialFields:fields,partJobDataFields:[]}},$:()=>rows,
  currentMaterialLot:()=>null,escapeHtml:x=>String(x),MAX_LOT_NUMBER_LENGTH:20});
 const start=source.indexOf('function renderConfiguredMaterialFields('),end=source.indexOf('\nfunction ',start+1);
 vm.runInContext(source.slice(start,end),c);c.renderConfiguredMaterialFields({partNum:'P',inspectionPhase:'Setup'});
 return rows.innerHTML;
}
test('Assigned material numbers are read only for every role; lot entry remains editable',()=>{
 for(const role of ['Operator','Line Tech','QA','QA - Read only','System Manager']){
  const html=render([{partNum:'P',materialName:'Raw Material',materialPartNum:'RAW-A',isRequired:true}],{roles:[role]});
  assert.match(html,/<input[^>]*class="material-part-input"[^>]*value="RAW-A"[^>]*readonly aria-readonly="true"/);
  const lot=html.match(/<input[^>]*class="material-lot-input"[^>]*>/)?.[0];
  assert.ok(lot);assert.doesNotMatch(lot,/readonly|disabled/);
 }
});
test('An unconfigured part does not get a free-form material part-number row',()=>{
 assert.doesNotMatch(render([],{}),/material-part-input/);
});
