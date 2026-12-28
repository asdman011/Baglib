import { readFile, stat, writeFile } from 'node:fs/promises';

/**
 * KEY-910: the kinds of language are found by reading every poem, 4 to 27 s after a start. They change only with the
 * library, so they are kept beside it, under its size and date.
 */
export async function keptVariants(library: string, read: () => Promise<string[]>): Promise<string[]> {
  const file = library.replace(/\.sqlite$/u, '') + '.variants.json';
  const mark = await stat(library).then(found => `${found.size}:${found.mtimeMs}`, () => null);
  if (mark) try {
    const kept = JSON.parse(await readFile(file, 'utf8')) as { mark?: unknown; values?: unknown };
    if (kept.mark === mark && Array.isArray(kept.values) && kept.values.every(value => typeof value === 'string')) return kept.values as string[];
  } catch { /* not kept yet */ }
  const values = await read();
  if (mark) await writeFile(file, JSON.stringify({ mark, values })).catch(() => {});
  return values;
}
