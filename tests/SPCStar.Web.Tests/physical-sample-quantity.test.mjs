import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const context = vm.createContext({ isCuttingEdgeNeedleBlankL3: () => false });
for (const name of ['isBoxNumberJobDataField', 'isBoxNumberInspectionPlan', 'normalizedInspectionItemName', 'inspectionMeasuringPlaces', 'measurementSampleLabel', 'removeRedundantMeasurementInstructions', 'physicalSampleQuantity', 'inspectionSampleQuantityLabel', 'formatInstructionSpecificationNumbers', 'inspectionInstructionText', 'inspectionEntryCount']) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1);
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
}
function plan(partNum, characteristicName, inspectionPhase, location) {
  return { partNum, characteristicName, inspectionPhase, location, productGroup: 'Schneider', characteristicType: 'Attribute', sampleSize: 1 };
}

test('61033 Upper and Lower labels show three pieces at two places without changing six entry fields', () => {
  for (const side of ['Upper', 'Lower']) {
    for (const inspectionPhase of ['Setup', 'Startup', 'In Process']) {
      const p = { partNum: '61033', characteristicName: `Semi Shears to Spring Top - ${side}`,
        characteristicType: 'Variable', sampleSize: 6, inspectionPhase };
      const before = JSON.stringify(p);
      assert.equal(context.inspectionSampleQuantityLabel(p), 'Sample size 3 pieces / 2 places per piece');
      assert.equal(context.inspectionEntryCount(p), 6);
      assert.equal(JSON.stringify(p), before);
    }
  }
  assert.equal(context.inspectionSampleQuantityLabel({ partNum: '61033', characteristicName: 'Overall Width - Lower',
    characteristicType: 'Variable', sampleSize: 3 }), 'Sample size 3');
});

test('combined Front/Back attribute retains its total physical quantity and shows instructions once', () => {
  const location = 'Check tool marks. Startup / Setup: inspect 2 physical pieces total, one Front and one Back. In Process: inspect 2 Front and 2 Back pieces per 5,000. Record one lot disposition.';
  for (const partNum of ['70305', '70307', '70310']) {
      for (const phase of ['Setup', 'Startup', 'In Process']) {
        const p = { ...plan(partNum, 'Overall Visual', phase, location), sampleLayout: 'FrontBack' };
        assert.equal(context.physicalSampleQuantity(p), phase === 'In Process' ? 4 : 2);
        assert.equal(context.inspectionInstructionText(p), 'Check tool marks.');
        assert.equal(context.inspectionEntryCount(p), 2);
      }
      assert.equal(context.physicalSampleQuantity(plan(partNum, 'Visual: Verify ID Stamp Orientation', 'Coil Change',
        'Verify ID stamp orientation. Inspect 2 Front and 2 Back physical pieces; record one lot disposition.')), 4);
  }
});

test('source-verified phase quantity takes precedence over obsolete instruction quantities', () => {
  for (const characteristicName of ['Jaw Check For Excessive Burrs / Cracking At Forms', 'Weld Pool No Closer Than .015 From Contact Face']) {
    const p = { ...plan('70305', characteristicName, 'In Process', 'Startup / Setup: inspect 2 physical pieces. In Process: inspect 2 Front and 2 Back pieces per 5,000.'),
      sampleLayout: 'FrontBack', physicalSampleSize: 4 };
    assert.equal(context.inspectionSampleQuantityLabel(p), 'Sample size 2 pieces per side');
    assert.equal(context.inspectionEntryCount(p), 2);
    assert.doesNotMatch(context.inspectionInstructionText(p), /Front and|per 5,000/);
  }
});

