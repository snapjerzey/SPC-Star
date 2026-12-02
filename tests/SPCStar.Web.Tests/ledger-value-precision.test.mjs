import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
test('ledger read-only and editable values retain padded spec precision and additional saved digits', () => {
  for (const editable of [false, true]) {
    const c = vm.createContext({ canEditInspectionHistory: () => editable });
    for (const name of ['escapeHtml', 'reviewMeasurementValueControl']) {
      const start = source.indexOf(`function ${name}(`);
      vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), c);
    }
    for (const [value, valueText] of [[.6, '0.600'], [.6001, '0.6001'], [0, '0.0000'], [290, '290']]) {
      const output = c.reviewMeasurementValueControl({ characteristicType: 'Variable', value, valueText });
      assert.equal(output, editable ? `<input class="review-measurement-value" type="number" step="0.00001" value="${valueText}">` : valueText);
    }
    assert.match(c.reviewMeasurementValueControl({ characteristicType: 'Attribute', value: 1, valueText: '1' }), /Accept/);
  }
});
