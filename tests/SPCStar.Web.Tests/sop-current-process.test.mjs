import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../../src/SPCStar.Api/wwwroot/index.html', import.meta.url), 'utf8');
const sections = ['sopEnglishBody', 'sopSpanishBody', 'lineTechSopEnglishBody', 'lineTechSopSpanishBody', 'qaSopEnglishBody', 'qaSopSpanishBody'];

test('all six role/language SOPs include current correction, failure, entry, and history workflows', () => {
  for (const id of sections) {
    const start = html.indexOf(`<div id="${id}"`);
    assert.notEqual(start, -1, id);
    const end = html.indexOf('</div>', start);
    const body = html.slice(start, end);
    for (const term of ['2026', 'User Error', 'Machine', 'Tooling', 'Material', 'Clear Lock', 'End Failed Inspection']) {
      assert.ok(body.includes(term), `${id}: missing ${term}`);
    }
    assert.equal((body.match(/<ol>/g) || []).length, (body.match(/<\/ol>/g) || []).length, `${id}: lists`);
    assert.equal((body.match(/<li>/g) || []).length, (body.match(/<\/li>/g) || []).length, `${id}: list items`);
    assert.equal((body.match(/<p>/g) || []).length, (body.match(/<\/p>/g) || []).length, `${id}: paragraphs`);
    assert.ok(!body.includes('The lock-clear record becomes part of the job history'));
    assert.ok(!body.includes('El registro de liberación del bloqueo pasa a formar parte'));
    assert.ok(!body.includes('método de medición, deriva del proceso u otra causa'));
    assert.doesNotMatch(body, /Archon/i, `${id}: private account details`);
    if (!id.startsWith('qaSop')) {
      assert.doesNotMatch(body, /System Manager|system administrator/i, `${id}: production role scope`);
      assert.doesNotMatch(body, /Data &gt; (?:Ledger|Part Quality|Charts|Top Issues)|Export XLSX|Edit Lot/i, `${id}: no reporting permissions for production roles`);
      assert.ok(body.includes('Job History'), `${id}: inspection-side notes and responses`);
    }
    if (id === 'sopEnglishBody' || id === 'sopSpanishBody') {
      assert.doesNotMatch(body, /70306|Jaw Tab Center|Weld Nub|Keyence|Ledger|two or three digits|dos o tres dígitos/);
      const words = body.replace(/<figure[\s\S]*?<\/figure>/g, '').replace(/<[^>]*>/g, ' ').trim().split(/\s+/).length;
      assert.ok(words >= 800 && words < 2400, `${id}: provide a complete, readable walkthrough`);
      assert.doesNotMatch(body, /Ledger|Setup &gt; History/i, `${id}: operators do not have Data reporting access`);
      for (const term of ['Sign In', 'Load', 'Save Job Data', 'Machine Counter', 'Box #', 'Accept', 'Reject', 'Submit Inspection', 'Save Material Lot', 'Submit Note', 'Sign Out']) {
        assert.ok(body.includes(term), `${id}: missing ${term}`);
      }
    }
    const filenames = {
      sopEnglishBody: 'operator-en.md', sopSpanishBody: 'operator-es.md',
      lineTechSopEnglishBody: 'line-tech-en.md', lineTechSopSpanishBody: 'line-tech-es.md',
      qaSopEnglishBody: 'qa-en.md', qaSopSpanishBody: 'qa-es.md'
    };
    const reference = fs.readFileSync(new URL(`../../docs/sops/${filenames[id]}`, import.meta.url), 'utf8');
    for (const match of body.matchAll(/<(?:h3|p|li)>([\s\S]*?)<\/(?:h3|p|li)>/g)) {
      const text = match[1].replace(/<[^>]*>/g, '').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
        .replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();
      assert.ok(reference.includes(text), `${id}: stale project reference: ${text.slice(0, 70)}`);
    }
  }
});

test('QA includes the read-only Cert exception without adding certificate workflows to production SOPs', () => {
  for (const id of sections) {
    const start = html.indexOf(`<div id="${id}"`);
    const body = html.slice(start, html.indexOf('</div>', start));
    if (id.startsWith('qaSop')) {
      assert.match(body, /QA - Read only:/, id);
      assert.match(body, /Data &gt; Cert/, id);
      assert.match(body, /cannot enter inspections|No puede introducir inspecciones/, id);
      assert.match(body, /require regular QA access|requieren acceso QA regular/, id);
      for (const term of ['Preview COAs', 'Preview Weld Pin Cert', 'Generate Weld Pin Cert']) {
        assert.ok(body.includes(term), `${id}: missing certificate instruction ${term}`);
      }
    } else {
      assert.doesNotMatch(body, /Weld Pin|Keyence|Preview COAs|QF-E11[23]|certificat|certificad/i, id);
    }
  }
});

test('each in-app role and language includes its reviewed screenshots and packaged image files', () => {
  const counts = [8, 8, 4, 4, 9, 9];
  for (const [index, id] of sections.entries()) {
    const start = html.indexOf(`<div id="${id}"`);
    const body = html.slice(start, html.indexOf('</div>', start));
    const images = [...body.matchAll(/<img src="\/sop-images\/([^"]+)" alt="([^"]+)" loading="lazy">/g)];
    assert.equal(images.length, counts[index], id);
    assert.equal((body.match(/<figcaption>/g) || []).length, counts[index], id);
    for (const [, filename, alt] of images) {
      assert.ok(alt.length > 20, `${id}: meaningful screenshot description`);
      const served = fs.readFileSync(new URL(`../../src/SPCStar.Api/wwwroot/sop-images/${filename}`, import.meta.url));
      const reviewed = fs.readFileSync(new URL(`../../docs/sops/images/${filename}`, import.meta.url));
      assert.deepEqual(served, reviewed, `${id}: screenshot differs from reviewed original`);
    }
  }
});

