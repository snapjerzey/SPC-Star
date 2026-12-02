import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
function extract(name) {
  const start = source.indexOf(`function ${name}(`);
  return source.slice(start, source.indexOf('\nfunction ', start + 1));
}

test('successful submission clears fields then returns to inspection beginning; rejected/queued submissions do not', async () => {
  for (const outcome of ['success', 'rejected', 'offline']) {
    const calls = [];
    const fields = { jobNum: { value: 'J' }, machineCounter: { value: '5000' } };
    const c = vm.createContext({
      state: {}, $: id => fields[id], machineCounterComplete: () => true,
      perInspectionJobDataComplete: () => true,
      saveCompletedInspection: async () => { calls.push('save'); if (outcome !== 'success') throw new Error(outcome); },
      isLikelyConnectionError: () => outcome === 'offline', readableError: e => e.message,
      queuePendingCompletion: () => calls.push('queued'), buildCompletionPayload: () => ({}),
      invalidatePhaseGateHistory() {}, recordCompletedMachineCounterBaseline() {}, machineCounterValue: () => '5000',
      saveCurrentWorkContext() {},
      clearMeasurementDraftsForCurrentInspection() {}, clearPerInspectionJobDataInputs() {},
      clearVisibleMeasurementInputs: () => calls.push('clear'), updateInspectionSubmitState() {},
      showEntryMessage: message => calls.push(message),
      returnToInspectionBeginning: () => calls.push('scroll'), loadContext: async () => calls.push('reload')
    });
    const start = source.indexOf('async function resetCompletedInspectionEntry(');
    vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), c);
    await c.resetCompletedInspectionEntry();
    assert.equal(calls.includes('scroll'), outcome === 'success');
    if (outcome === 'success') {
      assert.ok(calls.indexOf('save') < calls.indexOf('clear'));
      assert.ok(calls.indexOf('clear') < calls.indexOf('scroll'));
      assert.equal(fields.machineCounter.value, '');
    }
    if (outcome === 'rejected') assert.equal(calls.includes('clear'), false);
  }
});

test('return targets the Inspection Items panel and focuses Machine Counter without a competing focus scroll', () => {
  const calls = [];
  const c = vm.createContext({ $: id => ({
    focus: options => calls.push({ id, action: 'focus', ...options }),
    scrollIntoView: options => calls.push({ id, action: 'scroll', ...options })
  }) });
  vm.runInContext(extract('returnToInspectionBeginning'), c);
  c.returnToInspectionBeginning();
  assert.deepEqual(calls, [
    { id: 'machineCounter', action: 'focus', preventScroll: true },
    { id: 'measurementPanel', action: 'scroll', behavior: 'smooth', block: 'start' }
  ]);
});
