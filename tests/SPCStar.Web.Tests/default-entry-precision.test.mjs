import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const names = ['measurementEntryDecimalPlaces', 'decimalPlacesForNumber',
  'scheduleAutoAdvanceMeasurement',
  'isCuttingEdgeNeedleBlankL3', 'isCalculatedRemovalPlan',
  'requiresSingleZeroMeasurementStarter', 'normalizedInspectionItemName', 'inspectionItemStartsWith',
  'measurementInputExpectedDecimalPlaces', 'measurementInputReadyToAutoAdvance',
  'measurementInputHasIncompletePrecision', 'measurementInputHasIncompleteWholeNumber', 'firstFiniteValue',
  'isFiniteValue', 'formatMeasurementNumber', 'formatNumber', 'measurementEntryStarter',
  'suppressesDeviceMeasurementStarter', 'isCuttingEdgeIndicatorStarterPlan', 'isTaperpointIndicatorStarterPlan',
  'measurementEntryNumbers', 'leadingDecimalZeroCount'];
function fixture(plan) {
  const context = vm.createContext({ state: { selectedPlans: [plan], contexts: [] },
    isBoxNumberInspectionPlan: () => false, inputHasValue: input => !!input.value,
    capMeasurementDecimalPlaces: value => value });
  for (const name of names) {
    const start = source.indexOf(`function ${name}(`);
    assert.notEqual(start, -1, name);
    vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
  }
  return context;
}

test('auto-advance waits one full idle second and restarts when another digit is entered', async () => {
  for (const addDigit of [false, true]) {
    const context = fixture({ partNum: '70306', characteristicName: 'Weld Nub Dia. (2X)', lslText: '0.057', uslText: '0.067' });
    let now = 0, nextId = 0;
    const timers = new Map(), saved = [];
    context.window = {
      clearTimeout: id => timers.delete(id),
      setTimeout: (callback, delay) => {
        assert.equal(delay, 1000);
        timers.set(++nextId, { callback, at: now + delay });
        return nextId;
      }
    };
    context.submitSingleMeasurementAndAdvance = async (input, moveNext) => saved.push([input.value, moveNext, now]);
    const tick = async time => {
      now = time;
      for (const [id, timer] of timers) {
        if (timer.at <= now) { timers.delete(id); await timer.callback(); }
      }
    };
    const input = { value: '0.06', dataset: { planIndex: '0', entryType: 'Variable', entryDecimals: '4' } };
    context.scheduleAutoAdvanceMeasurement(input);
    assert.equal(timers.size, 0);
    input.value = '0.060';
    context.scheduleAutoAdvanceMeasurement(input);
    await tick(999);
    assert.equal(saved.length, 0);
    if (addDigit) {
      input.value = '0.0600';
      context.scheduleAutoAdvanceMeasurement(input);
      await tick(1000);
      assert.equal(saved.length, 0);
      await tick(1998);
      assert.equal(saved.length, 0);
      await tick(1999);
      assert.deepEqual(saved, [['0.0600', true, 1999]]);
    } else {
      await tick(1000);
      assert.deepEqual(saved, [['0.060', true, 1000]]);
    }
    assert.equal(timers.size, 0);
    assert.equal(input.dataset.autoSubmitting, 'false');
  }
});

test('editing a ready reading back to an incomplete decimal cancels its pending advance', () => {
  const context = fixture({ characteristicName: 'Generic measurement', lslText: '0.00', uslText: '0.09' });
  const timers = new Map();
  context.window = { clearTimeout: id => timers.delete(id), setTimeout: callback => { timers.set(1, callback); return 1; } };
  const input = { value: '.00', dataset: { planIndex: '0', entryType: 'Variable', entryDecimals: '2' } };
  context.scheduleAutoAdvanceMeasurement(input);
  assert.equal(timers.size, 1);
  input.value = '.0';
  context.scheduleAutoAdvanceMeasurement(input);
  assert.equal(timers.size, 0);
});

