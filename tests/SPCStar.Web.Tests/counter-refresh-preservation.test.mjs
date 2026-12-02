import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
function extract(name, async = false) {
  const start = source.indexOf(`${async ? 'async ' : ''}function ${name}(`);
  const tail = source.slice(start), end = tail.slice(1).search(/\n(?:async )?function /);
  return end < 0 ? tail : tail.slice(0, end + 1);
}
function fixture() {
  const storage = new Map();
  const fields = Object.fromEntries(Object.entries({ jobNum: 'J1', resourceId: 'M1', partNum: 'P1',
    operationCode: 'OP|10', inspectionPhase: 'In Process', machineCounter: '100555004' }).map(([id, value]) => [id, { value }]));
  fields.operationCode.options = [{ value: 'OP|10' }];
  const calls = [];
  const c = vm.createContext({ WORK_CONTEXT_STORAGE_KEY: 'context', state: { user: { userName: 'operator1' } },
    $: id => fields[id], window: { localStorage: { setItem: (k, v) => storage.set(k, v),
      getItem: k => storage.get(k), removeItem: k => storage.delete(k) } },
    refreshWorkJobPartChoices() {}, refreshMachineDropdowns() {}, refreshOperationChoices() {}, refreshInspectionPhaseChoices() {},
    machinesForSelectedPart: () => [{ resourceId: 'M1' }], loadContext: async () => calls.push(fields.machineCounter.value),
    normalizeMachineCounterInput() {}, applyMachineCounterDueState() {}, refreshDueStatusBadges() {}, updateInspectionSubmitState() {}
  });
  for (const name of ['saveCurrentWorkContext', 'readSavedWorkContext', 'clearSavedWorkContext', 'commitMachineCounterEntry'])
    vm.runInContext(extract(name), c);
  vm.runInContext(extract('restoreWorkContext', true), c);
  return { c, fields, storage, calls };
}

test('counter is saved as it is typed and restored before the inspection reload validates it', async () => {
  const { c, fields, calls } = fixture();
  c.commitMachineCounterEntry({ type: 'input' });
  fields.machineCounter.value = '';
  await c.restoreWorkContext();
  assert.equal(fields.machineCounter.value, '100555004');
  assert.deepEqual(calls, ['100555004']);
});

test('cleared counter is persisted and cannot reappear after finishing the inspection', async () => {
  const { c, fields, storage } = fixture();
  c.saveCurrentWorkContext();
  fields.machineCounter.value = '';
  c.saveCurrentWorkContext();
  assert.equal(JSON.parse(storage.get('context')).machineCounter, '');
  await c.restoreWorkContext();
  assert.equal(fields.machineCounter.value, '');
});

test('another user, changed phase, removed machine and malformed counters are not restored', async () => {
  for (const scenario of ['user', 'phase', 'machine', 'invalid', 'unsafe']) {
    const { c, fields, storage } = fixture();
    c.saveCurrentWorkContext(); fields.machineCounter.value = '';
    if (scenario === 'user') c.state.user.userName = 'another';
    if (scenario === 'phase') c.refreshInspectionPhaseChoices = () => { fields.inspectionPhase.value = 'Setup'; };
    if (scenario === 'machine') c.machinesForSelectedPart = () => [];
    if (scenario === 'invalid' || scenario === 'unsafe') {
      const saved = JSON.parse(storage.get('context'));
      saved.machineCounter = scenario === 'invalid' ? '12.5' : '99999999999999999';
      storage.set('context', JSON.stringify(saved));
    }
    await c.restoreWorkContext();
    assert.equal(fields.machineCounter.value, '', scenario);
  }
});

test('successful, queued and failed inspection resets persist the blank counter; context changes clear storage', () => {
  assert.match(source, /\$\("machineCounter"\)\.value = "";\s*saveCurrentWorkContext\(\);\s*updateInspectionSubmitState/);
  assert.match(source, /\$\("machineCounter"\)\.value = "";\s*saveCurrentWorkContext\(\);\s*await loadContext/);
  assert.match(extract('clearSelectedWorkContext'), /clearSavedWorkContext\(\)/);
});
