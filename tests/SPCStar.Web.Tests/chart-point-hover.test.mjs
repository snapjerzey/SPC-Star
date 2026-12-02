import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
function fixture() {
  const tooltip = { hidden: true, style: {}, setAttribute() {}, getBoundingClientRect: () => ({ width: 140, height: 50 }) };
  const events = new Map();
  let appended = 0;
  const canvas = { width: 760, height: 220, parentElement: { appendChild: () => appended++ },
    addEventListener: (name, callback) => events.set(name, callback),
    getBoundingClientRect: () => ({ left: 20, top: 30, width: 1520, height: 440 }) };
  const context = vm.createContext({ document: { createElement: () => tooltip }, window: { innerWidth: 1600, innerHeight: 900 }, formatDateTime: value => value });
  for (const name of ['chartPointHoverText', 'resetChartPointHover', 'drawLineSeries', 'chartPointColor', 'formatNumber', 'expandScientificNotation', 'formatChartNumber']) {
    const start = source.indexOf(`function ${name}(`);
    vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
  }
  const ctx = { canvas, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {} };
  context.resetChartPointHover(canvas);
  return { context, canvas, ctx, tooltip, events, appended: () => appended };
}

test('hover on a responsive canvas shows the actual measurement and date for the nearest dot', () => {
  const f = fixture();
  const points = [{ value: .060, timestamp: '2026-12-01T12:00:00Z' }, { value: .061, isFailed: true }];
  f.context.drawLineSeries(f.ctx, points, (_, i) => 100 + i * 40, () => 50);
  assert.equal(f.canvas._chartHoverPoints.length, 2);
  f.events.get('pointermove')({ clientX: 220, clientY: 130 });
  assert.equal(f.tooltip.hidden, false);
  assert.equal(f.tooltip.textContent, 'Value: 0.06\n2026-12-01T12:00:00Z');
  f.events.get('pointermove')({ clientX: 300, clientY: 130 });
  assert.equal(f.tooltip.textContent, 'Value: 0.061');
  assert.equal(points[0].value, .060);
});

test('leaving a point or chart hides the tooltip and redraw never keeps stale hit targets or duplicate handlers', () => {
  const f = fixture();
  f.context.drawLineSeries(f.ctx, [{ value: 52 }], () => 100, () => 50);
  f.events.get('pointermove')({ clientX: 220, clientY: 130 });
  f.events.get('pointermove')({ clientX: 700, clientY: 500 });
  assert.equal(f.tooltip.hidden, true);
  f.events.get('pointermove')({ clientX: 220, clientY: 130 });
  f.events.get('pointerleave')();
  assert.equal(f.tooltip.hidden, true);
  f.context.resetChartPointHover(f.canvas);
  assert.equal(f.canvas._chartHoverPoints.length, 0);
  assert.equal(f.appended(), 1);
  assert.equal(f.events.size, 2);
});

test('moving-range tooltips distinguish the measurement from its calculated range and stay inside the viewport', () => {
  const f = fixture();
  assert.equal(f.context.chartPointHoverText({ value: .061, rangeValue: .1 + .2 }), 'Value: 0.061\nMoving range: 0.3');
  f.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 760, height: 220 });
  f.canvas._chartHoverPoints.push({ x: 1595, y: 895, point: { value: .061, timestamp: '<not HTML>' } });
  f.events.get('pointermove')({ clientX: 1595, clientY: 895 });
  assert.equal(f.tooltip.style.left, '1452px');
  assert.equal(f.tooltip.style.top, '842px');
  assert.match(f.tooltip.textContent, /<not HTML>/);
  assert.equal(f.tooltip.innerHTML, undefined);
});

test('both Trend and report charts initialize hover targets before rendering, including empty charts', () => {
  assert.match(source, /function drawTrend\(points, data = \{\}\) \{\s*const canvas = \$\("trendCanvas"\);\s*resetChartPointHover\(canvas\);/);
  assert.match(source, /function drawReport\(points, data = \{\}, options = \{\}\) \{\s*const canvas = options.canvas;\s*resetChartPointHover\(canvas\);/);
});
