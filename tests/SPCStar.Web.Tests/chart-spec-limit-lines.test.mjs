import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const context = vm.createContext({});
for (const name of ['drawLimitLine', 'formatChartNumber', 'chartDisplayBounds']) {
  const start = source.indexOf(`function ${name}(`);
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
}
test('spec lines show their exact value, stay inside the chart, and omit only absent limits', () => {
  const labels = [], lines = [];
  const ctx = { setLineDash() {}, beginPath() {}, moveTo: (_, y) => lines.push(y), lineTo() {}, stroke() {},
    fillText: (text, x, y) => labels.push({ text, x, y, align: ctx.textAlign }) };
  const padding = { left: 42, right: 18 };
  for (const absent of [null, undefined]) context.drawLimitLine(ctx, v => v, absent, 'LSL', 'red', 760, padding);
  assert.equal(lines.length, 0);
  context.drawLimitLine(ctx, v => v * 100, .590, 'USL', 'red', 760, padding, '0.590');
  context.drawLimitLine(ctx, v => v * 100, 0, 'LSL', 'red', 760, padding, '0.000');
  assert.deepEqual(labels.map(row => row.text), ['USL: 0.590', 'LSL: 0.000']);
  assert.ok(labels.every(row => row.align === 'right' && row.x < 742));
  assert.equal(lines[1], 0);
  assert.equal(ctx.textAlign, 'left');
});
test('an upper limit beyond the observed measurements is included in the plotted range', () => {
  const bounds = context.chartDisplayBounds(.537, .590);
  assert.ok(bounds.high > .590 && bounds.low < .537);
  assert.equal((source.match(/padding, data\.upperSpecLimitText\)/g) || []).length, 2);
  assert.equal((source.match(/padding, data\.lowerSpecLimitText\)/g) || []).length, 2);
});
