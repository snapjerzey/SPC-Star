"""Build the illustrated, role-specific SOP library without changing the app."""
from pathlib import Path
from html import escape
import json
import re
import shutil

from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs/sops'
OUTPUT = SOURCE / 'illustrated'
IMAGES = SOURCE / 'images'
VERSION = '1.4.10'
ROLES = {'operator':'Operator', 'line-tech':'Line Tech', 'qa':'QA',
         'qa-read-only':'QA - Read Only', 'system-manager':'System Manager'}
LANGUAGES = {'en':'English', 'es':'Spanish'}
ROLE_SCOPE = {
    'operator':('Enter inspections and job notes. Correct your own entry mistakes. Ask a Line Tech to sign off a genuine failure.',
                'Introduzca inspecciones y notas. Corrija sus propios errores de entrada. Solicite al Line Tech aprobar una falla real.'),
    'line-tech':('Support inspection entry, correct authorized entry errors and sign off genuine failures. No Setup or separate Data reporting access.',
                 'Ayude con inspecciones, corrija errores autorizados y apruebe fallas reales. Sin Setup ni informes separados de Data.'),
    'qa':('Maintain setup, review/correct authorized records, respond to notes and create certs. No configuration imports or database maintenance.',
          'Mantenga configuración, revise/corrija registros autorizados, responda notas y cree certificados. Sin importaciones ni mantenimiento de base de datos.'),
    'qa-read-only':('Review/export Data and create certs. No inspection entry, record changes, setup maintenance, imports or Admin functions.',
                    'Consulte/exporte Data y cree certificados. Sin introducir/cambiar inspecciones, mantener configuración, importar ni usar Admin.'),
    'system-manager':('Perform QA functions and authorized imports, access administration and database maintenance. Confirm the environment before every maintenance action.',
                      'Realice funciones de QA e importaciones, administración de acceso y mantenimiento autorizados. Confirme el entorno antes de actuar.')
}
ILLUSTRATIONS = json.loads((SOURCE / 'illustrations.json').read_text(encoding='utf-8'))
FIGURES = {
    role: {int(section): names for section, names in sections.items()}
    for role, sections in ILLUSTRATIONS['figures'].items()
}
CAPTIONS = ILLUSTRATIONS['captions']


def prepare_source(role, language):
    return (SOURCE / f'{role}-{language}.md').read_text(encoding='utf-8')

def blocks(text):
    lines=text.splitlines(); result=[]; paragraph=[]
    def flush():
        if paragraph: result.append(('p',' '.join(paragraph)));paragraph.clear()
    for line in lines:
        if line.startswith('# '): continue
        if not line.strip(): flush();continue
        heading=re.match(r'^(#{2,3}) (.+)$',line)
        numbered=re.match(r'^\d+\. (.+)$',line)
        if heading:
            flush(); result.append(('h'+str(len(heading[1])-1),heading[2]))
        elif numbered:
            flush();result.append(('li',numbered[1]))
        else: paragraph.append(line.strip())
    flush(); return result

def add_numbering(document):
    numbering=document.part.numbering_part.element
    existing=[int(x.get(qn('w:abstractNumId'))) for x in numbering.findall(qn('w:abstractNum'))]
    aid=max(existing,default=0)+1
    abstract=OxmlElement('w:abstractNum');abstract.set(qn('w:abstractNumId'),str(aid))
    level=OxmlElement('w:lvl');level.set(qn('w:ilvl'),'0')
    for tag,value in [('start','1'),('numFmt','decimal'),('lvlText','%1.'),('lvlJc','left')]:
        child=OxmlElement('w:'+tag);child.set(qn('w:val'),value);level.append(child)
    ppr=OxmlElement('w:pPr');ind=OxmlElement('w:ind');ind.set(qn('w:left'),'270');ind.set(qn('w:hanging'),'270');ppr.append(ind);level.append(ppr)
    abstract.append(level);numbering.append(abstract)
    return aid

def new_list(document,aid):
    numbering=document.part.numbering_part.element
    ids=[int(x.get(qn('w:numId'))) for x in numbering.findall(qn('w:num'))]
    nid=max(ids,default=0)+1
    num=OxmlElement('w:num');num.set(qn('w:numId'),str(nid))
    ref=OxmlElement('w:abstractNumId');ref.set(qn('w:val'),str(aid));num.append(ref)
    override=OxmlElement('w:lvlOverride');override.set(qn('w:ilvl'),'0');start=OxmlElement('w:startOverride');start.set(qn('w:val'),'1');override.append(start);num.append(override)
    numbering.append(num);return nid

def numbered(document,text,nid):
    paragraph=document.add_paragraph(text)
    props=paragraph._p.get_or_add_pPr();numpr=OxmlElement('w:numPr')
    level=OxmlElement('w:ilvl');level.set(qn('w:val'),'0');num=OxmlElement('w:numId');num.set(qn('w:val'),str(nid));numpr.extend([level,num]);props.append(numpr)
    paragraph.paragraph_format.keep_together=True
    return paragraph

