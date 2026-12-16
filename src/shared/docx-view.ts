import * as fflate from 'fflate';

export interface DocxCoreMetadata {
  title?: string;
  creator?: string;
  subject?: string;
  description?: string;
  language?: string;
  plainTextPreview?: string;
}

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function xmlTagText(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tag}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tag}>`, 'i');
  const m = xml.match(re);
  if (!m) return undefined;
  const cleaned = decodeXmlEntities(m[1].replace(/<[^>]+>/g, '')).trim();
  return cleaned || undefined;
}

function mediaMimeForPath(entryPath: string): string {
  const lower = entryPath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'application/octet-stream';
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function parseRelationships(xml: string): Map<string, { target: string; type: string; external: boolean }> {
  const map = new Map<string, { target: string; type: string; external: boolean }>();
  const re = /<Relationship\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1];
    const id = attrs.match(/\bId="([^"]+)"/i)?.[1];
    const target = attrs.match(/\bTarget="([^"]+)"/i)?.[1];
    const type = attrs.match(/\bType="([^"]+)"/i)?.[1] ?? '';
    const external = /\bTargetMode="External"/i.test(attrs);
    if (id && target) map.set(id, { target: decodeXmlEntities(target), type, external });
  }
  return map;
}

function parseHeadingStyles(stylesXml: string): Map<string, number> {
  const headings = new Map<string, number>();
  const styleRe = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/gi;
  let m: RegExpExecArray | null;
  while ((m = styleRe.exec(stylesXml)) !== null) {
    const attrs = m[1];
    const body = m[2];
    const styleId = attrs.match(/\bw:styleId="([^"]+)"/i)?.[1];
    if (!styleId) continue;
    const outlineMatch = body.match(/<w:outlineLvl\b[^>]*\bw:val="(\d+)"/i);
    if (outlineMatch) {
      const lvl = Math.min(6, Math.max(1, parseInt(outlineMatch[1], 10) + 1));
      headings.set(styleId.toLowerCase(), lvl);
      continue;
    }
    const nameMatch = body.match(/<w:name\b[^>]*\bw:val="([^"]+)"/i)?.[1] ?? '';
    const hMatch = nameMatch.match(/^heading\s*(\d)$/i) || styleId.match(/^heading\s*(\d)$/i);
    if (hMatch) {
      headings.set(styleId.toLowerCase(), Math.min(6, Math.max(1, parseInt(hMatch[1], 10))));
    }
  }
  return headings;
}

function extractParagraphPlainText(pXml: string): string {
  const parts: string[] = [];
  const tokenRe = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(pXml)) !== null) {
    if (m[1] !== undefined) parts.push(decodeXmlEntities(m[1]));
    else if (/^<w:tab/i.test(m[0])) parts.push('\t');
    else parts.push('\n');
  }
  return parts.join('');
}

function extractPlainTextFromFiles(files: Record<string, Uint8Array>): string {
  const docBytes = files['word/document.xml'];
  if (!docBytes) return '';
  const xml = fflate.strFromU8(docBytes);
  const paragraphs: string[] = [];
  const pRe = /<w:p(?:\s+[^>]*)?>([\s\S]*?)<\/w:p>/gi;
  let m: RegExpExecArray | null;
  while ((m = pRe.exec(xml)) !== null) {
    const txt = extractParagraphPlainText(m[1]).trim();
    if (txt) paragraphs.push(txt);
  }
  return paragraphs.join('\n\n');
}

export function extractDocxPlainText(bytes: Uint8Array): string {
  return extractPlainTextFromFiles(fflate.unzipSync(bytes));
}

export function extractDocxCoreMetadata(bytes: Uint8Array): DocxCoreMetadata {
  const files = fflate.unzipSync(bytes);
  const meta: DocxCoreMetadata = {};
  const coreBytes = files['docProps/core.xml'];
  if (coreBytes) {
    const coreXml = fflate.strFromU8(coreBytes);
    meta.title = xmlTagText(coreXml, 'title');
    meta.creator = xmlTagText(coreXml, 'creator');
    meta.subject = xmlTagText(coreXml, 'subject');
    meta.description = xmlTagText(coreXml, 'description');
    meta.language = xmlTagText(coreXml, 'language');
  }
  const plain = extractPlainTextFromFiles(files);
  if (plain) meta.plainTextPreview = plain.slice(0, 4000);
  return meta;
}

function renderRun(
  runXml: string,
  rels: Map<string, { target: string; type: string; external: boolean }>,
  files: Record<string, Uint8Array>,
): string {
  const rPr = runXml.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i)?.[1] ?? '';
  const isBold = /<w:b(?:\s+[^>]*val="(?!0|false)[^"]*"|\s*\/)?>/i.test(rPr) && !/<w:b\b[^>]*val="(?:0|false)"/i.test(rPr);
  const isItalic = /<w:i(?:\s+[^>]*val="(?!0|false)[^"]*"|\s*\/)?>/i.test(rPr) && !/<w:i\b[^>]*val="(?:0|false)"/i.test(rPr);
  const isUnderline = /<w:u\b[^>]*>/i.test(rPr) && !/<w:u\b[^>]*val="none"/i.test(rPr);
  const isStrike = /<w:strike(?:\s+[^>]*val="(?!0|false)[^"]*"|\s*\/)?>/i.test(rPr) && !/<w:strike\b[^>]*val="(?:0|false)"/i.test(rPr);
  const vertAlign = rPr.match(/<w:vertAlign\b[^>]*\bw:val="([^"]+)"/i)?.[1]?.toLowerCase();
  const colorVal = rPr.match(/<w:color\b[^>]*\bw:val="([0-9a-fA-F]{6})"/i)?.[1];
  const szVal = rPr.match(/<w:sz\b[^>]*\bw:val="(\d+)"/i)?.[1];
  const highlightVal = rPr.match(/<w:highlight\b[^>]*\bw:val="([a-zA-Z]+)"/i)?.[1];

  const pieces: string[] = [];
  const innerRe = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b([^>]*)\/>|<a:blip\b[^>]*r:embed="([^"]+)"[^>]*\/?>|<v:imagedata\b[^>]*r:id="([^"]+)"[^>]*\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = innerRe.exec(runXml)) !== null) {
    if (m[1] !== undefined) {
      pieces.push(escapeHtml(decodeXmlEntities(m[1])));
    } else if (/^<w:tab/i.test(m[0])) {
      pieces.push('&emsp;');
    } else if (/^<w:br/i.test(m[0])) {
      if (/\bw:type="page"/i.test(m[2] ?? '')) {
        pieces.push('<div class="docx-page-break"></div>');
      } else {
        pieces.push('<br/>');
      }
    } else {
      const rId = m[3] || m[4];
      const rel = rId ? rels.get(rId) : undefined;
      if (rel && !rel.external) {
        const mediaPath = rel.target.startsWith('/')
          ? rel.target.slice(1)
          : `word/${rel.target.replace(/^\.\//, '')}`;
        const imgBytes = files[mediaPath];
        if (imgBytes) {
          const mime = mediaMimeForPath(mediaPath);
          pieces.push(`<img class="docx-img" src="data:${mime};base64,${bytesToBase64(imgBytes)}" alt="" />`);
        }
      }
    }
  }

  let html = pieces.join('');
  if (!html) return '';
  if (isBold) html = `<strong>${html}</strong>`;
  if (isItalic) html = `<em>${html}</em>`;
  if (isUnderline) html = `<u>${html}</u>`;
  if (isStrike) html = `<s>${html}</s>`;
  if (vertAlign === 'superscript') html = `<sup>${html}</sup>`;
  if (vertAlign === 'subscript') html = `<sub>${html}</sub>`;

  const styles: string[] = [];
  if (colorVal && colorVal.toLowerCase() !== '000000') styles.push(`color:#${colorVal}`);
  if (szVal) {
    const pt = Math.max(8, Math.min(48, parseInt(szVal, 10) / 2));
    styles.push(`font-size:${pt}pt`);
  }
  if (highlightVal && highlightVal.toLowerCase() !== 'none') {
    const safeColor = highlightVal.toLowerCase().replace(/[^a-z]/g, '');
    if (safeColor) styles.push(`background-color:${safeColor};padding:0 2px;border-radius:2px`);
  }
  if (styles.length > 0) {
    html = `<span style="${styles.join(';')}">${html}</span>`;
  }
  return html;
}

