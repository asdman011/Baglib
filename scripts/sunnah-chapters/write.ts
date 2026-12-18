// KEY-740: counts a hadith corpus's chapters once, at installer build time, so the installed app need not read the
// whole file on its first start. Run through build.mjs (better-sqlite3 is built for Electron).
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { readChapterSummaries } from '../../src/main/services/sunnah/research-corpus';
import { corpusStamp } from '../../src/main/services/sunnah/chapter-summaries';

async function main(): Promise<void> {
  const [corpus, out] = process.argv.slice(2);
  const db = new Database(corpus, { readonly: true, fileMustExist: true });
  const rows = readChapterSummaries(db);
  db.close();
  const stamp = await corpusStamp(corpus);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ version: 2, stamp, rows }));
  console.log(`[sunnah-chapters] ${rows.length} chapters → ${out}`);
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
