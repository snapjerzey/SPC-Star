import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
test('only attribute choice fields receive compact sizing; samples and Front/Back layout are unchanged', () => {
  const c = vm.createContext({ escapeHtml: text => String(text), inspectionMeasuringPlaces: () => [], measurementSampleLabel: (_, index) => `Sample ${index + 1}` });
  const start = source.indexOf('function renderInspectionSampleInputs(');
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), c);
  const attribute = c.renderInspectionSampleInputs({ characteristicType: 'Attribute' }, 1, 1, '', 0, '', false);
  assert.match(attribute, /<label class="measurement-choice-field">Disposition/);
  assert.match(attribute, /value="1">Accept/);
  assert.match(attribute, /value="0">Reject/);
  const paired = c.renderInspectionSampleInputs({ characteristicType: 'Attribute', sampleLayout: 'FrontBack' }, 1, 2, '', 0, '', false);
  assert.equal((paired.match(/class="measurement-choice-field"/g) || []).length, 2);
  assert.equal((paired.match(/class="sample-side-group"/g) || []).length, 2);
  const numeric = c.renderInspectionSampleInputs({ characteristicType: 'Variable' }, 1, 3, '.0', 3, '.0', false);
  assert.doesNotMatch(numeric, /measurement-choice-field/);
  assert.equal((numeric.match(/class="measurement-input"/g) || []).length, 3);
});

test('compact choices retain control height and cannot exceed narrow screen width', () => {
  const css = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.sample-inputs \.measurement-choice-field\s*\{\s*width: min\(12rem, 100%\);\s*justify-self: start;/);
  assert.match(css, /\.sample-inputs select\s*\{[^}]*min-height: 38px;/);
});
