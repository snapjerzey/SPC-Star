import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const c = vm.createContext({});
for (const name of ['formatSpecificationNumber', 'formatInstructionSpecificationNumbers', 'formatNumber', 'expandScientificNotation', 'setupVariableEditFields']) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1);
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), c);
}
test('each source limit keeps its own exact precision, including zeros and whole-number specs', () => {
  for (const [lslText, uslText] of [['0.140', '0.160'], ['0.0', '0.00'], ['1', '3'], ['0.057', '0.067'], ['1.0', '1.000'], ['-0.030', '0.010'], [null, '0.080'], ['0.0010', null]]) {
    const plan = { partNum: '70306', characteristicName: 'Weld Nub Dia. (2X)', lslText, uslText };
    for (const [field, text] of [['lsl', lslText], ['usl', uslText]])
      assert.equal(c.formatSpecificationNumber(text === null ? null : Number(text), plan, field), text ?? '-');
  }
  assert.equal(c.formatSpecificationNumber(.050, { nominalText: '0.050' }, 'nominal'), '0.050');
});
test('entry rules never pad or round specification labels, and stale text cannot change a value', () => {
  assert.equal(c.formatSpecificationNumber(.057, { lslText: '0.057' }, 'lsl'), '0.057');
  assert.equal(c.formatSpecificationNumber(.0575, { lslText: '0.057' }, 'lsl'), '0.0575');
  assert.equal(c.formatSpecificationNumber(.14, { lslText: '<script>0.140</script>' }, 'lsl'), '0.14');
  assert.equal(c.formatSpecificationNumber(0, { lslText: '0.000' }, 'lsl'), '0.000');
  const grid = source.slice(source.indexOf('<div class="limit-grid">'), source.indexOf('</div>`}', source.indexOf('<div class="limit-grid">')));
  assert.doesNotMatch(grid, /formatMeasurementNumber/);
  assert.match(grid, /formatSpecificationNumber\(lowerSpecLimit, plan, "lsl"\)/);
  assert.match(grid, /formatSpecificationNumber\(upperSpecLimit, plan, "usl"\)/);
});
test('unrelated configuration edits retain each phase original limit and target text', () => {
  const original = { characteristicName: 'Width', nominal: '0.150', lsl: '0.140', usl: '0.160', displayOrder: 2 };
  const changed = { ...original, inspectionMethod: 'Caliper' };
  const phasePlan = { nominal: .15, nominalText: '0.150', lsl: .14, lslText: '0.140', usl: .16, uslText: '0.160' };
  const result = c.setupVariableEditFields(changed, original, phasePlan);
  assert.equal(result.nominal, '0.150');
  assert.equal(result.lsl, '0.140');
  assert.equal(result.usl, '0.160');
  assert.equal(result.inspectionMethod, 'Caliper');
  const revised = c.setupVariableEditFields({ ...changed, usl: '0.1550' }, original, phasePlan);
  assert.equal(revised.usl, '0.1550');
  assert.ok(source.includes('values.nominalText ?? values.nominal'));
});
test('instruction spec references use the same exact limit text without changing other numbers', () => {
  const plan = { characteristicType:'Variable', lsl:.24, lslText:'0.24', usl:.26, uslText:'0.26' };
  assert.equal(c.formatInstructionSpecificationNumbers(plan,'.240 - .260; inspect 2 places using T-071.'),'0.24 - 0.26; inspect 2 places using T-071.');
  assert.equal(c.formatInstructionSpecificationNumbers(plan,'.240-.260.'),'0.24-0.26.');
  const max = { characteristicType:'Variable', usl:.03, uslText:'0.030' };
  assert.equal(c.formatInstructionSpecificationNumbers(max,'0.006 - 0.03; use FX194.'),'0.006 - 0.030; use FX194.');
  const signed = { characteristicType:'Variable', lsl:-.03, lslText:'-0.030', usl:.01, uslText:'0.010' };
  assert.equal(c.formatInstructionSpecificationNumbers(signed,'Front +.010; Back -.030.'),'Front +0.010; Back -0.030.');
  assert.equal(c.formatInstructionSpecificationNumbers({ ...plan, characteristicType:'Attribute' },'.240 - .260'),'.240 - .260');
  assert.equal(c.formatInstructionSpecificationNumbers({ ...plan, uslText:'1.0',usl:1,lslText:'1.00',lsl:1 },'1.000'),'1.000');
});
