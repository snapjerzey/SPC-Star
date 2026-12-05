import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const modulePath = process.env.SPCSTAR_MARKED_MODULE;
const { marked } = await import(modulePath ? pathToFileURL(modulePath).href : 'marked');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const illustrations = JSON.parse(fs.readFileSync(path.join(root, 'docs/sops/illustrations.json'), 'utf8'));
const imageOutput = path.join(root, 'src/SPCStar.Api/wwwroot/sop-images');
fs.mkdirSync(imageOutput, { recursive: true });
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const sections = {
  sopEnglishBody: 'operator-en.md', sopSpanishBody: 'operator-es.md',
  lineTechSopEnglishBody: 'line-tech-en.md', lineTechSopSpanishBody: 'line-tech-es.md',
  qaSopEnglishBody: 'qa-en.md', qaSopSpanishBody: 'qa-es.md'
};
const content = {};
for (const [id, filename] of Object.entries(sections)) {
  const [, role, language] = filename.match(/^(.*)-(en|es)\.md$/);
  const figures = illustrations.figures[role];
  const tokens = marked.lexer(fs.readFileSync(path.join(root, 'docs/sops', filename), 'utf8'));
  const body = tokens.filter(t => t.type !== 'heading' || t.depth !== 1);
  let section = null;
  let figure = 0;
  const illustrated = [];
  const addFigures = () => {
    for (const name of figures[section] || []) {
      const imageName = `${name}.jpg`;
      fs.copyFileSync(path.join(root, 'docs/sops/images', imageName), path.join(imageOutput, imageName));
      const caption = illustrations.captions[name][language === 'es' ? 1 : 0];
      const label = `${language === 'es' ? 'Figura' : 'Figure'} ${++figure}. ${caption}`;
      illustrated.push({ type: 'html', text: `<figure class="sop-figure"><img src="/sop-images/${imageName}" alt="${escapeHtml(caption)}" loading="lazy"><figcaption>${escapeHtml(label)}</figcaption></figure>\n` });
    }
  };
  for (const token of body) {
    if (token.type === 'heading') {
      if (token.depth === 2) {
        addFigures();
        section = token.text.match(/^\d+/)?.[0];
      }
      token.depth += 1;
    }
    illustrated.push(token);
  }
  addFigures();
  content[id] = marked.parser(illustrated);
}
const output = path.join(root, '.tmp/sop-content.json');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(content, null, 2));
console.log(output);
