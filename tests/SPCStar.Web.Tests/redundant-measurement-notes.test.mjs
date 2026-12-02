import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const context = vm.createContext({ isCuttingEdgeNeedleBlankL3: () => false });
for (const name of ['normalizedInspectionItemName', 'measurementSampleLabel', 'removeRedundantMeasurementInstructions']) {
  const start = source.indexOf(`function ${name}(`);
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
}
const clean = (text, plan = {}) => context.removeRedundantMeasurementInstructions({ characteristicName: 'Measurement', ...plan }, text);
test('all product groups remove only matching displayed limits, including ranges, tolerances and one-sided limits', () => {
  for (const productGroup of ['Schneider', 'Ethicon Cutting Edge - Needles', 'Ethicon Taperpoint - Needles',
    'Ethicon Cutting Edge - Drilled', 'Ethicon Taperpoint - Drilled', 'General Production']) {
    assert.equal(clean('88 - 92 degrees.', { productGroup, lsl: 88, usl: 92 }), '');
    assert.equal(clean('0.0180" +/- .0005', { productGroup, lsl: .0175, usl: .0185 }), '');
    assert.equal(clean('.590 max.', { productGroup, usl: .590 }), '');
    assert.equal(clean('325 lbs minimum.', { productGroup, lsl: 325 }), '');
  }
});
test('Front/Back fields replace duplicated quantities, frequency and reading-order sentences', () => {
  const original = '88 - 92 degrees. In Process: 2 Front and 2 Back pieces per 5,000; readings 1-2 Front, 3-4 Back.';
  for (const partNum of ['70305', '70310']) {
    for (const inspectionPhase of ['Setup', 'Startup', 'In Process']) {
      const plan = { partNum, inspectionPhase, sampleSize: inspectionPhase === 'In Process' ? 4 : 2,
        characteristicName: 'Jaw With Contact Angle', lsl: 88, usl: 92 };
      assert.equal(clean(original, plan), '');
    }
  }
  assert.equal(clean('.465 - .475 In Process: 2 Front and 2 Back pieces per 5,000; readings 1-2 Front, 3-4 Back.',
    { partNum: '70305', characteristicName: 'Jaw Width', inspectionPhase: 'In Process', sampleSize: 4, lsl: .465, usl: .475 }), '');
});
test('real measurement methods and different acceptance or preparation numbers are retained', () => {
  assert.equal(clean('.318 - .338 Measure in Free State. Measure the distance between terminal legs by the radius.',
    { lsl: .318, usl: .338 }), 'Measure in Free State. Measure the distance between terminal legs by the radius.');
  assert.equal(clean('90 lbs minimum. Below 90 lbs contact supervisor / QA; below 80 lbs scrap parts.', { lsl: 90 }),
    'Below 90 lbs contact supervisor / QA; below 80 lbs scrap parts.');
  assert.equal(clean('10 lbs minimum. Test must tear a hole in the latch plate and leave material on the armature. D-CC: may be affected by material D coil change.', { lsl: 10 }),
    'Test must tear a hole in the latch plate and leave material on the armature. D-CC: may be affected by material D coil change.');
  assert.equal(clean('Measure .030 up from datum; inspect 1 piece per 8,000.'), 'Measure .030 up from datum');
  assert.equal(clean('For .0161 nominal, use pin gage for .0160 Hole, TP.'), 'For .0161 nominal, use pin gage for .0160 Hole, TP.');
  assert.equal(clean('Lower side Measure at 2 places on each of 3 pieces per side.'), 'Lower side Measure at 2 places on each sampled piece.');
  assert.equal(clean('1.07 - 1.10 before pull test.', { lsl: 1.07, usl: 1.10 }), 'before pull test.');
});
test('drilled needles keep spindle selection and sample-set requirements without repeating the sample count', () => {
  assert.equal(clean('Inspect 6 needles, one per spindle. Use the non-radius sample set.'),
    'Take one needle from each spindle. Use the non-radius sample set.');
});
test('unmatched limits are not erased and no stored configuration is changed by display cleanup', () => {
  assert.equal(clean('.010 - .020', { lsl: .030, usl: .040 }), '.010 - .020');
  const plan = { characteristicName: 'Measurement', lsl: .010, usl: .020, location: '.010 - .020' };
  const before = JSON.stringify(plan);
  assert.equal(context.removeRedundantMeasurementInstructions(plan, plan.location), '');
  assert.equal(JSON.stringify(plan), before);
});
