import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
function extract(name) {
  const start = source.indexOf(`function ${name}(`);
  const next = /\n(?:async )?function /.exec(source.slice(start + 1));
  return (source.slice(start - 6, start) === 'async ' ? 'async ' : '') +
    source.slice(start, next ? start + 1 + next.index : source.length);
}
function fixture() {
  const fields = { partNum: { value: 'P1' }, operationCode: { value: 'Drill|10' }, inspectionPhase: { value: '' } };
  const plans = [
    ...['In Process', 'Startup', 'Setup', 'Coil Change', 'Setup'].map(inspectionPhase =>
      ({ partNum: 'P1', processCode: 'Drill', operationSeq: 10, inspectionPhase })),
    ...['Startup', 'End of Spool'].map(inspectionPhase =>
      ({ partNum: 'P1', processCode: 'Finish', operationSeq: 20, inspectionPhase })),
    { partNum: 'P2', processCode: 'Drill', operationSeq: 10, inspectionPhase: 'Spool' }
  ];
  const c = vm.createContext({ state: { snapshot: { inspectionPlans: plans } }, $: id => fields[id],
    fillSelect: (select, rows, valueOf, labelOf) => {
      select.options = Array.from(rows, valueOf);
      select.labels = Array.from(rows, labelOf);
    } });
  for (const name of ['operationKeyFor', 'normalizeInspectionPhase', 'refreshInspectionPhaseChoices']) {
    vm.runInContext(extract(name), c);
  }
  return { c, fields };
}

test('only selected part/operation phases appear, deduplicated and in process order', () => {
  const { c, fields } = fixture();
  c.refreshInspectionPhaseChoices();
  assert.deepEqual(fields.inspectionPhase.options, ['', 'Setup', 'Startup', 'In Process', 'Coil Change']);
  assert.equal(fields.inspectionPhase.value, '');
  assert.equal(fields.inspectionPhase.labels[0], 'Select phase');
  fields.operationCode.value = 'Finish|20';
  c.refreshInspectionPhaseChoices({ preserve: false });
  assert.deepEqual(fields.inspectionPhase.options, ['', 'Startup', 'End of Spool']);
  assert.equal(fields.inspectionPhase.value, '');
  fields.partNum.value = 'p2'; fields.operationCode.value = 'Drill|10';
  c.refreshInspectionPhaseChoices();
  assert.deepEqual(fields.inspectionPhase.options, ['', 'Spool']);
  assert.equal(fields.inspectionPhase.value, '');
});

test('valid saved phase is restored, unavailable phase needs a choice, empty context is disabled', () => {
  const { c, fields } = fixture();
  c.refreshInspectionPhaseChoices({ preferredPhase: 'coilchange' });
  assert.equal(fields.inspectionPhase.value, 'Coil Change');
  c.refreshInspectionPhaseChoices();
  assert.equal(fields.inspectionPhase.value, 'Coil Change');
  c.refreshInspectionPhaseChoices({ preferredPhase: 'Spool' });
  assert.equal(fields.inspectionPhase.value, '');
  fields.operationCode.value = '';
  c.refreshInspectionPhaseChoices();
  assert.equal(fields.inspectionPhase.value, '');
  assert.equal(fields.inspectionPhase.disabled, true);
  assert.equal(fields.inspectionPhase.labels[0], 'Select part and operation');
});

test('changing operation resets even a phase shared by both operations until the operator selects it', () => {
  const { c, fields } = fixture();
  let onChange;
  let cleared = 0;
  fields.operationCode.addEventListener = (event, listener) => { assert.equal(event, 'change'); onChange = listener; };
  c.clearSelectedWorkContext = () => { cleared++; };
  const start = source.indexOf('$("operationCode").addEventListener("change",');
  vm.runInContext(source.slice(start, source.indexOf('\n});', start) + 4), c);
  fields.inspectionPhase.value = 'Startup';
  fields.operationCode.value = 'Finish|20';
  onChange();
  assert.equal(cleared, 1);
  assert.equal(fields.inspectionPhase.value, '');
  c.refreshInspectionPhaseChoices();
  assert.equal(fields.inspectionPhase.value, '');
  fields.inspectionPhase.value = 'End of Spool';
  c.refreshInspectionPhaseChoices();
  assert.equal(fields.inspectionPhase.value, 'End of Spool');
});

test('an unselected phase cannot silently resolve to In Process or load an inspection', async () => {
  const { c } = fixture();
  c.inspectionSets = () => { throw new Error('A phase must be chosen first'); };
  vm.runInContext(extract('selectedInspectionSet'), c);
  assert.equal(c.selectedInspectionSet(), null);
  c.state.selectedPlans = ['old'];
  c.state.contexts = ['old'];
  c.selectedValues = () => ({ jobNum: 'ExistingJob', resourceId: 'M1', set: null });
  let message;
  c.renderEmptyContext = text => { message = text; };
  vm.runInContext(extract('loadContext'), c);
  await c.loadContext();
  assert.equal(message, 'Select an inspection phase before loading the inspection.');
  assert.deepEqual(Array.from(c.state.selectedPlans), []);
  assert.deepEqual(Array.from(c.state.contexts), []);
  const html = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/index.html', import.meta.url), 'utf8');
  assert.match(html, /<select id="inspectionPhase" required/);
});

test('part/operation refresh and saved-context restoration refresh available phases', () => {
  const operations = source.slice(source.indexOf('function refreshOperationChoices('), source.indexOf('function displayPlansForPhase('));
  assert.match(operations, /refreshInspectionPhaseChoices\(\{ preserve \}\)/);
  assert.match(source, /refreshInspectionPhaseChoices\(\{ preferredPhase: saved.inspectionPhase \}\)/);
  assert.match(source, /\$\("operationCode"\)\.addEventListener\("change", \(\) => \{\s*refreshInspectionPhaseChoices/);
});
