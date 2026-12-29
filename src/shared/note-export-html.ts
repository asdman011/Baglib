/**
 * KEY-776: a note as a web page or a PDF, as the Editor exports a manuscript. The block editor gives the note's HTML;
 * this wraps it as one page in the reading direction, with readable Arabic and Latin type.
 */
import { lineSide } from './line-side';
import { MANUSCRIPT_TEMPLATES, type ManuscriptTemplate } from './manuscript-templates';

export const MAX_NOTE_HTML = 20 * 1024 * 1024;

const escapeHtml = (value: string) => value.replace(/[&<>"']/gu, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);

/** Keeps the note's own markup and drops anything that could run: scripts, frames and event attributes. */
export function inertNoteHtml(html: string): string {
  return html
    .replace(/<\s*(script|iframe|object|embed|frame|frameset|base|meta|link)\b[\s\S]*?(<\s*\/\s*\1\s*>|\/?>)/giu, '')
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/giu, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/giu, '$1="#"');
}

function bodyOf(html: string): string {
  const match = /<body[^>]*>([\s\S]*?)<\/body>/iu.exec(html);
  return (match ? match[1] : html)
    // A note's title is its own field, so the block editor's empty document title ("Untitled") is dropped,
    .replace(/<h1>\s*Untitled\s*<\/h1>/u, '')
    // and so is its fixed page width; nested blocks indent on the reading side, also in Arabic.
    .replace(/(<div)\s+style="width:\s*70vw;\s*margin:\s*60px auto;?"/u, '$1')
    .replace(/padding-left:/gu, 'padding-inline-start:');
}

/** `margin`: the room round a printed page. */
export function noteHtmlDocument(title: string, html: string, lang: 'ar' | 'en', margin = '18mm'): string {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const safeTitle = escapeHtml(title.trim() || (lang === 'ar' ? 'ملاحظة' : 'Note'));
  return `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
  body { max-width: 46rem; margin: 2.5rem auto; padding: 0 1.25rem; font-family: "Noto Naskh Arabic", "Amiri", "Segoe UI", "Inter", system-ui, sans-serif; font-size: 16px; line-height: 1.9; color: #1f2933; unicode-bidi: plaintext; }
  h1, h2, h3, h4 { line-height: 1.6; margin: 1.6em 0 0.5em; }
  p, li { text-align: start; }
  blockquote { margin: 1em 0; padding-inline-start: 1em; border-inline-start: 3px solid #9aa5b1; color: #3e4c59; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #cbd2d9; padding: 0.35em 0.6em; text-align: start; }
  pre, code { font-family: "IBM Plex Mono", Consolas, monospace; direction: ltr; unicode-bidi: isolate; }
  .note-source { margin: 1.5em 0; text-align: center; } .note-passage { font-family: "Amiri", "Noto Naskh Arabic", serif; font-size: 1.5em; line-height: 2; margin: 0; text-align: center; } .note-from { margin: 0; color: #9a4508; text-align: center; }
  @page { margin: ${margin}; }
</style>
</head>
<body>
<h1>${safeTitle}</h1>
${inertNoteHtml(bodyOf(html))}
</body>
</html>
`;
}

/** KEY-819: puts what a note is about over its text: the passage, then a dash and where it is from. */
export function withPassageHtml(html: string, passage: string, from: string): string {
  const side = lineSide(passage), over = `<section class="note-source">${passage ? `<p class="note-passage" dir="${side}">${escapeHtml(passage).replace(/\n/gu, '<br>')}</p>` : ''}<p class="note-from">— ${escapeHtml(from)}</p></section>`;
  return /<body[^>]*>/iu.test(html) ? html.replace(/<body[^>]*>/iu, body => body + over) : over + html;
}

/** The Editor's templates, as headings to start a note with. */
export interface NoteTemplate extends Pick<ManuscriptTemplate, 'id' | 'titleKey' | 'descKey' | 'chapters'>, Partial<Pick<ManuscriptTemplate, 'defaultTitle'>> { /** The whole text, for a template that is more than headings. */ body?: { ar: string; en: string } }
const table = (heads: string[], rows: number) => [`| ${heads.join(' | ')} |`, `| ${heads.map(() => '---').join(' | ')} |`, ...Array.from({ length: rows }, () => `|${heads.map(() => '  |').join('')}`)].join('\n');
/** KEY-836: two pages of study notes: Cornell notes, and two or more things side by side. */
const STUDY_TEMPLATES: readonly NoteTemplate[] = [
  { id: 'cornell', titleKey: 'noteTemplateCornell', descKey: 'noteTemplateCornellDesc', chapters: [{ ar: 'الأسئلة والملاحظات', en: 'Questions and notes' }, { ar: 'الخلاصة', en: 'Summary' }],
    body: { ar: `## الأسئلة والملاحظات\n\n${table(['السؤال أو الكلمة المفتاحية', 'الملاحظات'], 4)}\n\n## الخلاصة\n\n`, en: `## Questions and notes\n\n${table(['Question or key word', 'Notes'], 4)}\n\n## Summary\n\n` } },
  { id: 'comparison', titleKey: 'noteTemplateCompare', descKey: 'noteTemplateCompareDesc', chapters: [{ ar: 'المقارنة', en: 'Comparison' }, { ar: 'النتيجة', en: 'What it shows' }],
    body: { ar: `## المقارنة\n\n${table(['وجه المقارنة', 'الأول', 'الثاني'], 4)}\n\n## النتيجة\n\n`, en: `## Comparison\n\n${table(['Compared by', 'First', 'Second'], 4)}\n\n## What it shows\n\n` } },
];
export const NOTE_TEMPLATES: readonly NoteTemplate[] = [...STUDY_TEMPLATES, ...MANUSCRIPT_TEMPLATES];

export function noteTemplateMarkdown(template: NoteTemplate, lang: 'ar' | 'en'): string {
  if (template.body) return template.body[lang];
  return template.chapters.map(chapter => `## ${chapter[lang]}\n\n`).join('');
}