def caption(document,text):
    paragraph=document.add_paragraph(text,'Caption')
    paragraph.paragraph_format.keep_together=True
    return paragraph

def add_figure(document,name,language,index):
    path=IMAGES/f'{name}.jpg'
    assert path.is_file(),path
    image=Image.open(path)
    width=min(6.9,image.width/110)
    height=width*image.height/image.width
    if height>4.9: width*=4.9/height
    p=document.add_paragraph();p.paragraph_format.keep_with_next=True;p.paragraph_format.space_before=Pt(7)
    p.add_run().add_picture(str(path),width=Inches(width))
    pic=p._p.xpath('.//wp:docPr')[0];pic.set('descr',CAPTIONS[name][language=='es'])
    caption(document,('Figure ' if language=='en' else 'Figura ')+str(index)+'. '+CAPTIONS[name][language=='es'])

def make_document(role,language,source):
    document=Document();section=document.sections[0]
    section.page_width=Inches(8.5);section.page_height=Inches(11)
    section.top_margin=section.bottom_margin=Inches(.65)
    section.left_margin=section.right_margin=Inches(.8)
    for name,size in [('Normal',11),('Title',20),('Heading 1',14),('Heading 2',12),('Caption',9),('Header',8),('Footer',8)]:
        style=document.styles[name];style.font.name='Calibri';style.font.size=Pt(size);style.font.color.rgb=RGBColor(0,0,0)
        style.paragraph_format.line_spacing=1.05;style.paragraph_format.space_after=Pt(5)
        fonts=style.element.get_or_add_rPr().find(qn('w:rFonts'))
        if fonts is not None:
            for attr in ['asciiTheme','hAnsiTheme','eastAsiaTheme','cstheme']: fonts.attrib.pop(qn('w:'+attr),None)
        for border in list(style.element.iter(qn('w:pBdr'))):border.getparent().remove(border)
    if language == 'en' and role in ('line-tech', 'qa-read-only'):
        document.styles['Normal'].paragraph_format.space_after = Pt(3)
        document.styles['Normal'].paragraph_format.line_spacing = 1
    for name in ['Heading 1','Heading 2']:
        document.styles[name].paragraph_format.keep_with_next=True
        document.styles[name].paragraph_format.space_before=Pt(11)
    document.styles['Caption'].font.color.rgb=RGBColor.from_string('404040')
    document.styles['Caption'].font.italic=False
    title=f'SPC-Star {ROLES[role]} SOP'
    document.add_paragraph(title,'Title')
    meta=('English. Updated December 4, 2026.' if language=='en' else 'Español. Actualizado el 4 de diciembre de 2026.')
    document.add_paragraph(meta+f' SPC-Star {VERSION}.')
    p=document.add_paragraph();p.add_run('Role: ' if language=='en' else 'Acceso: ').bold=True;p.add_run(ROLE_SCOPE[role][language=='es'])
    document.add_paragraph('Screenshots use fictitious TRAIN examples. Follow the requirements for your assigned part; do not copy these example values.' if language=='en' else 'Las capturas usan ejemplos TRAIN ficticios. Siga los requisitos de su pieza; no copie estos valores de ejemplo.')
    parsed=blocks(source)
    document.add_paragraph('Sections' if language=='en' else 'Secciones','Heading 2')
    for tag,text in parsed:
        if tag=='h1':
            p=document.add_paragraph(text);p.paragraph_format.space_after=Pt(1);p.paragraph_format.line_spacing=1
            for r in p.runs:r.font.size=Pt(9.5)
    aid=add_numbering(document);nid=None;prior=None;current=None;figure=0
    def figures():
        nonlocal figure
        if current is not None:
            for name in FIGURES[role].get(current,[]):
                figure+=1;add_figure(document,name,language,figure)
    for tag,text in parsed:
        if tag=='h1':
            figures();current=int(re.match(r'(\d+)',text)[1]);document.add_paragraph(text,'Heading 1');nid=None
        elif tag=='h2':document.add_paragraph(text,'Heading 2');nid=None
        elif tag=='li':
            if prior!='li':nid=new_list(document,aid)
            numbered(document,text,nid)
        else:
            if current is not None:document.add_paragraph(text)
            nid=None
        prior=tag
    figures()
    section.header.paragraphs[0].text=title+'  '+LANGUAGES[language]
    footer=section.footer.paragraphs[0];footer.add_run(f'SPC-Star {VERSION}. '+('Page ' if language=='en' else 'Página '))
    field=OxmlElement('w:fldSimple');field.set(qn('w:instr'),'PAGE');footer._p.append(field)
    document.core_properties.title=title+' - '+LANGUAGES[language]
    document.core_properties.author='';document.core_properties.subject='Role-specific illustrated operating procedure'
    document.core_properties.comments='';document.core_properties.keywords='SPC-Star, SOP, '+ROLES[role]
    path=OUTPUT/(title+' - '+LANGUAGES[language]+'.docx')
    document.save(path)
    return path,figure

