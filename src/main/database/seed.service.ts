import type { Database } from 'better-sqlite3';
import { WorkRepository } from './repositories/work.repository';

import categoriesData from './seed/categories.json';
import fs from 'node:fs';
import path from 'node:path';
import { EpubCoverExtractor } from '../services/metadata/epub-cover-extractor.service';

/** One entry of samples/books/books.json (2026-12-03): a public-domain book committed for a fresh clone. */
interface SampleBook { file: string; title: string; author: string; language: string; digitalFormat: string; categories?: string[]; cover?: string }

export class SeedService {
  /** @param sampleBooks the samples/books folder of a development run, whose books join the seed; null otherwise. */
  constructor(private db: Database, private sampleBooks: string | null = null) {}

  /**
   * Run the seed script to put the subject tree in place, and a development run's sample books in an empty library.
   * A new user's library starts empty (KEY-797): the old starter records had no file, so they could not be opened.
   */
  public async seedIfEmpty() {
    try {
      // Seed Categories
      const catCount = this.db.prepare('SELECT COUNT(*) as count FROM category').get() as { count: number };
      if (catCount.count === 0 && categoriesData && categoriesData.length > 0) {
        const insertCategory = this.db.prepare('INSERT INTO category (id, parent_id, name_ar, name_en, display_order) VALUES (?, ?, ?, ?, ?)');
        this.db.transaction(() => {
          for (const cat of categoriesData) {
            insertCategory.run(cat.id, cat.parent_id, cat.name_ar, cat.name_en, cat.display_order);
          }
        })();
        console.log(`[baglib/seed] Seeded ${categoriesData.length} hierarchical categories.`);
      }

      // Check if there are any works in the database
      const countResult = this.db.prepare('SELECT COUNT(*) as count FROM work').get() as { count: number };
      if (countResult.count > 0) {
        console.log('[baglib/seed] Database already has works. Skipping works seed.');
        return;
      }

      // A development run from a fresh clone gets the sample books, with their files (samples/books).
      const manifest = this.sampleBooks ? path.join(this.sampleBooks, 'books.json') : null;
      if (manifest && fs.existsSync(manifest)) {
        const repo = new WorkRepository(this.db);
        const samples = JSON.parse(fs.readFileSync(manifest, 'utf8')) as SampleBook[];
        for (const book of samples) {
          const filePath = path.join(this.sampleBooks!, book.file);
          if (!fs.existsSync(filePath)) continue;
          // The cover is copied into the profile's covers folder, as an imported book's would be.
          const cover = book.cover ? path.join(this.sampleBooks!, book.cover) : null;
          const coverImage = cover && fs.existsSync(cover) ? EpubCoverExtractor.persistCoverBuffer(fs.readFileSync(cover), 'image/jpeg') : undefined;
          repo.addBook({ title: book.title, author: book.author, language: book.language, categories: book.categories ?? [], bookType: 'digital', workType: 'book', digitalFormat: book.digitalFormat, filePath, coverImage } as import('../../shared/types/work').BookItemInput);
        }
        console.log(`[baglib/seed] Added ${samples.length} sample books.`);
      }

    } catch (err) {
      console.error('[baglib/seed] Failed to seed database:', err);
    }
  }
}