test('the software offers only Operator, Line Tech and QA SOP choices', () => {
  const actions = html.match(/<div class="login-sop-actions">([\s\S]*?)<\/div>/)?.[1];
  assert.ok(actions, 'SOP choices exist');
  assert.deepEqual([...actions.matchAll(/<button id="([^"]+)"[^>]*>([^<]+)<\/button>/g)]
    .map(match => [match[1], match[2]]), [
    ['showGettingStartedButton', 'Operator SOP'],
    ['showLineTechSopButton', 'Line Tech SOP'],
    ['showQaSopButton', 'QA SOP']
  ]);
});

test('all role SOPs explain persistent lots, phase sequencing and submission confirmation', () => {
  for (const id of sections) {
    const start = html.indexOf(`<div id="${id}"`);
    const body = html.slice(start, html.indexOf('</div>', start));
    for (const term of ['Current lot', 'Material issue at job start', 'Submit Inspection', 'Sign Out']) {
      assert.ok(body.includes(term), `${id}: missing ${term}`);
    }
    assert.ok((body.match(/<h3>/g) || []).length >= 10, `${id}: missing workflow sections`);
    assert.doesNotMatch(body, /retained lock events orange|lockouts, lock-clear actions|drift, or rejected-attribute events/i);
  }
});

test('QA SOPs cover current review, rule configuration and maintenance controls', () => {
  for (const id of ['qaSopEnglishBody', 'qaSopSpanishBody']) {
    const start = html.indexOf(`<div id="${id}"`);
    const body = html.slice(start, html.indexOf('</div>', start));
    for (const term of ['Part Quality', 'Ledger', 'Job Notes', 'Top Issues', 'Export XLSX',
      'Cp/Cpk', 'Pp/Ppk', 'Save Custom Protocol', 'Directional Drift', 'Near Specification Limits',
      'Repeated Near-Limit Samples', 'Normal samples before OK', 'Save Part Inspection',
      'Save User', 'Save Machine', 'Edit Lot', 'Admin', 'Notes', 'Replied by', 'Send Response',
      'Change History', 'Show Changes', 'Export CSV', 'QA - Read only']) {
      assert.ok(body.includes(term), `${id}: missing ${term}`);
    }
  }
});

test('all SOPs cover actual counter offsets and session recovery without automatic resubmission', () => {
  for (const id of sections) {
    const start = html.indexOf(`<div id="${id}"`);
    const body = html.slice(start, html.indexOf('</div>', start));
    for (const term of ['December 4, 2026', 'Sign In Required', '2,100', '4,100', '8,100'].filter(term => !term.startsWith('December') || id.endsWith('EnglishBody'))) {
      assert.ok(body.includes(term), `${id}: missing ${term}`);
    }
  }
});

test('all SOPs cover first drilled serial entry, persistent upstream job data and own-counter correction', () => {
  for (const id of sections) {
    const start=html.indexOf(`<div id="${id}"`),body=html.slice(start,html.indexOf('</div>',start));
    for(const term of ['Serial Number / Box Number','NM Job #','Polisher Job #','Edit Machine Count','Save Count'])assert.ok(body.includes(term),`${id}: missing ${term}`);
    assert.doesNotMatch(body,/late inspection or Coil Change does not move|Late or extra inspections and Coil Change do not shift/);
  }
});

test('all current SOPs describe session-based own User Error correction and section results', () => {
  for (const id of sections) {
    const start=html.indexOf(`<div id="${id}"`),body=html.slice(start,html.indexOf('</div>',start));
    assert.match(body,/no additional password|no necesita otra contraseña/i,id);
    assert.match(body,/Front\/?(?: \/ )?Back|Front\/Back/,id);
    assert.match(body,/Result/,id);
    assert.doesNotMatch(body,/selects User Error, enters their own credentials|selecciona User Error, introduce sus credenciales/,id);
  }
});

test('QA SOP setup instructions match sampling controls and global rule setup', () => {
  for (const id of ['qaSopEnglishBody','qaSopSpanishBody']) {
    const start=html.indexOf(`<div id="${id}"`),body=html.slice(start,html.indexOf('</div>',start));
    for(const term of ['Sampling','Standard','Front / Back','Upper / Lower','Measurements / sample','Samples / section','Setup &gt; Rules'])assert.ok(body.includes(term),`${id}: ${term}`);
    assert.doesNotMatch(body,/Select the appropriate drift rule|Seleccione regla de deriva/);
  }
});

test('current project and IT instructions use the actual Archive location', () => {
  for(const filename of ['README.md','deploy/README.md','deploy/IT-SERVER-REFERENCE.md']) {
    const text=fs.readFileSync(new URL(`../../${filename}`,import.meta.url),'utf8');
    assert.ok(text.includes('Admin > Archive'),filename);
    assert.ok(!text.includes('Setup > Archive'),filename);
  }
});
