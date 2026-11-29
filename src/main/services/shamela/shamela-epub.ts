import { strToU8, zipSync, type Zippable } from 'fflate';
import { shamelaPage, shamelaTitle, type ShamelaBook } from '../../../shared/shamela-books';

/** One page of a Shamela book, as the dataset gives it. */
export interface ShamelaPageText { volume: string | null; page: string | null; text: string; notes: string | null }

/** Shamela puts this before every heading. It does not say where the heading ends, so no text is ever set apart as one. */
const HEADING = /[‌‍]+(?: [‌‍]+)+/gu;
const MAX_CONTENTS = 5000;
const NAMES = { contents: 'المحتويات', card: 'بطاقة الكتاب', volume: 'الجزء', page: 'صفحة', pages: 'الصفحات', notes: 'الحواشي' };

// Characters XML cannot hold are the only ones left out.
const escape = (text: string): string => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/gu, '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

/** The book card: each line repeats the rest of the card after its own field, so the line after it marks where the field ends. */
export function cardFields(text: string): string[] {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
  return lines.map((line, index) => { const rest = lines[index + 1]; return rest && line.endsWith(rest) ? line.slice(0, line.length - rest.length).trim() : line; }).filter(Boolean);
}
const isCard = (page: ShamelaPageText): boolean => !page.page && /^القسم\s*:/u.test(page.text);
export const cardValue = (fields: string[], name: string): string | undefined => fields.map(field => new RegExp(`^${name}\\s*:\\s*(.+)$`, 'su').exec(field)?.[1]?.trim()).find(Boolean);

const label = (text: string): string => {
  const flat = text.replace(/\s+/gu, ' ').trim();
  if (flat.length <= 90) return flat;
  const cut = flat.slice(0, 90);
  return (cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut) + '…';
};

interface Entry { file: string; id: string; text: string; volume: string }

