// The Quran packs and the poems that tests/services/slash-search-audit.test.ts reads, kept in .baglib-data/test-corpus
// (about 1.5 GB). Copied read-only from the installed BagLib on this computer. Run once: node scripts/test-corpus.mjs
import path from 'node:path';
import { setupThrowawayCorpus } from './lib/corpus-copy.mjs';

const { quran, poetry } = setupThrowawayCorpus({ targetDir: path.resolve('.baglib-data/test-corpus'), linkSunnah: false });
console.log('Quran', quran.available, 'poems', poetry.available);
if (!quran.available || !poetry.available) process.exit(1);
