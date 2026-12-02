import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
test('next inspection uses the server-calculated due counter for that variable, not the last unrelated completion', () => {
  const fast={characteristicName:'Fast',frequencyType:'Quantity',frequencyUnit:'Pieces',frequencyValue:2000};
  const slow={characteristicName:'Slow',frequencyType:'Quantity',frequencyUnit:'Pieces',frequencyValue:4000};
  const c = vm.createContext({state:{selectedPlans:[fast,slow],contexts:[{nextMachineCounterDue:4100},{nextMachineCounterDue:4100}]}});
  for(const name of ['isBoxNumberJobDataField','isBoxNumberInspectionPlan','isFiniteValue','planUsesMachineCounterFrequency','nextMachineCounterDueForPlan']) {
    const start=source.indexOf(`function ${name}(`);
    vm.runInContext(source.slice(start,source.indexOf('\nfunction ',start+1)),c);
  }
  assert.equal(c.nextMachineCounterDueForPlan(fast),4100);
  assert.equal(c.nextMachineCounterDueForPlan(slow),4100);
  assert.equal(c.nextMachineCounterDueForPlan({...slow}),4100);
  assert.equal(c.nextMachineCounterDueForPlan({...slow,operationSeq:20}),null);
  c.state.contexts=[{nextMachineCounterDue:6100},{nextMachineCounterDue:8100}];
  assert.equal(c.nextMachineCounterDueForPlan(fast),6100);
  assert.equal(c.nextMachineCounterDueForPlan(slow),8100);
  c.state.contexts=[];assert.equal(c.nextMachineCounterDueForPlan(fast),null);
});
test('job counter includes other machines, phases and failures, but excludes other jobs and drafts', () => {
  const c = vm.createContext({ state: { contexts: [{minimumMachineCounter: 189000}], jobNotes: [
    {jobNum:'JOB', resourceId:'OTHER', inspectionPhase:'Coil Change', entryType:'PhaseComplete', machineCounter:189000},
    {jobNum:'JOB', entryType:'InspectionFailed', machineCounter:189100},
    {jobNum:'OTHER', entryType:'PhaseComplete', machineCounter:999999},
    {jobNum:'JOB', entryType:'Measurement', machineCounter:999999}
  ] }, $: () => ({value:'JOB'}), counter:'138000', machineCounterValue: () => c.counter });
  for (const name of ['minimumJobMachineCounter','machineCounterBelowJobMinimum','machineCounterComplete']) {
    const start=source.indexOf(`function ${name}(`);
    vm.runInContext(source.slice(start,source.indexOf('\nfunction ',start+1)),c);
  }
  assert.equal(c.minimumJobMachineCounter(),189100);
  assert.equal(c.machineCounterComplete(),false);
  c.counter='189100';
  assert.equal(c.machineCounterComplete(),true);
  c.counter='189101';
  assert.equal(c.machineCounterComplete(),true);
});

test('overdue schedule below the saved job counter stays clear throughout partial typing',()=>{
  const message={textContent:'',classList:{remove(){}}};
  const input={value:''};
  const plan={characteristicName:'Tote #'};
  const c=vm.createContext({$:()=>message,input,
    selectedInspectionSet:()=>({plans:[plan]}),selectedSetNeedsMachineCounter:()=>true,
    nextMachineCounterDue:()=>100002,minimumJobMachineCounter:()=>120000,
    machineCounterValue:()=>input.value,machineCounterBelowJobMinimum:()=>input.value!==''&&Number(input.value)<120000,
    machineCounterComplete:()=>input.value!==''&&Number(input.value)>=120000,
    planRequiresReinspection:()=>false,planIsRequiredForCompletion:()=>true,
    formatInteger:value=>Number(value).toLocaleString('en-US')});
  const start=source.indexOf('function updateMachineCounterDueMessage(');
  vm.runInContext(source.slice(start,source.indexOf('\nfunction ',start+1)),c);
  for(const value of ['','1','10','100','1000','10000','100002']){
    input.value=value;c.updateMachineCounterDueMessage();
    assert.equal(input.value,value,'Due calculation must not alter the typed counter');
    assert.match(message.textContent,/already due \(scheduled at 100,002\)/);
    assert.match(message.textContent,/at least 120,000/);
    assert.doesNotMatch(message.textContent,/Next inspection due at/);
  }
  input.value='120000';c.updateMachineCounterDueMessage();
  assert.equal(input.value,'120000');
  assert.equal(message.textContent,'Inspection entries are due at this Machine Counter.');
});

test('coil-change next due stays at 140000 while the operator types; minimum validation waits for commit',()=>{
  const input={value:''},message={textContent:'',classList:{remove(){}}};
  const c=vm.createContext({state:{machineCounterEditing:true},$:()=>message,
    selectedInspectionSet:()=>({plans:[{}]}),selectedSetNeedsMachineCounter:()=>true,
    nextMachineCounterDue:()=>140000,minimumJobMachineCounter:()=>120000,
    machineCounterValue:()=>input.value,machineCounterBelowJobMinimum:()=>input.value!==''&&Number(input.value)<120000,
    machineCounterComplete:()=>input.value!==''&&Number(input.value)>=120000,
    planRequiresReinspection:()=>false,planIsRequiredForCompletion:()=>Number(input.value)>=140000,
    formatInteger:value=>Number(value).toLocaleString('en-US')});
  const start=source.indexOf('function updateMachineCounterDueMessage(');
  vm.runInContext(source.slice(start,source.indexOf('\nfunction ',start+1)),c);
  for(const value of ['','1','14','140','1400','14000']){
    input.value=value;c.updateMachineCounterDueMessage();
    assert.match(message.textContent,/Next inspection due at Machine Counter 140,000/);
    assert.doesNotMatch(message.textContent,/120,000/);
    assert.equal(input.value,value);
  }
  input.value='100002';c.state.machineCounterEditing=false;c.updateMachineCounterDueMessage();
  assert.match(message.textContent,/cannot be below 120,000/);
  input.value='140000';c.updateMachineCounterDueMessage();
  assert.equal(message.textContent,'Inspection entries are due at this Machine Counter.');
});