test('every product group uses spec precision and a one-second idle delay with optional extra digits', async () => {
  for (const productGroup of ['Schneider', 'Ethicon Cutting Edge - Needles', 'Ethicon Taperpoint - Needles',
    'Ethicon Cutting Edge - Drilled', 'Ethicon Taperpoint - Drilled', 'General Production', 'Custom group']) {
    for (const decimals of [1, 2, 3, 4]) {
      for (const extraDigit of [false, true]) {
        const plan = { productGroup, characteristicName: 'Measurement', lslText: (0).toFixed(decimals), uslText: (1).toFixed(decimals) };
        const context = fixture(plan);
        let now = 0, id = 0;
        const timers = new Map(), saved = [];
        context.window = {
          clearTimeout: key => timers.delete(key),
          setTimeout: (callback, delay) => { timers.set(++id, { callback, at: now + delay }); return id; }
        };
        context.submitSingleMeasurementAndAdvance = async (input, moveNext) => saved.push([input.value, moveNext, now]);
        const tick = async time => {
          now = time;
          for (const [key, timer] of timers) if (timer.at <= now) { timers.delete(key); await timer.callback(); }
        };
        const input = { value: '0.' + '0'.repeat(decimals - 1), dataset: { planIndex: '0', entryType: 'Variable', entryDecimals: '5' } };
        context.scheduleAutoAdvanceMeasurement(input);
        assert.equal(timers.size, 0);
        input.value += '6';
        context.scheduleAutoAdvanceMeasurement(input);
        await tick(999);
        assert.equal(saved.length, 0);
        if (extraDigit) {
          input.value += '0';
          context.scheduleAutoAdvanceMeasurement(input);
          await tick(1000);
          assert.equal(saved.length, 0);
          await tick(1999);
        } else await tick(1000);
        assert.deepEqual(saved, [[input.value, true, extraDigit ? 1999 : 1000]], productGroup);
      }
    }
  }
});

test('ordinary decimal fields require spec digits but accept additional digits, including zero and one-sided limits', () => {
  for (const [lslText, uslText, partial, full, precision] of [
    ['0.0', '0.9', '.', '.4', 1],
    ['0.00', '0.09', '.0', '.04', 2],
    [null, '0.010', '.00', '.009', 3],
    ['0.0010', null, '.001', '.0012', 4]
  ]) {
    const plan = { characteristicName: 'Generic measurement', lslText, uslText,
      lsl: lslText === null ? null : Number(lslText), usl: uslText === null ? null : Number(uslText) };
    const context = fixture(plan);
    assert.equal(context.measurementEntryDecimalPlaces(plan), precision);
    const input = { value: partial, dataset: { planIndex: '0', entryType: 'Variable', entryDecimals: '0' } };
    assert.equal(context.measurementInputReadyToAutoAdvance(input), false);
    assert.equal(context.measurementInputHasIncompletePrecision(input), true);
    input.value = full;
    assert.equal(context.measurementInputReadyToAutoAdvance(input), true);
    assert.equal(context.measurementInputHasIncompletePrecision(input), false);
    assert.equal(input.value, full);
    input.value += '0';
    assert.equal(context.measurementInputReadyToAutoAdvance(input), true);
    assert.equal(context.formatMeasurementNumber(plan.usl ?? plan.lsl, plan), uslText ?? lslText);
  }
});

