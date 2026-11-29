import { strToU8, zipSync, type Zippable } from 'fflate';
import { shamelaPage, shamelaTitle, type ShamelaBook } from '../../../shared/shamela-books';
import { arabicDigits, escapeText, renderFlatPage, spellSigns } from './shamela-markup';

/** One page of a Shamela book as the dataset gives it. */
export interface ShamelaPageText { volume: string | null; page: string | null; text: string; notes: string | null }

/** A page ready to be written: one printed page is one page of the EPUB. */
export interface EpubPage { id: string; volume: string | null; page: string | null; html: string; anchors: readonly number[] }
/** An entry of the contents. `page` is an EpubPage id; `anchor` a place inside it. */
export interface EpubEntry { text: string; page: string; anchor?: string; inner: EpubEntry[] }
export interface EpubBook { book: ShamelaBook; section: string; card: readonly string[]; pages: readonly EpubPage[]; contents: readonly EpubEntry[] }

const PER_FILE = 40;
const MAX_FLAT_CONTENTS = 5000;
const NAMES = { contents: 'المحتويات', card: 'بطاقة الكتاب', volume: 'الجزء', pages: 'الصفحات' };

/** The dataset's book card: each line repeats the rest of the card after its own field, so the next line shows where it ends. */
export function cardFields(text: string): string[] {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
  return lines.map((line, index) => { const rest = lines[index + 1]; return rest && line.endsWith(rest) ? line.slice(0, line.length - rest.length).trim() : line; }).filter(Boolean);
}
export const cardValue = (fields: readonly string[], name: string): string | undefined => fields.map(field => new RegExp(`^${name}\\s*:\\s*(.+)$`, 'su').exec(field)?.[1]?.trim()).find(Boolean);
const isCard = (page: ShamelaPageText): boolean => !page.page && /^القسم\s*:/u.test(page.text);

/** "ج ١ ص ١١٣", as it is cited. */
export function printedPage(volume: string | null, page: string | null): string {
  if (!page) return volume ? arabicDigits(volume) : '';
  return `${volume ? `${/^\d+$/u.test(volume) ? `ج ${arabicDigits(volume)}` : arabicDigits(volume)} ` : ''}ص ${arabicDigits(page)}`;
}

const shortened = (text: string): string => {
  const flat = text.replace(/\s+/gu, ' ').trim();
  if (flat.length <= 90) return flat;
  const cut = flat.slice(0, 90);
  return (cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut) + '…';
};

/** The dataset's rows as pages. Its cards become one, and its headings the contents by their first words. */
export function flatBook(book: ShamelaBook, section: string, rows: readonly ShamelaPageText[]): EpubBook {
  const many = new Set(rows.map(row => row.volume)).size > 1;
  const pages: EpubPage[] = [];
  const contents: EpubEntry[] = [];
  const firsts: EpubEntry[] = [];
  let card: string[] = [], mark = 0;
  let volume: string | null = null, open: EpubEntry | null = null;
  for (const row of rows) {
    if (isCard(row)) { if (!card.length) card = cardFields(row.text).map(arabicDigits); continue; }
    const id = String(pages.length + 1);
    if (many && row.volume && row.volume !== volume) {
      volume = row.volume;
      open = { text: /^\d+$/u.test(volume) ? `${NAMES.volume} ${arabicDigits(volume)}` : volume, page: id, inner: [] };
      contents.push(open);
      firsts.push(open);
    }
    const html = renderFlatPage(row.text, row.notes, line => {
      const anchor = `h-${++mark}`;
      (open?.inner ?? contents).push({ text: shortened(line), page: id, anchor, inner: [] });
      return anchor;
    });
    pages.push({ id, volume: many ? row.volume : null, page: row.page, html, anchors: [] });
  }
  return { book, section, card, pages, contents: mark > MAX_FLAT_CONTENTS ? firsts : contents };
}

