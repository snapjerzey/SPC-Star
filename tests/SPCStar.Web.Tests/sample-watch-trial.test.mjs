import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
test('sample WATCH displays separate side/place status and recovery count', () => {
  const c = vm.createContext({ escapeHtml: text => String(text).replaceAll('<', '&lt;') });
  const start = source.indexOf('function sampleWatchStatusMarkup(');
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), c);
  const markup = c.sampleWatchStatusMarkup([
    { lane: 'Front / Place 1', isWatch: true, recoverySamples: 1, sampleCount: 4, detail: 'Near upper limit.' },
    { lane: 'Front / Place 2', isWatch: false, sampleCount: 4, detail: '' }
  ], 'Front');
  assert.match(markup, /Place 1: WATCH - Recovery 1\/2/);
  assert.match(markup, /Place 2: OK/);
  assert.match(markup, /is-watch/);
  assert.match(markup, /is-okay/);
  assert.match(c.sampleWatchStatusMarkup([{ lane: 'Back', sampleCount: 0 }], 'Back'), />NEW</);
});
test('saved-context updates refresh side warnings without rebuilding measurement inputs', () => {
  const start = source.indexOf('function updateSampleWatchStatuses(');
  const body = source.slice(start, source.indexOf('\nfunction ', start + 1));
  assert.match(body, /context\?\.sampleWatches/);
  assert.match(body, /group\.dataset\.sampleSide/);
  assert.match(body, /"sample-side-okay", lanes\.every\(lane => !lane\.isWatch && lane\.sampleCount > 0\)/);
  assert.doesNotMatch(body, /\.value\s*=|focus\(|renderVariables\(/);
});
