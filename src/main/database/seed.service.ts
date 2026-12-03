import type { Database } from 'better-sqlite3';
import { WorkRepository } from './repositories/work.repository';

import authorsData from './seed/authors.json';
import categoriesData from './seed/categories.json';
import publishersData from './seed/publishers.json';
import booksData from './seed/books.json';
import fs from 'node:fs';
import path from 'node:path';
import { EpubCoverExtractor } from '../services/metadata/epub-cover-extractor.service';

/** One entry of samples/books/books.json (2026-12-03): a public-domain book committed for a fresh clone. */
interface SampleBook { file: string; title: string; author: string; language: string; digitalFormat: string; categories?: string[]; cover?: string }

export class SeedService {
  /** @param sampleBooks the samples/books folder of a development run, whose books join the seed; null otherwise. */
  constructor(private db: Database, private sampleBooks: string | null = null) {}

  /**
   * Run the seed script to populate realistic default data if the DB is empty.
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

      console.log('[baglib/seed] Database works are empty. Seeding initial data...');
      
      // Seed Authors
      if (authorsData && authorsData.length > 0) {
        const insertAuthor = this.db.prepare('INSERT INTO author (id, name, bio, birth_year, death_year) VALUES (?, ?, ?, ?, ?)');
        this.db.transaction(() => {
          for (const author of authorsData) {
            insertAuthor.run(crypto.randomUUID(), author.name, author.bio || null, author.birthYear || null, author.deathYear || null);
          }
        })();
        console.log(`[baglib/seed] Seeded ${authorsData.length} authors.`);
      }


      // Seed Publishers (just simple console log for now, as edition handles publisher string)
      if (publishersData && publishersData.length > 0) {
        console.log(`[baglib/seed] Found ${publishersData.length} publishers for editions.`);
      }

      // Seed Books
      if (booksData && booksData.length > 0) {
        const repo = new WorkRepository(this.db);
        for (const book of booksData) {
          repo.addBook({ ...book, bookType: book.bookType as import('../../shared/types/work').BookItemInput['bookType'] });
        }
        console.log(`[baglib/seed] Seeded ${booksData.length} works.`);
      }

      // A development run from a fresh clone also gets the sample books, with their files (samples/books).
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

      console.log('[baglib/seed] Seeding completed successfully.');
    } catch (err) {
      console.error('[baglib/seed] Failed to seed database:', err);
    }
  }
}