test('Jaw Height displays physical pieces while retaining both measuring places for every piece', () => {
  for (const [phase, sampleSize, physicalSampleSize] of [['Setup', 4, 2], ['Startup', 4, 2], ['In Process', 8, 4]]) {
    const p = { partNum: '70305', characteristicName: 'Jaw Height', characteristicType: 'Variable', inspectionPhase: phase,
      sampleSize, physicalSampleSize, sampleLayout: 'FrontBack' };
    assert.equal(context.inspectionSampleQuantityLabel(p), (phase === 'In Process' ? 'Sample size 2 pieces per side' : 'Sample size 2 pieces total') + ' / 2 places per piece');
    assert.equal(context.inspectionEntryCount(p), sampleSize);
  }
});

test('source per-side quantities are not presented as another combined quantity to apply to each side', () => {
  for (const partNum of ['70305', '70307', '70310']) {
    assert.equal(context.inspectionSampleQuantityLabel({ partNum, sampleLayout: 'FrontBack', characteristicName: 'Overall Visual',
      inspectionPhase: 'In Process', physicalSampleSize: 4 }), 'Sample size 2 pieces per side');
    assert.equal(context.inspectionSampleQuantityLabel({ partNum, sampleLayout: 'FrontBack', characteristicName: 'Visual: Verify ID Stamp Orientation',
      inspectionPhase: 'Startup', physicalSampleSize: 4 }), 'Sample size 2 pieces per side');
  }
  assert.equal(context.inspectionSampleQuantityLabel({ sampleLayout: 'FrontBack', characteristicName: 'Brazed Contact To Jaw Shear Force',
    inspectionPhase: 'In Process', physicalSampleSize: 6 }), 'Sample size 3 pieces per side');
});
test('physical sample quantities follow the selected phase, not the one recorded disposition', () => {
  const text = 'Check visual. Startup / Setup: inspect 2 physical pieces total, one Front and one Back. In Process: inspect 2 Front and 2 Back pieces per 5,000. Record one lot disposition.';
  for (const part of ['70305', '70307', '70310']) {
    for (const [phase, quantity] of [['Setup', 2], ['Startup', 2], ['In Process', 4]]) {
      const p = plan(part, 'Overall Visual', phase, text);
      assert.equal(context.inspectionSampleQuantityLabel(p), `Sample size ${quantity} pieces`);
      assert.equal(context.inspectionEntryCount(p), 1);
    }
  }
  const bend = 'Bend without breaking weld. Inspect 5 physical pieces per 5,000; record one lot disposition. Startup / Setup: inspect 3 physical pieces; record one lot disposition.';
  for (const [phase, quantity] of [['Setup', 3], ['Startup', 3], ['In Process', 5]]) {
    assert.equal(context.physicalSampleQuantity(plan('70311', 'Bend Test Compensator To Armature', phase, bend)), quantity);
  }
});
test('side-specific checks, retention and feature counts do not inflate inspected piece quantities', () => {
  for (const name of ['Dimples Present - Lower', 'Dimples Present - Upper']) {
    assert.equal(context.physicalSampleQuantity(plan('61033', name, 'Startup', 'Exactly 2 dimples present. Inspect 1 Lower and 1 Upper piece at Startup / Coil Change.')), 1);
  }
  assert.equal(context.physicalSampleQuantity(plan('61033', 'Overall Visual - Lower', 'Setup', 'Inspect 3 pieces per side; retain 6 samples and label QF-641.')), 3);
  assert.equal(context.physicalSampleQuantity(plan('70306', 'Clamp Plate Screw Torque', 'In Process', 'Use 3 additional physical pieces per 4,500. Retain 3 inspected and 3 destructively tested samples.')), 3);
  assert.equal(context.physicalSampleQuantity(plan('70311', 'Overall Visual', 'Setup', 'Collect 9 parts and hang 4 on FX221. Startup / Setup: inspect 3 physical pieces. In Process: inspect 3 physical pieces per 5,000.')), 3);
});
test('single-piece exceptions and record counts remain intact', () => {
  for (const [part, name] of [['70122', 'TG01 6-32 Tap'], ['70123', 'Arm Centered On Part'], ['70306', 'Verify ID Stamp "B" its Legible']]) {
    const p = plan(part, name, 'In Process', name);
    assert.equal(context.inspectionSampleQuantityLabel(p), 'Sample size 1 piece');
    assert.equal(context.inspectionEntryCount(p), 1);
  }
  assert.equal(context.physicalSampleQuantity(plan('70311', 'Prior Heat Test - Gap Opens / Closes', 'Startup', 'Accept if gap opens.')), 3);
  assert.equal(context.physicalSampleQuantity(plan('70305', 'Jaw Profile (No Clip)', 'Coil Change', 'Startup / Setup: inspect 2 physical pieces total.')), 2);
  assert.equal(context.physicalSampleQuantity(plan('70122', 'Overall Visual', 'In Process', 'Startup / Setup: inspect 1 physical piece. In Process: inspect 3 consecutive physical pieces per 2,000.')), 3);
});
test('numeric counts are unchanged and unknown physical quantities are never guessed from result counts', () => {
  const p = { ...plan('70305', 'Unmapped dimension', 'In Process', ''), characteristicType: 'Variable', sampleSize: 8 };
  assert.equal(context.inspectionSampleQuantityLabel(p), 'Sample size 8');
  assert.equal(context.inspectionEntryCount(p), 8);
  assert.equal(context.inspectionSampleQuantityLabel({ ...p, characteristicType: 'Attribute', productGroup: 'Other' }), 'Sample quantity not configured');
  assert.ok(source.includes('escapeHtml(inspectionSampleQuantityLabel(plan))'));
});
test('all Ethicon product groups display physical quantities for the selected phase and spindle', () => {
  for (const [group, name, text, setup, inProcess] of [
    ['Ethicon Cutting Edge - Needles', 'Curve', 'Setup: 3 pieces. In Process: 1 piece per 4,000, Pre-Curve.', 3, 1],
    ['Ethicon Cutting Edge - Needles', 'Visual Inspection', 'Setup: inspect 24 pieces. In Process: inspect 5 pieces per 4,000.', 24, 5],
    ['Ethicon Cutting Edge - Needles', 'Pitting', 'Setup: inspect 10 pieces. In Process: inspect 3 pieces per 4,000.', 10, 3],
    ['Ethicon Taperpoint - Needles', 'Finish Taper Profile - Spindle 1', 'Setup: inspect 2 pieces per spindle. In Process: inspect 1 piece per spindle per 4,000.', 2, 1],
    ['Ethicon Taperpoint - Needles', 'Attribute Visual - Spindle 2', 'Setup: inspect 12 pieces per spindle. In Process: inspect 5 pieces per spindle per 4,000.', 12, 5],
    ['Ethicon Cutting Edge - Drilled', 'Radius & Tangent', 'Inspect 6 needles, one per spindle. Use 6 different needles for the other characteristics.', 6, 6],
    ['Ethicon Taperpoint - Drilled', 'Visual Attributes', 'Inspect 6 needles, one per spindle.', 6, 6],
  ]) for (const [phase, count] of [['Setup', setup], ['In Process', inProcess]]) {
    const p = { ...plan('test', name, phase, text), productGroup: group };
    assert.equal(context.physicalSampleQuantity(p), count, `${group} ${name} ${phase}`);
    assert.equal(context.inspectionEntryCount(p), 1);
  }
  assert.equal(context.inspectionSampleQuantityLabel({ ...plan('71096', 'Overall Visual on Needles in Box', 'In Process', ''), productGroup: 'Ethicon Taperpoint - Drilled' }), 'Sample: box contents');
  assert.equal(context.physicalSampleQuantity({ ...plan('61055', 'Transition Taper Profile - Spindle 1', 'End of Spool', ''), productGroup: 'Ethicon Taperpoint - Needles' }), 1);
  assert.equal(context.physicalSampleQuantity({ ...plan('61046', 'Tail Correct Orientation', 'Spool', ''), productGroup: 'Ethicon Cutting Edge - Needles' }), 3);
  assert.equal(context.physicalSampleQuantity({ ...plan('78011', 'Pull Test', 'Setup', '100 lbf for 5 minutes.'), productGroup: 'General Production' }), 1);
});
test('61033 removes the repeated inspection count but preserves retention and visual requirements', () => {
  const p = plan('61033', 'Overall Visual - Lower', 'Setup', 'Lower side Check tool marks, scratches, dents, burrs and damage, stamping and forming. Inspect 3 pieces per side; retain 6 samples per inspection and label QF-641.');
  assert.equal(context.inspectionInstructionText(p), 'Lower side Check tool marks, scratches, dents, burrs and damage, stamping and forming. Retain 6 samples per inspection and label QF-641.');
  assert.equal(context.inspectionSampleQuantityLabel(p), 'Sample size 3 pieces');
  assert.ok(p.location.includes('Inspect 3 pieces per side'), 'Stored configuration is not mutated by rendering');
});
test('all groups remove mixed-phase quantity clauses without deleting methods, references or additional specimens', () => {
  for (const [group, part, name, instruction, required] of [
    ['Schneider', '70305', 'Overall Visual', 'Check burrs. Retain 2 per side and label QF-711. Startup / Setup: inspect 2 physical pieces total, one Front and one Back. In Process: inspect 2 Front and 2 Back pieces per 5,000. Record one lot disposition.', ['Check burrs.', 'Retain 2 per side and label QF-711.']],
    ['Schneider', '70311', 'Overall Visual', 'Check coining at 6 places. Collect 9 parts and hang 4 on FX221. Startup / Setup: inspect 3 physical pieces. In Process: inspect 3 physical pieces per 5,000.', ['6 places', 'Collect 9 parts', 'hang 4 on FX221']],
    ['Schneider', '70306', 'Torque Test', 'Use 3 additional physical pieces per 4,500. Retain 3 inspected and 3 destructively tested samples, label QF-641.', ['Use additional pieces for the destructive checks.', 'Retain 3 inspected and 3 destructively tested samples']],
    ['Ethicon Cutting Edge - Needles', '61046', 'Pitting', 'Setup: inspect 10 pieces. In Process: inspect 3 pieces per 4,000. Refer to WI-ETH-014 and PS603-012. Record one Accept/Reject for the lot.', ['Refer to WI-ETH-014 and PS603-012.']],
    ['Ethicon Taperpoint - Needles', '61055', 'Finish Taper Profile - Spindle 1', 'Setup: inspect 2 pieces per spindle. In Process: inspect 1 piece per spindle per 4,000. Record one Accept/Reject per configured attribute.', []],
    ['Ethicon Taperpoint - Drilled', '71096', 'Visual Attributes', 'Inspect 6 needles, one per spindle. Record one Accept/Reject for the lot. Refer to WI-ETH-014.', ['Take one needle from each spindle.', 'Refer to WI-ETH-014.']],
  ]) {
    const result = context.inspectionInstructionText({ ...plan(part, name, 'Setup', instruction), productGroup: group });
    assert.doesNotMatch(result, /Startup\s*\/\s*Setup:|In Process:|Inspect \d+|Record one/i);
    for (const text of required) assert.ok(result.includes(text), `${name}: ${text}`);
  }
  const numeric = { ...plan('61033', 'Semi Shears', 'Setup', 'Measure at 2 places on each piece.'), characteristicType: 'Variable' };
  assert.equal(context.inspectionInstructionText(numeric), numeric.location);
  const sides = plan('70305', 'Overall Visual', 'Setup', 'Check burrs. Startup / Setup: inspect 2 physical pieces total, one Front and one Back. In Process: inspect 2 Front and 2 Back pieces per 5,000.');
  assert.match(context.inspectionInstructionText(sides), /Take equal numbers from Front and Back/);
  assert.doesNotMatch(context.inspectionInstructionText(plan('70122', 'Overall Visual', 'In Process', 'Startup / Setup: inspect 1 physical piece. In Process: inspect 3 consecutive physical pieces per 2,000.')), /inspect|Startup|In Process/i);
});
