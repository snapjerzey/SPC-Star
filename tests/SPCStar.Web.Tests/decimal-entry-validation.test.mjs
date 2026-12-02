import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
function extract(name) {
  const start = new RegExp(`^(?:async )?function ${name}\\(`, 'm').exec(source)?.index;
  assert.notEqual(start, undefined, name);
  const rest = source.slice(start + 1);
  const end = /\n(?:async )?function /m.exec(rest)?.index;
  return source.slice(start, end === undefined ? source.length : start + 1 + end);
}
function fixture(decimals = 3) {
  const saved = [], messages = [];
  let focused = 0, advanced = 0;
  const plan = { partNum: '61033', characteristicName: 'Semi Shears to Spring Top - Upper', inspectionMethod: 'Comparator / FX207', lsl: .083, usl: .097 };
  const input = { value: '90', dataset: { planIndex: '0', sampleIndex: '5', entryType: 'Variable', entryDecimals: String(decimals) }, focus() { focused++; } };
  const context = vm.createContext({
    MAX_MEASUREMENT_DECIMAL_PLACES: 5,
    state: { selectedPlans: [plan], contexts: [{}] },
    window: { clearTimeout() {} },
    inputHasValue: field => Boolean(field.value.trim()),
    measurementInputExpectedDecimalPlaces: () => decimals,
    sampleLabel: () => plan.characteristicName + ' sample 6',
    applyGagePinInputMapping: () => false,
    updateMeasurementDraft() {},
    showEntryMessage: (text, kind) => messages.push({ text, kind }),
    measurementInputWouldLock: () => false,
    focusNextMeasurementInput: () => advanced++,
    submitMeasurementInput: async field => { saved.push(field.value); return 'submitted'; }
  });
  for (const name of ['isBoxNumberJobDataField', 'isBoxNumberInspectionPlan', 'capMeasurementDecimalPlaces', 'normalizeMeasurementInput', 'measurementInputFormatError', 'submitSingleMeasurementAndAdvance', 'submitPendingMeasurementInputs']) {
    vm.runInContext(extract(name), context);
  }
  return { context, input, saved, messages, plan, focused: () => focused, advanced: () => advanced };
}

test('61033 bare 90 cannot save or advance through Tab/Enter or Submit Inspection', async () => {
  for (const moveNext of [true, false]) {
    const f = fixture();
    assert.equal(await f.context.submitSingleMeasurementAndAdvance(f.input, moveNext), 'error');
    assert.equal(f.input.value, '90');
    assert.deepEqual(f.saved, []);
    assert.equal(f.advanced(), 0);
    assert.equal(f.focused(), 1);
    assert.match(f.messages[0].text, /must include a decimal point/);
  }
  const f = fixture();
  f.context.completionRequiredInputs = () => [f.input];
  assert.equal(await f.context.submitPendingMeasurementInputs(), 'error');
  assert.deepEqual(f.saved, []);
});

test('direct save path also refuses the missing decimal before any request', async () => {
  const f = fixture();
  vm.runInContext(extract('submitMeasurementInput'), f.context);
  f.context.waitForPendingLockClear = () => assert.fail('Validation must happen before awaiting or saving');
  await assert.rejects(f.context.submitMeasurementInput(f.input), /must include a decimal point/);
  assert.equal(f.input.dataset.submitting, undefined);
});

test('decimal input is literal and the existing starter still works', async () => {
  for (const value of ['.090', '0.090', '.09', '0.09', '0.000', '-0.090', '+.090', '0,090']) {
    const f = fixture(); f.input.value = value;
    assert.equal(await f.context.submitSingleMeasurementAndAdvance(f.input, false), 'submitted', value);
    assert.deepEqual(f.saved, [value.replace(',', '.')]);
  }
});

test('manual input never receives an implied decimal or device-token extraction', async () => {
  for (const value of ['90', '0', '9e-2', 'CH1 0.090', '0.090 mm', '0.09 90', '0.09090junk', '0.090.1', '90.']) {
    const f = fixture(); f.input.value = value; f.plan.inspectionMethod = 'Indicator / FX33';
    assert.equal(await f.context.submitSingleMeasurementAndAdvance(f.input, true), 'error', value);
    assert.deepEqual(f.saved, []);
    assert.equal(f.input.value, value);
    assert.equal(f.advanced(), 0);
  }
});

test('whole-number checks and attributes remain valid without a decimal point', async () => {
  for (const name of ['Shear Force', 'Jaw With Contact Angle', 'Box #', 'Serial Number / Box Number']) {
    const f = fixture(0); f.plan.characteristicName = name;
    assert.equal(await f.context.submitSingleMeasurementAndAdvance(f.input, false), 'submitted', name);
    assert.deepEqual(f.saved, ['90']);
  }
  const f = fixture(); f.input.dataset.entryType = 'Attribute'; f.input.value = '1';
  assert.equal(await f.context.submitSingleMeasurementAndAdvance(f.input, false), 'submitted');
});

test('pin mapping and explicit device parsing remain separate from literal manual input', async () => {
  const f = fixture();
  f.context.applyGagePinInputMapping = field => { field.value = '0.090'; return true; };
  f.input.value = '3';
  assert.equal(await f.context.submitSingleMeasurementAndAdvance(f.input, false), 'submitted');
  assert.deepEqual(f.saved, ['0.090']);
  f.context.isFx33IndicatorDimPlan = () => true;
  f.context.firstFiniteValue = (...values) => values.find(v => v !== null && v !== undefined);
  vm.runInContext(extract('normalizeIndicatorToken'), f.context);
  vm.runInContext(extract('parseDeviceMeasurement'), f.context);
  assert.equal(f.context.parseDeviceMeasurement('CH1 650', { nominal: .065 }), '0.0650');
  assert.equal(f.context.parseDeviceMeasurement('CH1 +0.090 mm', {}), '0.090');
});