function renderParagraph(
  pXml: string,
  rels: Map<string, { target: string; type: string; external: boolean }>,
  files: Record<string, Uint8Array>,
  headingStyles: Map<string, number>,
  defaultDir: 'rtl' | 'ltr',
): string {
  const pPr = pXml.match(/<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>/i)?.[1] ?? '';
  const styleId = pPr.match(/<w:pStyle\b[^>]*\bw:val="([^"]+)"/i)?.[1]?.toLowerCase();
  const explicitBidi = /<w:bidi(?:\s+[^>]*val="(?!0|false)[^"]*"|\s*\/)?>/i.test(pPr) && !/<w:bidi\b[^>]*val="(?:0|false)"/i.test(pPr);
  const explicitLtr = /<w:bidi\b[^>]*val="(?:0|false)"/i.test(pPr);
  const jcVal = pPr.match(/<w:jc\b[^>]*\bw:val="([^"]+)"/i)?.[1]?.toLowerCase();
  const hasPageBreakBefore = /<w:pageBreakBefore(?:\s+[^>]*val="(?!0|false)[^"]*"|\s*\/)?>/i.test(pPr);
  const numPr = pPr.match(/<w:numPr\b[^>]*>([\s\S]*?)<\/w:numPr>/i)?.[1];
  const ilvl = numPr ? Math.min(6, Math.max(0, parseInt(numPr.match(/<w:ilvl\b[^>]*\bw:val="(\d+)"/i)?.[1] ?? '0', 10))) : -1;

  const chunks: string[] = [];
  const childRe = /<w:hyperlink\b([^>]*)>([\s\S]*?)<\/w:hyperlink>|<w:r(?:\s+[^>]*)?>([\s\S]*?)<\/w:r>/gi;
  let m: RegExpExecArray | null;
  while ((m = childRe.exec(pXml)) !== null) {
    if (m[2] !== undefined) {
      const rId = m[1].match(/\br:id="([^"]+)"/i)?.[1];
      const rel = rId ? rels.get(rId) : undefined;
      const innerRuns: string[] = [];
      const runRe = /<w:r(?:\s+[^>]*)?>([\s\S]*?)<\/w:r>/gi;
      let rm: RegExpExecArray | null;
      while ((rm = runRe.exec(m[2])) !== null) {
        innerRuns.push(renderRun(rm[1], rels, files));
      }
      const linkContent = innerRuns.join('');
      if (linkContent) {
        if (rel?.external && /^https?:\/\//i.test(rel.target)) {
          chunks.push(`<a href="${escapeHtml(rel.target)}" class="docx-link">${linkContent}</a>`);
        } else {
          chunks.push(linkContent);
        }
      }
    } else if (m[3] !== undefined) {
      chunks.push(renderRun(m[3], rels, files));
    }
  }

  const content = chunks.join('');
  if (!content.trim()) {
    return hasPageBreakBefore ? '<div class="docx-page-break"></div>' : '<p class="docx-empty">&nbsp;</p>';
  }

  const plainText = extractParagraphPlainText(pXml);
  const dir: 'rtl' | 'ltr' = explicitBidi ? 'rtl' : explicitLtr ? 'ltr' : ARABIC_CHAR_RE.test(plainText) ? 'rtl' : defaultDir;

  const styles: string[] = [];
  if (jcVal === 'center') styles.push('text-align:center');
  else if (jcVal === 'right') styles.push('text-align:right');
  else if (jcVal === 'left') styles.push('text-align:left');
  else if (jcVal === 'both' || jcVal === 'distribute') styles.push('text-align:justify');
  if (hasPageBreakBefore) styles.push('page-break-before:always');
  if (ilvl >= 0) styles.push(`margin-inline-start:${1.25 + ilvl * 1.1}rem`);

  const styleAttr = styles.length > 0 ? ` style="${styles.join(';')}"` : '';
  const headingLevel = styleId ? headingStyles.get(styleId) : undefined;
  if (headingLevel) {
    return `<h${headingLevel} dir="${dir}"${styleAttr}>${content}</h${headingLevel}>`;
  }
  if (ilvl >= 0) {
    return `<p class="docx-list-item" dir="${dir}"${styleAttr}><span class="docx-bullet">&bull;</span> ${content}</p>`;
  }
  return `<p dir="${dir}"${styleAttr}>${content}</p>`;
}

