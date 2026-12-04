import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const js=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/index.html',import.meta.url),'utf8');
test('Global capability threshold controls and handlers are removed',()=>{
 assert.doesNotMatch(html,/id="capabilityThresholdForm"|id="capabilityYellowMinimum"|id="capabilityGreenMinimum"/);
 assert.doesNotMatch(js,/function capabilityClass\(|function capabilityThresholds\(|saveCapabilityThresholds|renderCapabilityThresholds/);
});
test('Every calculated capability badge is neutral, never an automatic pass or failure',()=>{
 const c=vm.createContext({escapeHtml:String});
 for(const name of ['formatCapabilityNumber','capabilityBadge']){
  const start=js.indexOf(`function ${name}(`);vm.runInContext(js.slice(start,js.indexOf('\nfunction ',start+1)),c);
 }
 for(const value of [null,-1,0,.7,1,1.33,2,25]){
  const badge=c.capabilityBadge(value,'Pooled within-inspection standard deviation');
  assert.match(badge,/capability-neutral/);assert.doesNotMatch(badge,/capability-good|capability-warn|capability-bad/);
  assert.match(badge,/no capability acceptance requirement/);
 }
});

test('Capability Count shows only the total readings without an included or excluded breakdown',()=>{
 const rendered=[];
 const container={appendChild:item=>rendered.push(item)};
 const c=vm.createContext({document:{createElement:()=>({})},formatStatisticNumber:value=>String(value??'-'),capabilityBadge:value=>String(value??'-')});
 const start=js.indexOf('function renderReviewSummary(');
 const next=/\n(?:async )?function /.exec(js.slice(start+1));
 vm.runInContext(js.slice(start,next?start+1+next.index:js.length),c);
 const rows=[
  {characteristicName:'Jaw Height',count:441,outOfSpecCount:2,outOfSpecExcludedCount:0},
  {characteristicName:'Jaw Length',count:217,outOfSpecCount:1,outOfSpecExcludedCount:3},
  {characteristicName:'Current variable',count:0,outOfSpecCount:0,outOfSpecExcludedCount:0}
 ];
 const before=JSON.stringify(rows);
 c.renderReviewSummary(rows,container,'No data');
 assert.match(container.innerHTML,/<span>Count<\/span>/);
 rows.forEach((row,index)=>{
  assert.ok(rendered[index].innerHTML.trim().endsWith(`<span>${row.count}</span>`));
  assert.doesNotMatch(rendered[index].innerHTML,/out of spec|included|excluded/);
 });
 assert.equal(JSON.stringify(rows),before);
});