test('all former precision overrides follow saved spec text instead', () => {
  for (const [group, part, name, lslText, uslText, expected] of [
    ['Schneider', '70306', 'Weld Nub Dia. (2X)', '0.0570', '0.0670', 4],
    ['Schneider', '70306', 'Weld Nub Distance, Edge to Edge of Dia.', '0.1190', '0.1290', 4],
    ['Schneider', '70306', 'Coin Flat', '0.020', '0.060', 3],
    ['Schneider', '70306', 'Angle', '7.0', '9.0', 1],
    ['Schneider', '70310', 'Jaw Tab Center', null, '0.010', 3],
    ['Ethicon Cutting Edge - Needles', '61046', 'Polished L3', '0.0100', '0.0200', 4],
    ['Ethicon Cutting Edge - Needles', '61046', '* Removal', '0.0000', '0.0010', 4],
    ['Ethicon Taperpoint - Needles', '61131', 'Needle Cutoff Length', '1.700', '1.720', 3],
    ['Ethicon Taperpoint - Needles', '61131', 'Crimp Tightness', '2', '4', 0],
    ['Schneider', '70306', 'Coin Flat', '0.02', '0.06', 2],
    ['Schneider', '70306', 'Angle', '7', '9', 0],
    ['Schneider', '70310', 'Jaw Tab Center', null, '0.01', 2],
    ['Ethicon Cutting Edge - Needles', '61046', 'Polished L3', '0.010', '0.020', 3],
    ['Ethicon Cutting Edge - Needles', '61046', '* Removal', '0.000', '0.001', 3],
    ['Ethicon Taperpoint - Needles', '61131', 'Needle Cutoff Length', '1.70', '1.72', 2],
    ['Ethicon Taperpoint - Needles', '61055', 'Y Dim - Bottom', '0.020', '0.030', 3],
    ['Ethicon Taperpoint - Needles', '61055', 'L26 Dim - Top', '0.020', '0.030', 3],
    ['Ethicon Taperpoint - Needles', '61055', 'Y Dim - Bottom', '0.0200', '0.0300', 4],
    ['Ethicon Taperpoint - Needles', '61055', 'L26 Dim - Top', '0.0200', '0.0300', 4]
  ]) {
    const plan = { productGroup: group, partNum: part, characteristicName: name, lslText, uslText };
    assert.equal(fixture(plan).measurementEntryDecimalPlaces(plan), expected, name);
  }
});

test('device fields remain blank and whole-number checks need no decimal', () => {
  for (const [productGroup, characteristicName] of [
    ['Ethicon Cutting Edge - Needles', 'A Dim'], ['Ethicon Cutting Edge - Needles', 'Raw *'],
    ['Ethicon Taperpoint - Needles', 'T Dim - Barrel'], ['Ethicon Cutting Edge - Drilled', 'Hole Depth']
  ]) {
    const plan = { productGroup, characteristicName, lslText: '0.024', uslText: '0.026', lsl: .024, usl: .026 };
    assert.equal(fixture(plan).measurementEntryStarter(plan), '');
  }
  const plan = { characteristicName: 'Brazed Contact To Jaw Shear', lslText: '325', lsl: 325 };
  const context = fixture(plan);
  assert.equal(context.measurementEntryDecimalPlaces(plan), 0);
  assert.equal(context.measurementInputReadyToAutoAdvance({ value: '350',
    dataset: { planIndex: '0', entryType: 'Variable', entryDecimals: '0' } }), true);
});

test('non-indicator starters follow specs without Y/L26 overrides or control-limit influence', () => {
  for (const name of ['Generic measurement', 'Y Dim - Bottom', 'L26 Dim - Top', 'L26 Dim - Bottom']) {
    for (const [lslText, uslText, expected] of [
      ['0.0200', '0.0300', '.0'], ['.0010', '.0090', '.00'],
      ['0.1200', '0.1500', ''], ['1.200', '1.300', ''],
      ['.090', '.110', ''], [null, '0.0050', '.00'],
      ['0.0000', '0.0010', '.00'], [null, null, '']
    ]) {
      const plan={characteristicName:name,productGroup:'Ethicon Taperpoint - Needles',
        inspectionMethod:'Toolmakers Microscope',lslText,uslText,lcl:.001,ucl:.009,nominal:.005};
      assert.equal(fixture(plan).measurementEntryStarter(plan),expected,`${name}: ${lslText}/${uslText}`);
    }
  }
});

