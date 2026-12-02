import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/app.js', import.meta.url), 'utf8');
test('password warnings follow Caps Lock, disappear on blur, and do not affect input values', () => {
  const listeners = {}, windowListeners = {}, warnings = [];
  const c = vm.createContext({
    document: {
      addEventListener: (name, handler) => { listeners[name] = handler; },
      createElement: () => ({ setAttribute() {} }),
      querySelectorAll: () => warnings
    },
    window: { addEventListener: (name, handler) => { windowListeners[name] = handler; } }
  });
  const start = source.indexOf('function initializePasswordCapsLockWarnings(');
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), c);
  c.initializePasswordCapsLockWarnings();
  const attrs = { 'aria-describedby': 'existing-help' };
  const password = { value: 'unchanged', matches: () => true,
    getAttribute: name => attrs[name], setAttribute: (name, value) => { attrs[name] = value; },
    insertAdjacentElement: (where, warning) => warnings.push(warning) };
  const event = (type, caps) => ({ type, target: password, getModifierState: key => key === 'CapsLock' && caps });
  listeners.focusin(event('focusin', false));
  assert.equal(warnings[0].hidden, true);
  listeners.keydown(event('keydown', true));
  assert.equal(warnings[0].hidden, false);
  assert.equal(warnings[0].textContent, 'Caps Lock is on');
  assert.match(attrs['aria-describedby'], /^existing-help caps-lock-warning-/);
  listeners.keyup(event('keyup', false));
  assert.equal(warnings[0].hidden, true);
  listeners.keydown(event('keydown', true));
  listeners.focusout(event('focusout', true));
  assert.equal(warnings[0].hidden, true);
  listeners.keydown(event('keydown', true));
  windowListeners.blur();
  assert.equal(warnings[0].hidden, true);
  assert.equal(warnings.length, 1);
  assert.equal(password.value, 'unchanged');
  listeners.keydown({ type: 'keydown', target: { matches: () => false } });
  assert.equal(warnings.length, 1);
});

test('Caps Lock warning is initialized and styled as a compact hint', () => {
  assert.match(source, /\ninitializePasswordCapsLockWarnings\(\);/);
  const css = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.caps-lock-warning\s*\{\s*font-size: 12px;/);
});