def html_guide(role,language,source):
    title=f'SPC-Star {ROLES[role]} SOP - {LANGUAGES[language]}'
    parts=[f'<h1>{escape(title)}</h1>',f'<p class="meta">SPC-Star {VERSION}. December 4, 2026.</p>',f'<p>{escape(ROLE_SCOPE[role][language=="es"])}</p>',
           '<p class="meta">Training screenshots use fictitious examples. Las capturas usan ejemplos ficticios.</p>']
    current=None;listing=False;fig=0
    def figures():
        nonlocal fig
        for name in FIGURES[role].get(current,[]):
            fig+=1;parts.append(f'<figure><img src="../images/{name}.jpg" alt="{escape(CAPTIONS[name][language=="es"],quote=True)}"><figcaption>{fig}. {escape(CAPTIONS[name][language=="es"])}</figcaption></figure>')
    for tag,text in blocks(source):
        if tag!='li' and listing:parts.append('</ol>');listing=False
        if tag=='h1':
            if current is not None:figures()
            current=int(re.match(r'(\d+)',text)[1]);parts.append(f'<h2>{escape(text)}</h2>')
        elif tag=='h2':parts.append(f'<h3>{escape(text)}</h3>')
        elif tag=='li':
            if not listing:parts.append('<ol>');listing=True
            parts.append(f'<li>{escape(text)}</li>')
        else:parts.append(f'<p>{escape(text)}</p>')
    if listing:parts.append('</ol>')
    figures()
    return '<!doctype html><html lang="'+language+'"><meta charset="utf-8"><title>'+escape(title)+'</title><style>'+CSS+'</style><main><p><a href="index.html">SOP Library</a></p>'+''.join(parts)+'</main></html>'

CSS='body{margin:0;font:16px/1.5 Calibri,Arial,sans-serif;color:#161616;background:#fff}main{max-width:960px;margin:auto;padding:32px}h1{font-size:28px}h2{font-size:22px;margin-top:30px}h3{font-size:18px}li{margin:8px 0}figure{margin:24px 0;break-inside:avoid}img{max-width:100%;height:auto;border:1px solid #ddd}figcaption,.meta{font-size:14px;color:#444}a{color:#005a85}table{border-collapse:collapse;width:100%}td,th{padding:12px;border-bottom:1px solid #ddd;text-align:left}nav{margin:16px 0}@media print{main{padding:0}a{color:inherit}h2,h3{break-after:avoid}}'

def main():
    OUTPUT.mkdir(exist_ok=True);(OUTPUT/'source').mkdir(exist_ok=True)
    manifest=[]
    for role in ROLES:
        for language in LANGUAGES:
            source=prepare_source(role,language)
            (OUTPUT/'source'/f'{role}-{language}.md').write_text(source,encoding='utf-8')
            path,figures=make_document(role,language,source)
            (OUTPUT/f'{role}-{language}.html').write_text(html_guide(role,language,source),encoding='utf-8')
            manifest.append({'role':role,'language':language,'word':path.name,'pdf':path.with_suffix('.pdf').name,'figures':figures})
            print(path.name,figures,'figures')
    rows=[]
    for role,label in ROLES.items():
        cells=[]
        for lang in LANGUAGES:
            item=next(i for i in manifest if i['role']==role and i['language']==lang)
            cells.append(f'<td><a href="{role}-{lang}.html">Read</a> &nbsp; <a href="{escape(item["word"],quote=True)}">Word</a> &nbsp; <a href="{escape(item["pdf"],quote=True)}">PDF</a></td>')
        rows.append(f'<tr><th>{escape(label)}</th>'+''.join(cells)+'</tr>')
    index='<!doctype html><html lang="en"><meta charset="utf-8"><title>SPC-Star SOP Library</title><style>'+CSS+'</style><main><h1>SPC-Star SOP Library</h1><p>Illustrated instructions for all five access levels. Updated December 4, 2026. Software reference: 1.4.10.</p><p>Choose your role and language. The Word and PDF copies contain the same procedures and training screenshots. Los controles conservan sus nombres en inglés, como aparecen en SPC-Star.</p><table><tr><th>Role</th><th>English</th><th>Español</th></tr>'+''.join(rows)+'</table><p class="meta">Screenshots contain fictitious TRAIN examples, not production requirements. These documents do not approve product or replace controlled inspection sheets.</p></main></html>'
    (OUTPUT/'index.html').write_text(index,encoding='utf-8')
    (OUTPUT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')

if __name__=='__main__':main()