export function shamelaEpub(book: ShamelaBook, section: string, pages: ShamelaPageText[], made = new Date()): { data: Uint8Array; publisher?: string } {
  const many = book.volumes > 1;
  const title = shamelaTitle(book);
  const files: { name: string; body: string }[] = [];
  const contents: Entry[] = [];
  const printed: { file: string; id: string; text: string }[] = [];
  let card: string[] = [];
  let body: string[] = [];
  let held = 0, volume: string | null = null, started = false, mark = 0;
  const fileName = () => `text-${String(files.length + 1).padStart(4, '0')}.xhtml`;
  const close = () => {
    if (!body.length) return;
    files.push({ name: fileName(), body: body.join('\n') });
    body = [];
    held = 0;
  };
  const line = (text: string, kind = '', id = '') => body.push(`<p${kind && ` class="${kind}"`}${id && ` id="${id}"`}>${escape(text)}</p>`);
  for (const page of pages) {
    if (isCard(page)) {
      const fields = cardFields(page.text);
      // Every volume carries the card again; a card that says something else is kept.
      if (!card.length) card = fields;
      if (fields.join('\n') === card.join('\n') && started) continue;
      if (!started) {
        body.push(`<h1>${escape(title)}</h1>`);
        contents.push({ file: fileName(), id: '', text: NAMES.card, volume: '' });
      }
      for (const field of fields) line(field);
      started = true;
      close();
      continue;
    }
    started = true;
    const opens = /^[‌‍]/u.test(page.text);
    const turned = many && page.volume !== volume;
    if (turned || held >= 120 || (held >= 40 && opens)) close();
    if (turned) {
      const name = page.volume && /^\d+$/u.test(page.volume) ? `${NAMES.volume} ${page.volume}` : page.volume ?? '';
      if (name) {
        body.push(`<h1>${escape(name)}</h1>`);
        contents.push({ file: fileName(), id: '', text: name, volume: page.volume ?? '' });
      }
    }
    volume = page.volume;
    held++;
    if (page.page) {
      const name = many && page.volume ? `${page.volume}/${page.page}` : page.page;
      const id = `p${printed.length + 1}`;
      printed.push({ file: fileName(), id, text: name });
      body.push(`<p class="page" id="${id}" epub:type="pagebreak" role="doc-pagebreak" aria-label="${NAMES.page} ${escape(name)}">[${many && page.volume ? `ج ${escape(page.volume)} ` : ''}ص ${escape(page.page)}]</p>`);
    }
    const parts = page.text.split(HEADING);
    const headed = HEADING.test(page.text);
    HEADING.lastIndex = 0;
    parts.forEach((part, index) => {
      const lines = part.split('\n').map(text => text.trim()).filter(Boolean);
      if (!lines.length) return;
      if (headed && index > 0) {
        const id = `h${++mark}`;
        contents.push({ file: fileName(), id, text: label(lines[0]), volume: many ? page.volume ?? '' : '' });
        line(lines[0], 'section', id);
      } else line(lines[0]);
      for (const text of lines.slice(1)) line(text);
    });
    if (page.notes) {
      body.push(`<hr class="rule"/><aside class="notes" aria-label="${NAMES.notes}">`);
      // The dataset numbers the notes itself; the printed number in brackets says the same.
      for (const note of page.notes.split('\n').map(text => text.trim()).filter(Boolean)) line(note.replace(/^\d+\. (?=\(\s*[\d٠-٩]+\s*\))/u, ''));
      body.push('</aside>');
    }
  }
  close();
  const first = new Set<string>();
  const listed = contents.length <= MAX_CONTENTS ? contents : contents.filter(entry => !first.has(entry.file) && first.add(entry.file));
  const link = (entry: { file: string; id: string; text: string }) => `<a href="${entry.file}${entry.id && `#${entry.id}`}">${escape(entry.text)}</a>`;
  const groups: { head: Entry; inner: Entry[] }[] = [];
  for (const entry of listed) {
    const open = groups[groups.length - 1];
    if (entry.id && entry.volume && open && open.head.volume === entry.volume && !open.head.id) open.inner.push(entry);
    else groups.push({ head: entry, inner: [] });
  }
  if (!groups.length && files.length) groups.push({ head: { file: files[0].name, id: '', text: title, volume: '' }, inner: [] });
  const publisher = cardValue(card, 'الناشر');
  const address = shamelaPage(book.id);
  const identifier = `urn:shamela:${book.id}`;
  const modified = made.toISOString().replace(/\.\d+Z$/u, 'Z');
  const document = (name: string, inner: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ar" xml:lang="ar" dir="rtl"><head><meta charset="UTF-8"/><title>${escape(name)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>
${inner}
</body></html>`;
  const zip: Zippable = { mimetype: [strToU8('application/epub+zip'), { level: 0 }] };
  zip['META-INF/container.xml'] = strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  zip['OEBPS/style.css'] = strToU8('body{line-height:1.9}p{margin:0 0 .6em;text-align:start}h1{text-align:center;line-height:1.7}.section{margin-top:1.4em;border-top:1px solid;padding-top:.6em}.page{margin:1.2em 0 .4em;text-align:center;font-size:.75em;opacity:.65}.notes{margin:.8em 0;font-size:.85em}.rule{width:30%;margin-inline:0 auto}');
  for (const file of files) zip[`OEBPS/${file.name}`] = strToU8(document(title, file.body));
  const list = groups.map(group => `<li>${link(group.head)}${group.inner.length ? `<ol>${group.inner.map(entry => `<li>${link(entry)}</li>`).join('')}</ol>` : ''}</li>`).join('\n');
  zip['OEBPS/nav.xhtml'] = strToU8(document(NAMES.contents, `<nav epub:type="toc" id="toc"><h1>${NAMES.contents}</h1><ol>
${list}
</ol></nav>${printed.length ? `<nav epub:type="page-list" hidden="hidden"><h2>${NAMES.pages}</h2><ol>${printed.map(entry => `<li>${link(entry)}</li>`).join('')}</ol></nav>` : ''}`));
  let order = 0;
  const point = (entry: Entry, inner = ''): string => `<navPoint id="n${++order}" playOrder="${order}"><navLabel><text>${escape(entry.text)}</text></navLabel><content src="${entry.file}${entry.id && `#${entry.id}`}"/>${inner}</navPoint>`;
  zip['OEBPS/toc.ncx'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="ar" dir="rtl"><head><meta name="dtb:uid" content="${identifier}"/><meta name="dtb:depth" content="2"/></head><docTitle><text>${escape(title)}</text></docTitle><navMap>
${groups.map(group => { const at = order + 1; order = at; const inner = group.inner.map(entry => point(entry)).join(''); return `<navPoint id="n${at}" playOrder="${at}"><navLabel><text>${escape(group.head.text)}</text></navLabel><content src="${group.head.file}${group.head.id && `#${group.head.id}`}"/>${inner}</navPoint>`; }).join('\n')}
</navMap></ncx>`);
  zip['OEBPS/content.opf'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="ar" dir="rtl"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">${identifier}</dc:identifier><dc:title>${escape(title)}</dc:title><dc:language>ar</dc:language>${book.author ? `<dc:creator>${escape(book.author)}</dc:creator>` : ''}${publisher ? `<dc:publisher>${escape(publisher)}</dc:publisher>` : ''}${section ? `<dc:subject>${escape(section)}</dc:subject>` : ''}<dc:source>${address}</dc:source>${card.length ? `<dc:description>${escape(card.join('\n'))}</dc:description>` : ''}
<meta property="dcterms:modified">${modified}</meta></metadata><manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>
${files.map((file, index) => `<item id="t${index + 1}" href="${file.name}" media-type="application/xhtml+xml"/>`).join('\n')}
</manifest><spine toc="ncx" page-progression-direction="rtl">${files.map((_, index) => `<itemref idref="t${index + 1}"/>`).join('')}</spine></package>`);
  return { data: zipSync(zip, { level: 6 }), publisher };
}
