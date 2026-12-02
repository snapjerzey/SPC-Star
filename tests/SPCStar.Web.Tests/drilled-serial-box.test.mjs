import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js',import.meta.url),'utf8');
function fixture(counter){
 const serial={characteristicName:'Serial Number / Box Number',productGroup:'Ethicon Taperpoint - Drilled',frequencyType:'Event'};
 const fast={characteristicName:'L30',frequencyType:'Quantity',frequencyUnit:'Pieces'},slow={characteristicName:'Hole Depth',frequencyType:'Quantity',frequencyUnit:'Pieces'};
 const c=vm.createContext({state:{selectedPlans:[fast,slow,serial],contexts:[{nextMachineCounterDue:5000},{nextMachineCounterDue:10000},{}]},machineCounterBelowJobMinimum:()=>false,machineCounterComplete:()=>true,machineCounterValue:()=>counter,planRequiresReinspection:()=>false});
 for(const name of ['normalizedInspectionItemName','isDrilledSerialInspectionPlan','planUsesMachineCounterFrequency','isFiniteValue','nextMachineCounterDueForPlan','nextMachineCounterDue','planIsDueAtCurrentMachineCounter','planIsRequiredForCompletion','formatFrequency','isBoxNumberJobDataField','isBoxNumberInspectionPlan']){const start=source.indexOf(`function ${name}(`);vm.runInContext(source.slice(start,source.indexOf('\nfunction ',start+1)),c);}
 return {c,serial,fast,slow};
}
test('standalone drilled box number follows either inspection group without creating an earlier due count',()=>{
 for(const [counter,due]of [[1,false],[4999,false],[5000,true],[10000,true]]){const {c,serial}=fixture(counter);assert.equal(c.planIsRequiredForCompletion(serial),due);assert.equal(c.nextMachineCounterDue(c.state.selectedPlans),5000);assert.equal(c.nextMachineCounterDueForPlan(serial),null);assert.equal(c.formatFrequency(serial),'Each inspection');assert.equal(c.isBoxNumberInspectionPlan(serial),true);}
 const {c,serial}=fixture(10000);c.state.contexts[0].nextMachineCounterDue=15000;assert.equal(c.planIsRequiredForCompletion(serial),true);
});
