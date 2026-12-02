import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const context = vm.createContext({ isCuttingEdgeNeedleBlankL3: () => false, isBoxNumberInspectionPlan: () => false });
for (const name of ['escapeHtml', 'normalizedInspectionItemName', 'inspectionMeasuringPlaces', 'measurementSampleLabel', 'inspectionEntryCount', 'renderInspectionSampleInputs']) {
  const start = source.indexOf(`function ${name}(`);
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
}
const render = plan => context.renderInspectionSampleInputs(plan, 3, context.inspectionEntryCount(plan), '.0', 3, '.0', false);
test('one variable contains Front and Back fieldsets, preserving global sample indices and total readings', () => {
  for (const sampleSize of [2, 4, 6, 8]) {
    const html = render({ partNum: '70305', characteristicName: 'Jaw Width', characteristicType: 'Variable', sampleLayout: 'FrontBack', sampleSize });
    assert.equal((html.match(/<fieldset/g) || []).length, 2);
    assert.equal((html.match(/<legend>Front<\/legend>/g) || []).length, 1);
    assert.equal((html.match(/<legend>Back<\/legend>/g) || []).length, 1);
    assert.equal((html.match(/<input /g) || []).length, sampleSize);
    assert.deepEqual([...html.matchAll(/data-sample-index="(\d+)"/g)].map(m => Number(m[1])), Array.from({ length: sampleSize }, (_, i) => i));
    assert.doesNotMatch(html, /Front - Sample|Back - Sample/);
    assert.equal((html.split('</fieldset>')[0].match(/<input /g) || []).length, sampleSize / 2);
  }
});
test('visual check has a single shared variable with one result for each side, not duplicate variable cards', () => {
  const html = render({ characteristicName: 'Weld Pool No Closer Than .015 From Contact Face', characteristicType: 'Attribute', sampleSize: 1, sampleLayout: 'FrontBack' });
  assert.equal((html.match(/<select /g) || []).length, 2);
  assert.equal((html.match(/data-plan-index="3"/g) || []).length, 2);
  assert.doesNotMatch(html, /Disposition|variable-card/);
  assert.match(html, /data-sample-index="0"/); assert.match(html, /data-sample-index="1"/);
});
test('unrelated attributes keep their existing single result and do not get invented sides', () => {
  const html = render({ characteristicType: 'Attribute', sampleSize: 1 });
  assert.equal((html.match(/<select /g) || []).length, 1); assert.doesNotMatch(html, /fieldset/);
});