export function shamelaEpub({ book, section, card, pages, contents }: EpubBook, made = new Date()): { data: Uint8Array; publisher?: string } {
  const title = shamelaTitle(book);
  const files: { name: string; body: string }[] = [];
  const fileName = (index: number) => `text-${String(index + 1).padStart(4, '0')}.xhtml`;
  const place = new Map<string, string>();
  const printed: { href: string; text: string }[] = [];
  // The entry a page falls under, for the reader's page footer.
  const running = new Map<string, string>();
  const note = (entries: readonly EpubEntry[]) => { for (const entry of entries) { running.set(entry.page, spellSigns(entry.text)); note(entry.inner); } };
  note(contents);
  const block = (html: string, label: string, page: string, id: string) => `<section id="pg-${escapeText(id)}" data-printed-page="${escapeText(label)}"${page ? ` data-label="${escapeText(page)}"` : ''}>\n${html}\n</section>`;
  files.push({ name: fileName(0), body: block([`<h1>${escapeText(title)}</h1>`, ...(book.author ? [`<p>${escapeText(book.author)}</p>`] : []), ...card.map(field => field === '—' ? '<hr/>' : `<p>${escapeText(field)}</p>`)].join('\n'), NAMES.card, NAMES.card, 'card') });
  let body: string[] = [], under = '';
  for (const [index, page] of pages.entries()) {
    place.set(page.id, fileName(files.length));
    under = running.get(page.id) ?? under;
    const label = printedPage(page.volume, page.page);
    if (label) printed.push({ href: `${fileName(files.length)}#pg-${page.id}`, text: label });
    body.push(block(page.html || '<p> </p>', label, under, page.id));
    if (body.length === PER_FILE || index === pages.length - 1) { files.push({ name: fileName(files.length), body: body.join('\n') }); body = []; }
  }
  const href = (entry: EpubEntry): string => `${place.get(entry.page) ?? fileName(0)}#${entry.anchor ?? `pg-${entry.page}`}`;
  const all: EpubEntry[] = contents.filter(entry => place.has(entry.page));
  const list = (entries: readonly EpubEntry[]): string => `<ol>\n${entries.map(entry => `<li><a href="${href(entry)}">${escapeText(spellSigns(entry.text))}</a>${entry.inner.length ? list(entry.inner) : ''}</li>`).join('\n')}\n</ol>`;
  const cardEntry = `<li><a href="${fileName(0)}#pg-card">${NAMES.card}</a></li>`;
  let order = 1;
  const point = (entry: EpubEntry): string => { const at = ++order; return `<navPoint id="n${at}" playOrder="${at}"><navLabel><text>${escapeText(spellSigns(entry.text))}</text></navLabel><content src="${href(entry)}"/>${entry.inner.map(point).join('')}</navPoint>`; };
  const document = (name: string, inner: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="ar" xml:lang="ar" dir="rtl"><head><meta charset="UTF-8"/><title>${escapeText(name)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>
${inner}
</body></html>`;
  const publisher = cardValue(card, 'الناشر');
  const identifier = `urn:shamela:${book.id}`;
  const zip: Zippable = { mimetype: [strToU8('application/epub+zip'), { level: 0 }] };
  zip['META-INF/container.xml'] = strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  zip['OEBPS/style.css'] = strToU8('body{line-height:1.9}section{break-after:page;page-break-after:always}p{margin:0 0 .5em;text-align:start}h1{text-align:center}h1,h3{line-height:1.7}h3{margin:.6em 0}sup{font-size:.7em;line-height:0}hr{border:0;border-top:1px solid;opacity:.5}small{font-size:.85em}section::after{content:attr(data-printed-page);display:block;text-align:center;font-size:.75em;opacity:.65}');
  for (const file of files) zip[`OEBPS/${file.name}`] = strToU8(document(title, file.body));
  zip['OEBPS/nav.xhtml'] = strToU8(document(NAMES.contents, `<nav epub:type="toc" id="toc"><h1>${NAMES.contents}</h1>${list(all).replace('<ol>\n', `<ol>\n${cardEntry}\n`)}</nav>${printed.length ? `<nav epub:type="page-list" hidden="hidden"><h2>${NAMES.pages}</h2><ol>${printed.map(entry => `<li><a href="${entry.href}">${escapeText(entry.text)}</a></li>`).join('')}</ol></nav>` : ''}`));
  zip['OEBPS/toc.ncx'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="ar" dir="rtl"><head><meta name="dtb:uid" content="${identifier}"/></head><docTitle><text>${escapeText(title)}</text></docTitle><navMap>
<navPoint id="n1" playOrder="1"><navLabel><text>${NAMES.card}</text></navLabel><content src="${fileName(0)}#pg-card"/></navPoint>
${all.map(point).join('\n')}
</navMap></ncx>`);
  zip['OEBPS/content.opf'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="ar" dir="rtl"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">${identifier}</dc:identifier><dc:title>${escapeText(title)}</dc:title><dc:language>ar</dc:language>${book.author ? `<dc:creator>${escapeText(book.author)}</dc:creator>` : ''}${publisher ? `<dc:publisher>${escapeText(publisher)}</dc:publisher>` : ''}${section ? `<dc:subject>${escapeText(section)}</dc:subject>` : ''}<dc:source>${shamelaPage(book.id)}</dc:source>${card.length ? `<dc:description>${escapeText(card.join('\n'))}</dc:description>` : ''}
<meta property="dcterms:modified">${made.toISOString().replace(/\.\d+Z$/u, 'Z')}</meta></metadata><manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>
${files.map((file, index) => `<item id="t${index + 1}" href="${file.name}" media-type="application/xhtml+xml"/>`).join('\n')}
</manifest><spine toc="ncx" page-progression-direction="rtl">${files.map((_, index) => `<itemref idref="t${index + 1}"/>`).join('')}</spine></package>`);
  return { data: zipSync(zip, { level: 6 }), publisher };
}
