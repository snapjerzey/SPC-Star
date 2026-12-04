import fs from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

test('job selection fields and Load retain their natural order in a six-track desktop row', () => {
  const html = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/index.html', import.meta.url), 'utf8');
  const form = html.slice(html.indexOf('<form id="contextForm"'), html.indexOf('</form>', html.indexOf('<form id="contextForm"')));
  const positions = ['id="jobNum"', 'id="resourceId"', 'id="partNum"', 'id="operationCode"', 'id="inspectionPhase"', 'id="loadInspectionButton"'].map(token => form.indexOf(token));
  assert.ok(positions.every(p => p >= 0));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  const css = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/styles.css', import.meta.url), 'utf8');
  const desktop = css.match(/#contextForm\s*\{\s*grid-template-columns:([^;]+);/)[1];
  assert.equal((desktop.match(/minmax\(/g) || []).length, 5);
  assert.match(desktop, /auto\s*$/);
  for (const [width, tracks] of [[1000, 'repeat(3, minmax(0, 1fr))'], [700, 'repeat(2, minmax(0, 1fr))'], [560, 'minmax(0, 1fr)']]) {
    assert.ok(css.includes(`@media (max-width: ${width}px) {\n  #contextForm { grid-template-columns: ${tracks}; }`) ||
      css.includes(`@media (max-width: ${width}px) {\r\n  #contextForm { grid-template-columns: ${tracks}; }`));
  }
});
