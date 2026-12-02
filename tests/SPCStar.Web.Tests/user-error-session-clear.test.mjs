import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
function fixture(category, owner) {
  const controls = new Map();
  const control = id => {
    if (!controls.has(id)) {
      const hidden = new Set();
      const label = { classList: { toggle: (name, on) => on ? hidden.add(name) : hidden.delete(name) }, hidden };
      controls.set(id, { value: '', classList: { toggle() {} }, closest: () => label });
    }
    return controls.get(id);
  };
  control('causeCategory').value = category;
  const c = vm.createContext({ state: { user: { userName: 'operator1' }, activeLock: { operatorUserId: owner } },
    $: control, hasPermission: () => false });
  for (const name of ['userErrorUsesSignedInSession', 'updateLockCategoryActions']) {
    const start = source.indexOf(`function ${name}(`);
    vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), c);
  }
  return { c, control };
}
test('own User Error hides redundant credentials; real failure signoff and assistance retain them', () => {
  for (const [category, owner, hidden] of [['', 'operator1', true], ['User Error', 'operator1', true], ['User Error', 'another', false],
    ['Machine', 'operator1', false], ['Tooling', 'operator1', false], ['Material', 'operator1', false]]) {
    const { c, control } = fixture(category, owner); c.updateLockCategoryActions();
    assert.equal(control('overridePassword').closest().hidden.has('hidden'), hidden);
    assert.equal(control('overrideUserName').closest().hidden.has('hidden'), hidden);
    assert.equal(control('overridePassword').value, '');
  }
});
test('clear endpoint uses validated session identity and own-entry payload sends no password', () => {
  const api = fs.readFileSync(new URL('../../src/SPCStar.Api/Program.cs', import.meta.url), 'utf8');
  const endpoint = api.slice(api.indexOf('app.MapPost("/alerts/{alertId:guid}/override"'), api.indexOf('app.MapPost("/inspection-frequency/evaluate"'));
  assert.match(endpoint, /auth\.ValidateSession\(actor,/);
  assert.match(endpoint, /authenticatedUserName: actor/);
  assert.match(source, /overrideUserName: useSession \? state\.user\.userName/);
  assert.match(source, /overridePassword: useSession \? ""/);
});
