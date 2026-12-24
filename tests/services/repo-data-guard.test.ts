import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 5 * 1024 * 1024;

const DATA_EXTENSIONS = new Set([
  '.sqlite', '.db', '.zip', '.gz', '.parquet', '.jsonl', '.csv',
  '.pdf', '.epub', '.mp4', '.mp3', '.onnx', '.traineddata',
]);

// Existing tracked files > 5 MB as of KEY-722 (2026-12-17)
const ALLOWED_LARGE_FILES = new Set([
  'samples/books/تهافت الفلاسفة.pdf',
  'samples/quran/QUL Developer Resources/1-Quran Script, Font & Mushaf Layouts/Hafs/Font/woff2.zip',
  'samples/quran/QUL Developer Resources/2-Tafsir/ar-tafsir-ibn-kathir.db.zip',
]);

// Existing tracked data-extension files as of KEY-722 (2026-12-17)
const ALLOWED_DATA_FILES = new Set([
  // KEY-798, KEY-803: written for Baglib and built by scripts/first-book; allowed by the user on 2026-12-24.
  'assets/first-book/ar-fit.epub',
  'assets/first-book/ar-scan.pdf',
  'assets/first-book/ar.pdf',
  'assets/first-book/en-fit.epub',
  'assets/first-book/en-scan.pdf',
  'assets/first-book/en.pdf',
  'samples/books/تفسير الموعذتين لابن تيمية.pdf',
  'samples/books/تهافت الفلاسفة.pdf',
  'samples/poetry-pack/bayan_poetry-v1.sqlite.gz',
  'samples/quran/QUL Developer Resources/1-Quran Script, Font & Mushaf Layouts/Hafs/Font/woff2.zip',
  'samples/quran/QUL Developer Resources/1-Quran Script, Font & Mushaf Layouts/Hafs/Layout/qpc-v4-tajweed-15-lines.db.zip',
  'samples/quran/QUL Developer Resources/1-Quran Script, Font & Mushaf Layouts/Hafs/Script/qpc-hafs-word-by-word.db.zip',
  'samples/quran/QUL Developer Resources/1-Quran Script, Font & Mushaf Layouts/Hafs/Script/qpc-v4.db.zip',
  'samples/quran/QUL Developer Resources/2-Tafsir/ar-tafsir-ibn-kathir.db.zip',
  'samples/quran/QUL Developer Resources/4-Translation & Transliteration/Translation/colored-english-wbw-translation.db.zip',
  'samples/quran/QUL Developer Resources/4-Translation & Transliteration/Translation/en-sahih-international-inline-footnotes.db.zip',
  'samples/quran/QUL Developer Resources/4-Translation & Transliteration/Translation/english-wbw-translation.db.zip',
  'samples/quran/QUL Developer Resources/4-Translation & Transliteration/Transliteration/en-transliteration-rtf.db.zip',
  'samples/quran/QUL Developer Resources/4-Translation & Transliteration/Transliteration/english-wbw-transliteration.db.zip',
  'samples/quran/QUL Developer Resources/5-Quran metadata/quran-metadata-ayah.sqlite.zip',
  'samples/quran/QUL Developer Resources/5-Quran metadata/quran-metadata-hizb.sqlite.zip',
  'samples/quran/QUL Developer Resources/5-Quran metadata/quran-metadata-juz.sqlite.zip',
  'samples/quran/QUL Developer Resources/5-Quran metadata/quran-metadata-manzil.sqlite.zip',
  'samples/quran/QUL Developer Resources/5-Quran metadata/quran-metadata-rub.sqlite.zip',
  'samples/quran/QUL Developer Resources/5-Quran metadata/quran-metadata-ruku.sqlite.zip',
  'samples/quran/QUL Developer Resources/5-Quran metadata/quran-metadata-sajda.sqlite.zip',
  'samples/quran/QUL Developer Resources/5-Quran metadata/quran-metadata-surah-name.sqlite.zip',
  'samples/quran/QUL Developer Resources/Arabic metadata - Baglib/ayah-themes-ar.db',
  'samples/quran/QUL Developer Resources/Arabic metadata - Baglib/baglib-quran-arabic-metadata.zip',
  'samples/quran/QUL Developer Resources/Arabic metadata - Baglib/surah-info-ar.db',
  'samples/quran/QUL Developer Resources/Arabic metadata - Baglib/topics-ar.db',
  'samples/quran/QUL Developer Resources/Ayah theme/ayah-themes.db.zip',
  'samples/quran/QUL Developer Resources/Quranic Grammar and Morphology/ayah-lemma.db.zip',
  'samples/quran/QUL Developer Resources/Quranic Grammar and Morphology/ayah-root.db.zip',
  'samples/quran/QUL Developer Resources/Quranic Grammar and Morphology/ayah-stem.db.zip',
  'samples/quran/QUL Developer Resources/Quranic Grammar and Morphology/word-lemma.db.zip',
  'samples/quran/QUL Developer Resources/Quranic Grammar and Morphology/word-root.db.zip',
  'samples/quran/QUL Developer Resources/Quranic Grammar and Morphology/word-stem.db.zip',
  'samples/quran/QUL Developer Resources/Similiar ayahs/matching-ayah.db.zip',
  'samples/quran/QUL Developer Resources/Surah information/surah-info-en.db.zip',
  'samples/quran/QUL Developer Resources/Topics and concepts in the Quran/topics.db.zip',
  'samples/sunnah/sunnah_merged_quranlab_v1.sqlite',
  'src/renderer/public/assets/audio/adhan-short-aaqib-azeez.mp3',
]);