function renderTable(
  tblXml: string,
  rels: Map<string, { target: string; type: string; external: boolean }>,
  files: Record<string, Uint8Array>,
  headingStyles: Map<string, number>,
  defaultDir: 'rtl' | 'ltr',
): string {
  const rows: string[] = [];
  const trRe = /<w:tr(?:\s+[^>]*)?>([\s\S]*?)<\/w:tr>/gi;
  let tr: RegExpExecArray | null;
  let rowIndex = 0;
  while ((tr = trRe.exec(tblXml)) !== null) {
    const cells: string[] = [];
    const tcRe = /<w:tc(?:\s+[^>]*)?>([\s\S]*?)<\/w:tc>/gi;
    let tc: RegExpExecArray | null;
    const isHeaderRow = rowIndex === 0 && /<w:tblHeader\b/i.test(tr[1]);
    const cellTag = isHeaderRow ? 'th' : 'td';
    while ((tc = tcRe.exec(tr[1])) !== null) {
      const spanMatch = tc[1].match(/<w:gridSpan\b[^>]*\bw:val="(\d+)"/i);
      const colspan = spanMatch && parseInt(spanMatch[1], 10) > 1 ? ` colspan="${parseInt(spanMatch[1], 10)}"` : '';
      const cellParagraphs: string[] = [];
      const pRe = /<w:p(?:\s+[^>]*)?>([\s\S]*?)<\/w:p>/gi;
      let pm: RegExpExecArray | null;
      while ((pm = pRe.exec(tc[1])) !== null) {
        cellParagraphs.push(renderParagraph(pm[1], rels, files, headingStyles, defaultDir));
      }
      cells.push(`<${cellTag}${colspan}>${cellParagraphs.join('')}</${cellTag}>`);
    }
    if (cells.length > 0) rows.push(`<tr>${cells.join('')}</tr>`);
    rowIndex++;
  }
  if (rows.length === 0) return '';
  return `<table class="docx-table"><tbody>${rows.join('')}</tbody></table>`;
}

