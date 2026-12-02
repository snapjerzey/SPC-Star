import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
function extract(name, async = false) {
  const start = source.indexOf(`${async ? 'async ' : ''}function ${name}(`);
  const tail = source.slice(start);
  const end = tail.slice(1).search(/\n(?:async )?function /);
  return end < 0 ? tail : tail.slice(0, end + 1);
}

test('incomplete inspection can be clicked and shows missing samples without completing or resetting', async () => {
  const messages = [], inputs = [{ value: '.470', dataset: { submitted: 'true', lastSubmittedValue: '.470' } },
    { value: '', dataset: { submitted: 'false' } }];
  let completed = false;
  const button = { classList: { toggle() {} } }, counter = {};
  const c = vm.createContext({ state: { inspectionSubmitting: false },
    $: id => id === 'machineCounter' ? counter : button,
    completionRequiredInputs: () => inputs, machineCounterComplete: () => true,
    withInspectionSubmitFeedback: async action => action(), submitPendingMeasurementInputs: async () => 'submitted',
    showEntryMessage: (message, kind) => messages.push({ message, kind }),
    sampleLabel: input => input === inputs[1] ? 'Jaw Width Back Sample 1' : 'Jaw Width Front Sample 1',
    resetCompletedInspectionEntry: async () => { completed = true; }
  });
  for (const name of ['inspectionEntryComplete', 'missingInspectionSamplesMessage', 'updateInspectionSubmitState']) vm.runInContext(extract(name), c);
  vm.runInContext(extract('submitMeasurement', true), c);
  c.updateInspectionSubmitState();
  assert.equal(button.disabled, false);
  await c.submitMeasurement({ preventDefault() {} });
  assert.equal(completed, false);
  assert.match(messages[0].message, /Complete and save: Jaw Width Back Sample 1/);
  assert.equal(messages[0].kind, 'error');
  assert.equal(inputs[0].value, '.470');
});

test('invalid counter reports an error before saving pending readings or completing', async () => {
  let message;
  const c = vm.createContext({ state: {}, machineCounterComplete: () => false,
    withInspectionSubmitFeedback: async action => action(), showEntryMessage: text => { message = text; },
    submitPendingMeasurementInputs: () => assert.fail('Invalid counter must block submission') });
  vm.runInContext(extract('submitMeasurement', true), c);
  await c.submitMeasurement({ preventDefault() {} });
  assert.match(message, /valid Machine Counter/);
});

test('native form validation cannot swallow Submit before the application shows its error', () => {
  const html = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/index.html', import.meta.url), 'utf8');
  assert.match(html, /<form id="measurementForm"[^>]* novalidate>/);
});