function evaluateEntries(entries: readonly { path: string; size: number }[]): string[] {
  const violations: string[] = [];
  for (const entry of entries) {
    const normalized = entry.path.replace(/\\/g, '/');
    const ext = path.extname(normalized).toLowerCase();
    if (entry.size > MAX_BYTES && !ALLOWED_LARGE_FILES.has(normalized)) {
      violations.push(`Tracked file exceeds 5 MB (${(entry.size / (1024 * 1024)).toFixed(2)} MB): ${normalized}`);
    }
    if (DATA_EXTENSIONS.has(ext) && !ALLOWED_DATA_FILES.has(normalized)) {
      violations.push(`Tracked file has disallowed data extension (${ext}): ${normalized}`);
    }
  }
  return violations;
}

describe('KEY-722 Repository Data & Large-File Guard', () => {
  it('blocks new >5 MB files and disallowed data extensions in tracked git files', () => {
    const repoRoot = path.resolve(__dirname, '../..');
    const raw = execFileSync('git', ['ls-files', '-z'], {
      cwd: repoRoot,
      maxBuffer: 50 * 1024 * 1024,
    }).toString('utf8');

    const files = raw.split('\0').filter(Boolean);
    assert.ok(files.length > 100, 'Expected git ls-files to list repository files');

    const entries: { path: string; size: number }[] = [];
    for (const rel of files) {
      const abs = path.join(repoRoot, rel);
      if (!fs.existsSync(abs)) continue;
      const st = fs.statSync(abs);
      if (!st.isFile()) continue;
      entries.push({ path: rel, size: st.size });
    }

    const violations = evaluateEntries(entries);
    assert.deepEqual(violations, [], `Unexpected large or data files tracked by git:\n${violations.join('\n')}`);
  });

  it('catches synthetic violations while allowing today\'s allowlisted sample files', () => {
    const violations = evaluateEntries([
      { path: 'samples/books/تهافت الفلاسفة.pdf', size: 7 * 1024 * 1024 },
      { path: 'src/renderer/public/assets/audio/adhan-short-aaqib-azeez.mp3', size: 1.5 * 1024 * 1024 },
      { path: 'data/new-corpus.sqlite', size: 512 * 1024 },
      { path: 'models/new-model.onnx', size: 12 * 1024 * 1024 },
      { path: 'docs/huge-export.bin', size: 6 * 1024 * 1024 },
    ]);
    assert.equal(violations.length, 4);
    assert.ok(violations.some(v => v.includes('data/new-corpus.sqlite')));
    assert.ok(violations.some(v => v.includes('models/new-model.onnx') && v.includes('5 MB')));
    assert.ok(violations.some(v => v.includes('models/new-model.onnx') && v.includes('.onnx')));
    assert.ok(violations.some(v => v.includes('docs/huge-export.bin')));
  });
});