test('device-entered drilled Hole Dia fields never seed a prefix in any phase or drilled product group', () => {
  for (const productGroup of ['Ethicon Cutting Edge - Drilled', 'Ethicon Taperpoint - Drilled']) {
    for (const characteristicName of ['Hole Dia.', 'Hole Diameter', 'Hole Dia. - Spindle 1']) {
      for (const inspectionPhase of ['Setup', 'Startup', 'In Process', 'Coil Change', 'End of Spool']) {
        for (const [lslText, uslText] of [['0.0245','0.0250'], ['0.0010','0.0090']]) {
          const plan={productGroup,characteristicName,inspectionPhase,inspectionMethod:'Gage Pin Block',lslText,uslText};
          const before=JSON.stringify(plan), context=fixture(plan);
          assert.equal(context.measurementEntryStarter(plan),'');
          assert.equal(context.measurementEntryDecimalPlaces(plan),4);
          const start=source.indexOf('function applyMeasurementEntryStarter(');
          vm.runInContext(source.slice(start,source.indexOf('\nfunction ',start+1)),context);
          const input={value:'',dataset:{entryType:'Variable',entryStarter:context.measurementEntryStarter(plan)}};
          context.applyMeasurementEntryStarter(input);assert.equal(input.value,'');
          input.value='0.0248';context.applyMeasurementEntryStarter(input);assert.equal(input.value,'0.0248');
          assert.equal(JSON.stringify(plan),before);
        }
      }
    }
  }
});

test('all six 61055 indicator fields remain blank regardless of the spec prefix', () => {
  for (const characteristicName of ['T Dim - Barrel Spindle 1', 'T Dim - Tip Spindle 1',
    'T Dim - Barrel Spindle 2', 'T Dim - Tip Spindle 2',
    'A Dim at Barrel - Rib Direction', 'A Dim at Barrel - 90 Degrees from Rib']) {
    for (const [lslText, uslText] of [['0.0242','0.0248'], ['0.0010','0.0090'], ['0.0268','0.0272']]) {
      const plan = {partNum:'61055',productGroup:'Ethicon Taperpoint - Needles',
        characteristicName,inspectionMethod:'Indicator FX33',lslText,uslText};
      assert.equal(fixture(plan).measurementEntryStarter(plan), '', characteristicName);
    }
  }
  const plan = {characteristicName:'Other indicator measurement',inspectionMethod:'Digital Indicator',lslText:'0.0010',uslText:'0.0090'};
  assert.equal(fixture(plan).measurementEntryStarter(plan), '');
});

test('spec-based starters work across every standard product group and custom groups', () => {
  for (const productGroup of ['General Production', 'Schneider', 'Ethicon Cutting Edge - Drilled',
    'Ethicon Cutting Edge - Needles', 'Ethicon Ethalloy Cardio - Needles',
    'Ethicon Everpoint - Needles', 'Ethicon Taperpoint - Drilled',
    'Ethicon Taperpoint - Needles', 'Custom product group', '']) {
    for (const [lslText, uslText, expected] of [
      ['.0200','.0300','.0'], ['0.0010','0.0090','.00'],
      ['.0010','.0300','.0'], [null,'.0050','.00'],
      ['.0200',null,'.0'], ['.1200','.1500',''], ['325',null,''],
      ['-.005','.005',''], ['.090','.110',''], [null,null,'']
    ]) {
      const plan = {productGroup,characteristicName:'Measured dimension',inspectionMethod:'Caliper',lslText,uslText};
      const context = fixture(plan);
      assert.equal(context.measurementEntryStarter(plan),expected,`${productGroup}: ${lslText}/${uslText}`);
      assert.equal(context.measurementEntryStarter({...plan,inspectionMethod:'Indicator FX33'}),'',productGroup);
    }
  }
});
