/**
 * KEY-633: finds a digital copy of a filed physical book, so the reader can quote it later, and attaches the chosen file
 * to the same book (it becomes physical and digital, never a second book).
 *
 * Sources: the local Shamela catalogue (Arabic works whose text the dataset holds), Internet Archive items that anyone
 * may download (lending-only items are left out), and Project Gutenberg.
 */
import { matchKey, matchShamela, queryTitle, titleSimilarity, type DigitalCandidate, type ScanFields, type ShamelaEntry } from '../../../shared/book-scanner';

export interface DigitalDeps {
  shamela(): readonly ShamelaEntry[];
  getJson<T>(url: string): Promise<T | null>;
}

interface ArchiveDoc { identifier?: string; title?: string; creator?: string | string[]; year?: string | number; format?: string | string[] }
interface GutendexBook { id: number; title: string; authors?: { name: string }[]; formats?: Record<string, string> }

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;
const luceneSafe = (text: string) => text.replace(/[+\-&|!(){}[\]^"~*?:\\/]/gu, ' ').replace(/\s+/gu, ' ').trim();

export async function findDigitalCopies(fields: ScanFields, deps: DigitalDeps): Promise<DigitalCandidate[]> {
  const title = fields.title ? queryTitle(fields.title) : '';
  if (!title) return [];
  const author = fields.authors?.[0];
  const found: DigitalCandidate[] = [];

  const shamela = /[؀-ۿ]/u.test(title) ? matchShamela(title, author, deps.shamela()) : null;
  if (shamela && shamela.book.pages > 0) {
    found.push({ id: `shamela:${shamela.book.id}`, provider: 'shamela', providerName: 'Shamela', title: shamela.book.title, author: shamela.book.author, format: 'EPUB', shamelaId: shamela.book.id, sourceUrl: `https://shamela.ws/book/${shamela.book.id}`, score: Math.round(shamela.score * 100) / 100 });
  }

  const archiveQuery = [
    'mediatype:texts',
    `title:(${luceneSafe(title)})`,
    author ? `creator:(${luceneSafe(author.replace(/^(?:الإمام|الامام|الشيخ|الحافظ)\s+/u, ''))})` : '',
    '-collection:inlibrary', '-collection:printdisabled', '-access-restricted-item:true',
  ].filter(Boolean).join(' AND ');
  const archiveUrl = `https://archive.org/advancedsearch.php?${new URLSearchParams({ q: archiveQuery, 'fl[]': 'identifier,title,creator,year,format', rows: '8', output: 'json', sort: 'downloads desc' })}`;
  const archive = await deps.getJson<{ response?: { docs?: ArchiveDoc[] } }>(archiveUrl).catch(() => null);
  for (const doc of archive?.response?.docs ?? []) {
    if (!doc.identifier || !doc.title) continue;
    const formats = Array.isArray(doc.format) ? doc.format : doc.format ? [doc.format] : [];
    const hasFile = formats.some(format => /epub|pdf/iu.test(format));
    const score = titleSimilarity(title, doc.title);
    if (!hasFile || score < 0.5) continue;
    found.push({
      id: `internetarchive:${doc.identifier}`, provider: 'internetarchive', providerName: 'Internet Archive', title: doc.title,
      author: first(doc.creator), year: doc.year ? Number.parseInt(String(doc.year), 10) || undefined : undefined,
      format: formats.some(format => /epub/iu.test(format)) ? 'EPUB' : 'PDF', sourceUrl: `https://archive.org/details/${doc.identifier}`, score: Math.round(score * 100) / 100,
    });
  }

  if (!/[؀-ۿ]/u.test(title)) {
    const gutendex = await deps.getJson<{ results?: GutendexBook[] }>(`https://gutendex.com/books?${new URLSearchParams({ search: [title, author].filter(Boolean).join(' ') })}`).catch(() => null);
    for (const book of (gutendex?.results ?? []).slice(0, 5)) {
      const url = book.formats?.['application/epub+zip'];
      const score = titleSimilarity(title, book.title);
      if (!url || score < 0.5) continue;
      found.push({ id: `gutenberg:${book.id}`, provider: 'gutenberg', providerName: 'Project Gutenberg', title: book.title, author: book.authors?.[0]?.name, format: 'EPUB', downloadUrl: url, sourceUrl: `https://www.gutenberg.org/ebooks/${book.id}`, score: Math.round(score * 100) / 100 });
    }
  }

  const seen = new Set<string>();
  return found
    .filter(candidate => { const key = `${candidate.provider}:${matchKey(candidate.title)}`; if (seen.has(key)) return false; seen.add(key); return true; })
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}

/** Whether both names are written in the same script, so that they can be compared at all. */
const sameScript = (one: string, other: string) => /[؀-ۿ]/u.test(one) === /[؀-ۿ]/u.test(other);

/**
 * KEY-854: the one copy that may come with the book by itself: clearly the same title, and not by someone else. A single
 * volume takes only the whole work of Shamela, because a file found elsewhere may be any of its volumes.
 */
export function surestCopy(candidates: readonly DigitalCandidate[], fields: ScanFields): DigitalCandidate | undefined {
  const author = fields.authors?.[0];
  return candidates.find(candidate => titleSimilarity(queryTitle(fields.title ?? ''), queryTitle(candidate.title)) >= 0.85
    && !(author && candidate.author && sameScript(author, candidate.author) && titleSimilarity(author, candidate.author) < 0.34)
    && !(fields.volumeNumber && candidate.provider !== 'shamela'));
}

interface ArchiveMetadata { files?: { name?: string; format?: string; source?: string }[] }

/** The file of an Internet Archive item to download: an EPUB first, then the text PDF, then any PDF. */
export async function archiveFileUrl(identifier: string, getJson: DigitalDeps['getJson']): Promise<{ url: string; format: 'EPUB' | 'PDF' } | null> {
  if (!/^[\w.-]+$/u.test(identifier)) return null;
  const metadata = await getJson<ArchiveMetadata>(`https://archive.org/metadata/${identifier}`).catch(() => null);
  const files = metadata?.files ?? [];
  const pick = files.find(file => file.name?.toLowerCase().endsWith('.epub'))
    ?? files.find(file => file.name?.toLowerCase().endsWith('.pdf') && /text pdf/iu.test(file.format ?? ''))
    ?? files.find(file => file.name?.toLowerCase().endsWith('.pdf'));
  if (!pick?.name) return null;
  const format = pick.name.toLowerCase().endsWith('.epub') ? 'EPUB' : 'PDF';
  return { url: `https://archive.org/download/${identifier}/${pick.name.split('/').map(encodeURIComponent).join('/')}`, format };
}
