import fs from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

test('enabled main tabs and subtabs use white lettering on dark hover backgrounds, including active tabs', () => {
  const css = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/styles.css', import.meta.url), 'utf8');
  const rule = css.match(/button\.tab:hover:not\(:disabled\),\s*button\.setup-nav-button:hover:not\(:disabled\)\s*\{([^}]+)\}/);
  assert.ok(rule);
  assert.match(rule[1], /color:\s*#ffffff;/);
  assert.match(rule[1], /background:\s*linear-gradient\(180deg, var\(--primary-dark\), #041f42\);/);
  assert.doesNotMatch(rule[0], /:not\(\.active\)/);
});
