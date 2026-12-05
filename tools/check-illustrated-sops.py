"""Check the local illustrated SOP library; does not publish or change the app."""
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
import json
import re
import unicodedata

from docx import Document
from PIL import Image
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = ROOT / 'docs/sops/illustrated'
ROLES = ('operator', 'line-tech', 'qa', 'qa-read-only', 'system-manager')


def words(text):
    return Counter(re.findall(r'\w+', unicodedata.normalize('NFKC', text).lower()))


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []
        self.images = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'a' and attrs.get('href'):
            self.paths.append(attrs['href'])
        if tag == 'img':
            assert attrs.get('alt'), 'Screenshot requires alternative text'
            self.paths.append(attrs['src'])
            self.images.append(attrs['src'])


def check_html(path):
    parser = Links()
    parser.feed(path.read_text(encoding='utf-8'))
    for value in parser.paths:
        link = urlsplit(value)
        assert not link.scheme and not link.netloc, (path, value)
        target = (path.parent / unquote(link.path)).resolve()
        assert target.is_relative_to(ROOT / 'docs/sops'), (path, target)
        assert target.is_file(), (path, value)
    for value in parser.images:
        with Image.open(path.parent / value) as image:
            image.verify()
    return len(parser.images)


def main():
    manifest = json.loads((LIBRARY / 'manifest.json').read_text(encoding='utf-8'))
    expected = {(role, lang) for role in ROLES for lang in ('en', 'es')}
    assert len(manifest) == len(expected)
    assert {(item['role'], item['language']) for item in manifest} == expected
    check_html(LIBRARY / 'index.html')
    pages = 0
    for item in manifest:
        key = item['role'] + '-' + item['language']
        source = (LIBRARY / 'source' / (key + '.md')).read_text(encoding='utf-8')
        numbers = [int(value) for value in re.findall(r'^## (\d+)\.', source, re.M)]
        assert numbers == list(range(1, len(numbers) + 1)), (key, numbers)
        doc = Document(LIBRARY / item['word'])
        pdf = PdfReader(LIBRARY / item['pdf'])
        assert not pdf.is_encrypted and pdf.pages, key
        assert len(doc.inline_shapes) == item['figures'], key
        assert check_html(LIBRARY / (key + '.html')) == item['figures'], key
        original = '\n'.join(paragraph.text for paragraph in doc.paragraphs)
        exported = '\n'.join(page.extract_text() for page in pdf.pages)
        missing = words(original) - words(exported)
        assert not missing, (key, 'PDF text missing', missing)
        assert '1.4.10' in original and '1.4.10' in exported, key
        assert not re.search(r'[A-Z]:[\\/]|localhost:|Training(?:Operator|Manager)\s+password', original), key
        headings = [p.text for p in doc.paragraphs if p.style.name == 'Heading 1']
        assert [int(re.match(r'\d+', h)[0]) for h in headings] == numbers, key
        if item['role'] == 'qa-read-only':
            assert len(headings) == 8 and not any('Setup' in h or 'Archive' in h for h in headings), key
            assert 'Cert' in original and 'System Manager' in original, key
        pages += len(pdf.pages)
        print(f'{key}: {len(pdf.pages)} pages, {item["figures"]} screenshots; links and PDF text verified')
    print(f'PASS: 10 illustrated guides, {pages} PDF pages. Visual review is also required before delivery.')


if __name__ == '__main__':
    main()
