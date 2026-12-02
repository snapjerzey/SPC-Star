import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
function fixture() {
  const document = { activeElement: null };
  const inputs = ['290', '290', '290', '290', '29', ''].map(value => {
    let disabled = false;
    const input = { value, title: '', dataset: { submitted: 'false' } };
    Object.defineProperty(input, 'disabled', { get: () => disabled, set: value => { disabled = value; if (value && document.activeElement === input) document.activeElement = null; } });
    return input;
  });
  const ctx = vm.createContext({ document: { querySelectorAll: () => inputs }, state: { selectedPlans: [{}] },
    below: false, machineCounterBelowJobMinimum: () => ctx.below,
    planIsRequiredForCompletion: () => !ctx.below, planHasStartedEntries: () => inputs.some(i => i.value),
    updateMachineCounterDueMessage: () => {} });
  const start = source.indexOf('function applyMachineCounterDueState(');
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), ctx);
  document.activeElement = inputs[4];
  return { ctx, inputs, document };
}
test('a counter raised by background history refresh cannot disable an in-progress 290 reading or steal focus', () => {
  const { ctx, inputs, document } = fixture();
  ctx.applyMachineCounterDueState();
  ctx.below = true;
  ctx.applyMachineCounterDueState();
  assert.equal(document.activeElement, inputs[4]);
  assert.ok(inputs.every(i => !i.disabled));
  assert.equal(inputs[4].value, '29');
  inputs[4].value = '290';
  ctx.applyMachineCounterDueState();
  assert.equal(inputs[4].value, '290');
  assert.ok(inputs.every(i => !i.disabled));
});
test('counter gating still prevents starting an empty inspection below the latest saved counter', () => {
  const { ctx, inputs } = fixture();
  for (const input of inputs) input.value = '';
  ctx.below = true; ctx.applyMachineCounterDueState();
  assert.ok(inputs.every(i => i.disabled));
});
test('submit stays clickable so an invalid counter can produce a clear error', () => {
  const button = { disabled: false, classList: { toggle() {} } };
  const end = { disabled: false, classList: { toggle() {} } };
  const counter = { disabled: true };
  const ctx = vm.createContext({ state: { inspectionSubmitting: false, activeLock: null },
    $: id => id === 'completeInspectionButton' ? button : id === 'endInspectionButton' ? end : counter,
    completionRequiredInputs: () => [{}], inspectionEntryComplete: () => true,
    machineCounterComplete: () => false, perInspectionJobDataComplete: () => true });
  const start = source.indexOf('function updateInspectionSubmitState(');
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), ctx);
  ctx.updateInspectionSubmitState();
  assert.equal(button.disabled, false);
  assert.equal(counter.disabled, false);
});
