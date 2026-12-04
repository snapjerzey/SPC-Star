import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
function extract(name) {
  const start = new RegExp(`^(?:async )?function ${name}\\(`, 'm').exec(source).index;
  const end = /\n(?:async )?function /m.exec(source.slice(start + 1));
  return source.slice(start, end ? start + 1 + end.index : source.length);
}
function fixture(phases, phase, completed = [], materialSaved = false) {
  const fields = new Map(), calls = [];
  const plan = { partNum: 'TEST-PART', processCode: 'TEST-PROCESS', operationSeq: 10 };
  const set = { ...plan, activePhase: phase, plans: [{}] };
  const history = completed.map(inspectionPhase => ({ ...plan, entryType: 'PhaseComplete', inspectionPhase }));
  const field = id => {
    if (!fields.has(id)) fields.set(id, { value: id === 'jobNum' ? 'TEST-JOB' : id === 'partNum' ? plan.partNum : id === 'operationCode' ? 'operation' : phase,
      classList: { remove() { calls.push('show ' + id); } }, focus() {}, textContent: '' });
    return fields.get(id);
  };
  const context = vm.createContext({
    state: { snapshot: { inspectionPlans: phases.map(inspectionPhase => ({ ...plan, inspectionPhase })),
      partMaterialFields: [{ partNum: plan.partNum, isRequired: true, materialName: 'Test material', materialPartNum: 'TEST-MATERIAL' }] },
      phaseGateHistoryCache: new Map(), materialIssueBlocked: true },
    $: field, selectedValues: () => ({ jobNum: 'TEST-JOB', resourceId: 'TEST-MACHINE', set }),
    selectedInspectionSet: () => set, workJobPartMismatchMessage: () => '',
    api: async path => { if(path.endsWith('/load'))return {jobNum:'TEST-JOB',partNum:plan.partNum}; calls.push('history'); return history; },
    latestMaterialIssue: () => materialSaved ? { newLotNum: 'TEST-LOT' } : null,
    renderEmptyContext: message => calls.push(message),
    renderConfiguredMaterialFields: () => calls.push('material fields'),
    document: { querySelector: () => null }, saveCurrentWorkContext() {},
    renderContext: () => calls.push('loaded'), loadVariableContexts: async () => [],
    activeLockFromContexts: () => null, renderLock() {}, renderVariables() {}, renderMeanSummary() {}, renderTrendChoices() {}, loadTrend() {}
  });
  for (const name of ['rememberJobPart', 'updateJobPartLock', 'operationKeyFor', 'operationLabelFor', 'normalizeInspectionPhase', 'requiredPhasesForOperation',
    'phaseCompletionExists', 'jobHistoryForPhaseGate', 'requiredPhaseGate', 'requiredMaterialIssueGate', 'loadContext']) {
    vm.runInContext(extract(name), context);
  }
  return { context, calls, history };
}
test('Startup and In Process prerequisites are checked before rendering any required lots', async () => {
  for (const [phases, phase, completed, required] of [
    [['Setup', 'Startup', 'In Process'], 'Startup', [], 'Setup'],
    [['Setup', 'Startup', 'In Process'], 'In Process', [], 'Setup'],
    [['Setup', 'Startup', 'In Process'], 'In Process', ['Setup'], 'Startup'],
    [['Startup', 'In Process'], 'In Process', [], 'Startup'],
    [['Setup', 'In Process'], 'In Process', [], 'Setup']
  ]) {
    const f = fixture(phases, phase, completed);
    await f.context.loadContext();
    assert.equal(f.calls.filter(x => x === 'history').length, 1);
    assert(f.calls.some(x => x.startsWith(required + ' is required before ' + phase)), f.calls.join('\n'));
    assert(!f.calls.includes('material fields'));
    assert(!f.calls.includes('show materialPanel'));
    assert.equal(f.context.state.materialIssueBlocked, false);
    assert.equal(f.context.state.selectedPlans.length, 0);
  }
});
test('allowed phases still require their initial material lots', async () => {
  for (const [phases, phase, completed] of [
    [['Setup', 'Startup', 'In Process'], 'Setup', []],
    [['Setup', 'Startup', 'In Process'], 'Startup', ['Setup']],
    [['Setup', 'Startup', 'In Process'], 'In Process', ['Setup', 'Startup']],
    [['Startup', 'In Process'], 'Startup', []],
    [['Setup', 'In Process'], 'In Process', ['Setup']],
    [['In Process'], 'In Process', []],
    [['Setup', 'Coil Change'], 'Coil Change', []],
    [['Setup', 'Spool'], 'Spool', []],
    [['Setup', 'End of Spool'], 'End of Spool', []]
  ]) {
    const f = fixture(phases, phase, completed);
    await f.context.loadContext();
    assert(f.calls.some(x => x.startsWith('Save the material issue at job start')), f.calls.join('\n'));
    assert(f.calls.includes('material fields'));
    assert.equal(f.context.state.materialIssueBlocked, true);
  }
});
test('completed prerequisites plus saved lots load the selected inspection unchanged', async () => {
  const f = fixture(['Setup', 'Startup', 'In Process'], 'In Process', ['Setup', 'Startup'], true);
  await f.context.loadContext();
  assert(f.calls.includes('loaded'));
  assert(!f.calls.includes('material fields'));
  assert.equal(f.context.state.materialIssueBlocked, false);
});
test('another part or operation completion cannot bypass the early phase check', async () => {
  for (const mismatch of [{ partNum: 'OTHER-PART' }, { operationSeq: 20 }, { processCode: 'OTHER-PROCESS' }, { entryType: 'PhaseFailed' }]) {
    const f = fixture(['Setup', 'Startup'], 'Startup', ['Setup']);
    Object.assign(f.history[0], mismatch);
    await f.context.loadContext();
    assert(f.calls.some(x => x.startsWith('Setup is required before Startup')));
    assert(!f.calls.includes('material fields'));
  }
});

test('verified saved lots clear the previous missing-material warning', async () => {
  const f = fixture(['In Process'], 'In Process', [], true);
  const message = f.context.$('entryMessage');
  message.textContent = 'Save the material issue at job start before beginning the inspection. Missing material lot: Bimetal (51507).';
  message.className = 'message error';
  await f.context.loadContext();
  assert(f.calls.includes('loaded'));
  assert.equal(message.textContent, '');
  assert.equal(message.className, 'message');
});

test('loading with saved lots does not clear an unrelated inspection error', async () => {
  const f = fixture(['In Process'], 'In Process', [], true);
  const message = f.context.$('entryMessage');
  message.textContent = 'Measurement rejected. Invalid decimal entry.';
  message.className = 'message error';
  await f.context.loadContext();
  assert.equal(message.textContent, 'Measurement rejected. Invalid decimal entry.');
  assert.equal(message.className, 'message error');
});
