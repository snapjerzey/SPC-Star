import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const c = vm.createContext({ escapeHtml: text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') });
for (const name of ['inspectionToolLabels', 'renderInspectionTools']) {
  const start = source.indexOf(`function ${name}(`);
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), c);
}

test('clear device, fixture and template combinations become separate labels', () => {
  for (const [method, expected] of [
    ['Comparator / FX194 / T-071', ['Comparator', 'FX194', 'T-071']],
    ['Comparator FX194 / T-071', ['Comparator', 'FX194', 'T-071']],
    ['Comparator & FX199 & Temp. T-082', ['Comparator', 'FX199', 'Temp. T-082']],
    ['Torque Screwdriver & FX200', ['Torque Screwdriver', 'FX200']],
    ['Comparator, FX214', ['Comparator', 'FX214']],
    ['TM Microscope FX20', ['TM Microscope', 'FX20']],
    ['Comparator FX19; B-041, 100X', ['Comparator', 'FX19', 'B-041, 100X']]
  ]) assert.deepEqual(Array.from(c.inspectionToolLabels(method)), expected);
});

test('hyphenated identifiers, Go/No-Go and parenthetical associations are preserved', () => {
  for (const [method, expected] of [
    ['GP37 Go/No-Go', ['GP37 Go/No-Go']],
    ['Comparator / FX10 / T-042 (Note 2, 20X)', ['Comparator', 'FX10', 'T-042 (Note 2, 20X)']],
    ['Keyence / FX214 (70311_INSP-0411_1; QF-725)', ['Keyence', 'FX214 (70311_INSP-0411_1; QF-725)']],
    ['Indicator FX32 Depth Gauge', ['Indicator FX32 Depth Gauge']],
    ['Device (A / B & C; note) / FX17', ['Device (A / B & C; note)', 'FX17']],
    ['Visual', ['Visual']], ['', []]
  ]) assert.deepEqual(Array.from(c.inspectionToolLabels(method)), expected);
});

test('bubbles use escaped text and wrapping without modifying stored method data', () => {
  const method = 'Comparator / FX194 / <T-071>';
  const markup = c.renderInspectionTools(method);
  assert.equal((markup.match(/class="inspection-tool"/g) || []).length, 3);
  assert.match(markup, /&lt;T-071&gt;/);
  assert.equal(method, 'Comparator / FX194 / <T-071>');
  const css = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.inspection-tools\s*\{[^}]*flex-wrap: wrap;/);
  assert.match(source, /\$\{renderInspectionTools\(plan.inspectionMethod\)\}/);
});
