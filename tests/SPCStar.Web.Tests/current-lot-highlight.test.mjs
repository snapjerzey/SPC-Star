import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
test('current lot highlighting follows saved lot state after a material save', () => {
  const text = {};
  const label = { dataset: { materialPartNum: '50041', materialName: 'Contact A', lotIssued: 'false' },
    querySelector: () => text, closest: () => ({ querySelector: () => ({}) }) };
  let current = null;
  const c = vm.createContext({ document: { querySelectorAll: () => [label] }, currentMaterialLot: () => current });
  const start = source.indexOf('function updateCurrentMaterialLots(');
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), c);
  c.updateCurrentMaterialLots();
  assert.equal(label.dataset.lotIssued, 'false');
  assert.equal(text.textContent, 'Not issued');
  current = { newLotNum: 'LOT-123' };
  c.updateCurrentMaterialLots();
  assert.equal(label.dataset.lotIssued, 'true');
  assert.equal(text.textContent, 'LOT-123');
});

test('lot value is bold blue, with amber reserved for Not issued', () => {
  const css = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.current-material-lot strong\s*\{\s*color: #0b4f93;\s*font-weight: 800;/);
  assert.match(css, /\.current-material-lot\[data-lot-issued="false"\] strong\s*\{ color: #92400e;/);
  assert.match(source, /data-lot-issued="\$\{Boolean\(current\?\.newLotNum\)\}"/);
});