/**
 * Convert a `.docx` archive into a self-contained, print-ready HTML document suitable for
 * Chromium `printToPDF` rendering into BagLib's read-only PDF viewer.
 */
export function docxToPrintableHtml(
  bytes: Uint8Array,
  options?: { title?: string; fallbackDir?: 'rtl' | 'ltr' },
): string {
  const files = fflate.unzipSync(bytes);
  const docBytes = files['word/document.xml'];
  if (!docBytes) {
    throw new Error('Invalid DOCX file: word/document.xml not found.');
  }

  const docXml = fflate.strFromU8(docBytes);
  const relsXml = files['word/_rels/document.xml.rels'] ? fflate.strFromU8(files['word/_rels/document.xml.rels']) : '';
  const stylesXml = files['word/styles.xml'] ? fflate.strFromU8(files['word/styles.xml']) : '';
  const rels = parseRelationships(relsXml);
  const headingStyles = parseHeadingStyles(stylesXml);

  const plainSample = extractPlainTextFromFiles(files).slice(0, 1000);
  const docDir: 'rtl' | 'ltr' = options?.fallbackDir ?? (ARABIC_CHAR_RE.test(plainSample) ? 'rtl' : 'ltr');

  const bodyMatch = docXml.match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/i);
  const bodyXml = bodyMatch ? bodyMatch[1] : docXml;

  // Walk top-level <w:p> and <w:tbl> blocks in document order without nesting tables into paragraphs.
  const blocks: string[] = [];
  const blockRe = /<w:tbl(?:\s+[^>]*)?>[\s\S]*?<\/w:tbl>|<w:p(?:\s+[^>]*)?>[\s\S]*?<\/w:p>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(bodyXml)) !== null) {
    const token = m[0];
    if (/^<w:tbl/i.test(token)) {
      const rendered = renderTable(token, rels, files, headingStyles, docDir);
      if (rendered) blocks.push(rendered);
    } else {
      const inner = token.replace(/^<w:p(?:\s+[^>]*)?>/i, '').replace(/<\/w:p>$/i, '');
      blocks.push(renderParagraph(inner, rels, files, headingStyles, docDir));
    }
  }

  const coreBytes = files['docProps/core.xml'];
  const coreTitle = coreBytes ? xmlTagText(fflate.strFromU8(coreBytes), 'title') : undefined;
  const title = escapeHtml(options?.title || coreTitle || 'Document');
  const bodyHtml = blocks.length > 0 ? blocks.join('\n') : '<p>&nbsp;</p>';

  return `<!DOCTYPE html>
<html lang="${docDir === 'rtl' ? 'ar' : 'en'}" dir="${docDir}">
<head>
<meta charset="utf-8" />
<title>${title}</title>
<style>
  @page {
    size: A4;
    margin: 18mm 16mm;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #1a1a1a;
    font-family: 'Amiri', 'Noto Naskh Arabic', 'Traditional Arabic', 'Segoe UI', Georgia, serif;
    font-size: 12pt;
    line-height: 1.7;
    font-variant-ligatures: none;
    font-feature-settings: "liga" 0, "clig" 0, "dlig" 0;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    word-wrap: break-word;
    overflow-wrap: break-word;
  }
  h1, h2, h3, h4, h5, h6 {
    margin: 1.1em 0 0.45em;
    line-height: 1.35;
    font-weight: 700;
    color: #111111;
    page-break-after: avoid;
    break-after: avoid;
  }
  h1 { font-size: 20pt; }
  h2 { font-size: 16pt; }
  h3 { font-size: 14pt; }
  h4 { font-size: 12.5pt; }
  h5, h6 { font-size: 11.5pt; }
  p {
    margin: 0 0 0.65em;
  }
  p.docx-empty {
    margin: 0 0 0.35em;
    line-height: 0.9;
  }
  p.docx-list-item {
    margin-bottom: 0.4em;
  }
  .docx-bullet {
    margin-inline-end: 0.35em;
  }
  .docx-link {
    color: #1d4ed8;
    text-decoration: underline;
  }
  .docx-img {
    max-width: 100%;
    height: auto;
    display: inline-block;
    margin: 0.5em 0;
  }
  .docx-page-break {
    page-break-before: always;
    break-before: page;
    height: 0;
  }
  table.docx-table {
    width: 100%;
    border-collapse: collapse;
    margin: 0.85em 0;
    font-size: 10.5pt;
  }
  table.docx-table tr {
    page-break-inside: avoid;
    break-inside: avoid;
  }
  table.docx-table th,
  table.docx-table td {
    border: 1px solid #cbd5e1;
    padding: 6px 8px;
    vertical-align: top;
    text-align: start;
  }
  table.docx-table th {
    background: #f1f5f9;
    font-weight: 700;
  }
  table.docx-table p:last-child {
    margin-bottom: 0;
  }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}
