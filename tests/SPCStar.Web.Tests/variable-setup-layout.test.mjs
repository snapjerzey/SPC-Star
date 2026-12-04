import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/styles.css', import.meta.url), 'utf8');
const phases = ['Startup', 'Setup', 'In Process', 'Coil Change', 'Spool', 'End of Spool'];
function extract(name) {
  const start = source.indexOf(`function ${name}(`);
  const next = /\n(?:async )?function /.exec(source.slice(start + 1));
  return source.slice(start, next ? start + 1 + next.index : source.length);
}

test('the shared editor groups details, sampling, limits, and phase requirements without duplicate fields', () => {
  const c = vm.createContext({ INSPECTION_PHASES: phases, escapeHtml: value => value });
  for (const name of ['setupPhaseRowTemplate', 'setupVariableRowTemplate']) vm.runInContext(extract(name), c);
  const html = c.setupVariableRowTemplate();
  for (const group of ['header', 'details', 'settings']) assert.match(html, new RegExp(`setup-variable-${group}`));
  for (const field of ['lsl', 'nominal', 'usl', 'lcl', 'ucl', 'characteristic-name', 'display-order', 'sample-layout', 'measurements-per-sample']) {
    assert.equal((html.match(new RegExp(`class="setup-${field}"`, 'g')) || []).length, 1, field);
  }
  assert.match(html, /<textarea class="setup-location" rows="2">/);
  assert.match(html, /<textarea class="setup-method" rows="2">/);
  assert.deepEqual([...html.matchAll(/data-phase="([^"]+)"/g)].map(match => match[1]), ['Setup', 'Startup', 'In Process', 'Coil Change', 'Spool', 'End of Spool']);
  assert.equal((html.match(/class="setup-phase-sample-size"/g) || []).length, 6);
  assert.equal((html.match(/class="setup-phase-frequency-value"/g) || []).length, 6);
  assert.equal((html.match(/class="setup-phase-first-due-value"/g) || []).length, 6);
  assert.deepEqual(phases, ['Startup', 'Setup', 'In Process', 'Coil Change', 'Spool', 'End of Spool']);
  for (const [action, icon] of [['Move variable up', 'arrow-up'], ['Move variable down', 'arrow-down'], ['Remove variable', 'trash']]) {
    assert(html.includes(`title="${action}" aria-label="${action}"`));
    assert(html.includes(`/icons/${icon}.svg`));
    assert(fs.existsSync(new URL(`../../src/SPCStar.Api/wwwroot/icons/${icon}.svg`, import.meta.url)));
  }
});

test('collapsing unused phase controls does not clear or disable any saved field', () => {
  let expanded;
  const inputs = {
    '.setup-phase-required': { checked: true },
    '.setup-phase-sample-size': { value: '2' },
    '.setup-phase-frequency-value': { value: '5000' },
    '.setup-phase-first-due-value': { value: '5000' },
    '.setup-phase-frequency-type': { value: 'Quantity' },
    '.setup-phase-frequency-unit': { value: 'Pieces' },
    '.setup-phase-alert-rule-set': { value: 'GlobalDefault' },
    '.setup-sampling-total': {}
  };
  const phase = {
    classList: { toggle: (name, value) => { assert.equal(name, 'phase-enabled'); expanded = value; } },
    querySelector: selector => inputs[selector]
  };
  const fields = {
    '.setup-sample-layout': { value: 'FrontBack' },
    '.setup-characteristic-type': { value: 'Variable' },
    '.setup-measurements-per-sample': { value: '1' }
  };
  const row = { querySelector: selector => fields[selector], querySelectorAll: () => [phase] };
  const values = () => JSON.stringify(Object.fromEntries(Object.entries(inputs).filter(([key]) => key !== '.setup-sampling-total')));
  const before = values();
  const c = vm.createContext({});
  vm.runInContext(extract('updateSetupSamplingPreview'), c);
  c.updateSetupSamplingPreview(row);
  assert.equal(expanded, true);
  assert.equal(inputs['.setup-sampling-total'].textContent, '2 Front + 2 Back\n4 pieces total\n4 readings total');
  assert.equal(values(), before);
  inputs['.setup-phase-required'].checked = false;
  c.updateSetupSamplingPreview(row);
  assert.equal(expanded, false);
  assert.equal(inputs['.setup-phase-sample-size'].value, '2');
  assert.equal(inputs['.setup-phase-frequency-value'].value, '5000');
  inputs['.setup-phase-required'].checked = true;
  c.updateSetupSamplingPreview(row);
  assert.equal(values(), before);
  assert.equal(inputs['.setup-sampling-total'].textContent, '2 Front + 2 Back\n4 pieces total\n4 readings total');
  assert.match(css, /\.setup-phase-row:not\(\.phase-enabled\).*\{\s*display: none;/);
});

test('clearing the last variable includes multiline instructions and method fields', () => {
  assert.match(extract('addSetupVariableRow'), /querySelectorAll\("input, textarea"\)/);
  assert.match(extract('setupVariableRows'), /location: row.querySelector\("\.setup-location"\).value.trim\(\)/);
  assert.match(extract('setupVariableRows'), /inspectionMethod: row.querySelector\("\.setup-method"\).value.trim\(\)/);
});

test('the editor exposes only specification limits and has no per-variable rule selector', () => {
  const c = vm.createContext({ INSPECTION_PHASES: phases, escapeHtml: value => value });
  for (const name of ['setupPhaseRowTemplate', 'setupVariableRowTemplate']) vm.runInContext(extract(name), c);
  const html = c.setupVariableRowTemplate();
  assert.doesNotMatch(html, /setup-control-fields|<h4>Control limits|<span>LCL<|<span>UCL<|<span>Rule</);
  assert.doesNotMatch(html, /<select[^>]*setup-phase-alert-rule-set/);
  assert.match(html, /<input class="setup-lcl" type="hidden">/);
  assert.match(html, /<input class="setup-ucl" type="hidden">/);
  assert.equal((html.match(/<input class="setup-phase-alert-rule-set" type="hidden" value="GlobalDefault">/g) || []).length, 6);
});

test('loading preserves saved rules and new phases default to the global rule without user input', () => {
  const phaseRows = ['Setup', 'Startup'].map(phase => {
    const fields = Object.fromEntries(['required', 'sample-size', 'frequency-type', 'frequency-value', 'first-due-value', 'alert-rule-set', 'frequency-unit'].map(name => {
      let value = '';
      return [`.setup-phase-${name}`, { checked: false, get value() { return value; }, set value(next) { value = String(next); } }];
    }));
    return { dataset: { phase }, fields, querySelector: selector => fields[selector] };
  });
  const row = { dataset: { samplingConfigured: 'false' }, querySelectorAll: () => phaseRows };
  const c = vm.createContext({
    normalizeInspectionPhase: phase => phase,
    updateSetupSamplingPreview: () => {},
    updatePhaseFrequencyUnits: (phase, value) => { phase.querySelector('.setup-phase-frequency-unit').value = value; }
  });
  for (const name of ['populatePhaseRows', 'setupPhaseRows', 'optionalInputNumber', 'validateVariablePhases']) vm.runInContext(extract(name), c);
  c.populatePhaseRows(row, [{ inspectionPhase: 'Setup', sampleSize: 3, samplesPerSection: 3, frequencyType: 'Quantity', frequencyValue: 5000, firstDueValue: 5000, frequencyUnit: 'Pieces', alertRuleSet: 'GlobalDefault' }]);
  assert.equal(phaseRows[0].querySelector('.setup-phase-alert-rule-set').value, 'GlobalDefault');
  assert.equal(phaseRows[1].querySelector('.setup-phase-alert-rule-set').value, 'GlobalDefault');
  const startup = phaseRows[1];
  startup.querySelector('.setup-phase-required').checked = true;
  for (const [field, value] of [['sample-size', '1'], ['frequency-type', 'Event'], ['frequency-value', '1'], ['frequency-unit', 'StartOfJob']]) startup.querySelector(`.setup-phase-${field}`).value = value;
  assert.equal(c.validateVariablePhases([{ characteristicName: 'Synthetic dimension', phaseSettings: c.setupPhaseRows(row) }]), '');
  c.populatePhaseRows(row, [{ inspectionPhase: 'Setup', alertRuleSet: 'SpecLimitOnly' }]);
  assert.equal(phaseRows[0].querySelector('.setup-phase-alert-rule-set').value, 'SpecLimitOnly');
});

test('unrelated setup edits preserve stored control limits in the existing save contract', () => {
  const fields = Object.fromEntries(Object.entries({
    'characteristic-name': 'Synthetic dimension', 'characteristic-type': 'Variable', unit: 'in', location: 'Instruction', method: 'Caliper',
    nominal: '0.300', lsl: '0.200', usl: '0.400', lcl: '0.220', ucl: '0.380', 'display-order': '1'
  }).map(([name, value]) => [`.setup-${name}`, { value }]));
  const row = { dataset: { originalCharacteristicName: 'Synthetic dimension', samplingConfigured: 'false' }, querySelector: selector => fields[selector] };
  const c = vm.createContext({ document: { querySelectorAll: () => [row] }, setupPhaseRows: () => [] });
  for (const name of ['optionalInputNumber', 'setupVariableRows', 'setupVariableEditFields']) vm.runInContext(extract(name), c);
  const original = c.setupVariableRows()[0];
  fields['.setup-location'].value = 'Edited instruction';
  const variable = c.setupVariableRows()[0];
  const saved = c.setupVariableEditFields(variable, original, original);
  assert.equal(saved.lcl, 0.220);
  assert.equal(saved.ucl, 0.380);
  assert.equal(saved.location, 'Edited instruction');
  assert.equal(saved.lsl, '0.200');
  assert.equal(saved.usl, '0.400');
});
