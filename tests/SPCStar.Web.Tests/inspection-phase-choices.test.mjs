import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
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
    fillSelect: (select, rows, valueOf) => { select.options = Array.from(rows, valueOf); } });
  for (const name of ['operationKeyFor', 'normalizeInspectionPhase', 'refreshInspectionPhaseChoices']) {
    const start = source.indexOf(`function ${name}(`);
    vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), c);
  }
  return { c, fields };
}

test('only selected part/operation phases appear, deduplicated and in process order', () => {
  const { c, fields } = fixture();
  c.refreshInspectionPhaseChoices();
  assert.deepEqual(fields.inspectionPhase.options, ['Setup', 'Startup', 'In Process', 'Coil Change']);
  assert.equal(fields.inspectionPhase.value, 'Setup');
  fields.operationCode.value = 'Finish|20';
  c.refreshInspectionPhaseChoices({ preserve: false });
  assert.deepEqual(fields.inspectionPhase.options, ['Startup', 'End of Spool']);
  assert.equal(fields.inspectionPhase.value, 'Startup');
  fields.partNum.value = 'p2'; fields.operationCode.value = 'Drill|10';
  c.refreshInspectionPhaseChoices();
  assert.deepEqual(fields.inspectionPhase.options, ['Spool']);
});

test('valid saved phase is restored, unavailable phase falls back, empty context is disabled', () => {
  const { c, fields } = fixture();
  c.refreshInspectionPhaseChoices({ preferredPhase: 'coilchange' });
  assert.equal(fields.inspectionPhase.value, 'Coil Change');
  c.refreshInspectionPhaseChoices();
  assert.equal(fields.inspectionPhase.value, 'Coil Change');
  c.refreshInspectionPhaseChoices({ preferredPhase: 'Spool' });
  assert.equal(fields.inspectionPhase.value, 'Setup');
  fields.operationCode.value = '';
  c.refreshInspectionPhaseChoices();
  assert.equal(fields.inspectionPhase.value, '');
  assert.equal(fields.inspectionPhase.disabled, true);
});

test('part/operation refresh and saved-context restoration refresh available phases', () => {
  const operations = source.slice(source.indexOf('function refreshOperationChoices('), source.indexOf('function displayPlansForPhase('));
  assert.match(operations, /refreshInspectionPhaseChoices\(\{ preserve \}\)/);
  assert.match(source, /refreshInspectionPhaseChoices\(\{ preferredPhase: saved.inspectionPhase \}\)/);
  assert.match(source, /\$\("operationCode"\)\.addEventListener\("change", \(\) => \{\s*refreshInspectionPhaseChoices/);
});
