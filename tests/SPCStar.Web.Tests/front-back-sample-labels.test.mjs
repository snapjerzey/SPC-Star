import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const context = vm.createContext({});
for (const name of ['normalizedInspectionItemName', 'isCuttingEdgeNeedleBlankL3', 'measurementSampleLabel']) {
  const start = source.indexOf(`function ${name}(`);
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
}
function labels(partNum, characteristicName, inspectionPhase, sampleSize, extra = {}) {
  const plan = { partNum, characteristicName, inspectionPhase, sampleSize, characteristicType: 'Variable', ...extra };
  const before = JSON.stringify(plan);
  const result = Array.from({ length: sampleSize }, (_, index) => context.measurementSampleLabel(plan, index));
  assert.equal(JSON.stringify(plan), before, 'Labeling must not change configuration');
  return result;
}

test('Schneider two-piece Setup and Startup distinguish Front and Back on every applicable numeric check', () => {
  for (const part of ['70305', '70307', '70310']) {
    for (const phase of ['Setup', 'Startup']) {
      for (const name of ['Jaw Width', 'Jaw Length', 'Jaw Leg Width', 'Jaw Tab Width', 'Jaw Tab Center', 'Jaw Tab Angle',
        'Contact Diameter After Welding', 'Jaw Length With Contact', 'Jaw With Contact Thickness', 'Side Contact Location',
        'Jaw With Contact Angle', 'Bottom Contact Location', 'Brazed Contact To Jaw Shear Force']) {
        assert.deepEqual(labels(part, name, phase, 2), ['Front - Sample 1', 'Back - Sample 1']);
      }
    }
  }
});

test('In Process labels identify two samples per side and three per side for shear', () => {
  for (const part of ['70305', '70307', '70310']) {
    assert.deepEqual(labels(part, 'Jaw Width', 'In Process', 4),
      ['Front - Sample 1', 'Front - Sample 2', 'Back - Sample 1', 'Back - Sample 2']);
  }
  for (const part of ['70305', '70310']) {
    assert.deepEqual(labels(part, 'Brazed Contact To Jaw Shear Force', 'In Process', 6),
      ['Front - Sample 1', 'Front - Sample 2', 'Front - Sample 3', 'Back - Sample 1', 'Back - Sample 2', 'Back - Sample 3']);
  }
});

test('Jaw Height identifies the side, physical sample and both measuring places', () => {
  for (const part of ['70305', '70307', '70310']) {
    for (const phase of ['Setup', 'Startup', 'In Process']) {
      const samples = phase === 'In Process' ? 2 : 1;
      const expected = ['Front', 'Back'].flatMap(side => Array.from({ length: samples }, (_, i) =>
        [`${side} - Sample ${i + 1} - Place 1`, `${side} - Sample ${i + 1} - Place 2`]).flat());
      assert.deepEqual(labels(part, 'Jaw Height', phase, samples * 4), expected);
    }
  }
});

test('material, identifiers, attributes, unrelated phases and unexpected sample counts are not assigned invented sides', () => {
  for (const name of ['Material Thickness', 'Box #', 'Other Measurement']) {
    assert.deepEqual(labels('70305', name, 'Setup', 2), ['Sample 1', 'Sample 2']);
  }
  for (const [part, phase, size, extra] of [['70306', 'In Process', 4, {}], ['70305', 'Coil Change', 4, {}],
    ['70310', 'In Process', 3, {}], ['70307', 'Setup', 2, { characteristicType: 'Attribute' }]]) {
    assert.deepEqual(labels(part, 'Jaw Width', phase, size, extra), Array.from({ length: size }, (_, i) => `Sample ${i + 1}`));
  }
  assert.deepEqual(labels('61046', 'Tab Dim - Front', 'Setup', 1), ['Sample 1']);
  assert.deepEqual(labels('70122', 'Contact Location - A - Front / Back', 'In Process', 1), ['Sample 1']);
});

test('saved position is displayed in ledger details without guessing missing positions', () => {
  const rows = [];
  const renderer = vm.createContext({
    document: { createElement: () => ({ dataset: {}, querySelector: () => null }) },
    canEditInspectionHistory: () => false, formatDateTime: String, reviewMeasurementValueControl: () => '0.600'
  });
  for (const name of ['escapeHtml', 'renderReviewMeasurementDetail']) {
    const start = source.indexOf(`function ${name}(`);
    vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), renderer);
  }
  const reading = { characteristicName: 'Jaw Height', inspectionPhase: 'Setup', sampleLabel: 'Back - Sample 1 - Place 2' };
  renderer.renderReviewMeasurementDetail({ appendChild: row => rows.push(row) }, 'inspection', reading);
  assert.match(rows[0].innerHTML, /<small>Back - Sample 1 - Place 2<\/small>/);
  renderer.renderReviewMeasurementDetail({ appendChild: row => rows.push(row) }, 'inspection', { ...reading, sampleLabel: 'Position not recorded' });
  assert.match(rows[1].innerHTML, /Position not recorded/);
  assert.doesNotMatch(rows[1].innerHTML, /Front -|Back -/);
  renderer.renderReviewMeasurementDetail({ appendChild: row => rows.push(row) }, 'inspection', { ...reading, sampleLabel: '<unsafe>' });
  assert.match(rows[2].innerHTML, /&lt;unsafe&gt;/);
  const start = source.indexOf('async function submitMeasurementInput(');
  const end = source.indexOf('\nfunction measurementInputWouldLock(', start);
  assert.match(source.slice(start, end), /sampleIndex:\s*Number\(input\.dataset\.sampleIndex\)/);
});

test('one combined variable assigns each reading to the correct Front or Back section', () => {
  for (const part of ['70305', '70307', '70310']) {
    assert.deepEqual(labels(part, 'Jaw Width', 'Setup', 2, { sampleLayout: 'FrontBack' }), ['Front - Sample 1', 'Back - Sample 1']);
    assert.deepEqual(labels(part, 'Jaw Height', 'In Process', 8, { sampleLayout: 'FrontBack' }),
      ['Front', 'Back'].flatMap(side => [1, 2].flatMap(sample => [1, 2].map(place => `${side} - Sample ${sample} - Place ${place}`))));
  }
});
