// Adds a month of made-up reading and review history to the demo library only, so the charts have something to show.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
const db = new DatabaseSync('.baglib-data/demo-video/profile/data/baglib.db');
db.exec('PRAGMA busy_timeout = 5000');
const books = [['demo-lyrics', 'Why Lyrics Last', 'Brian Boyd', 240], ['demo-discourse', 'مآلات الخطاب المدني', 'إبراهيم السكران', 320], ['demo-cost', 'Fundamentals of Cost Accounting', 'William Lanen', 800]];
for (const [id, title, author, pages] of books) db.prepare('INSERT OR IGNORE INTO reading_book_stat(id,title,authors,pages) VALUES(?,?,?,?)').run(id, title, author, pages);
const cards = db.prepare('SELECT knowledge_id id FROM srs_state').all().map(r => r.id);
db.exec('BEGIN');
for (let n = 1; n <= 29; n++) {
  if (n % 6 === 0) continue;
  const at = new Date(); at.setDate(at.getDate() - n); at.setHours(19, 0, 0, 0);
  const [id, , , pages] = books[n % 3];
  for (let p = 0; p < 5 + (n * 7) % 13; p++) db.prepare('INSERT INTO reading_page_stat(id_book,page,start_time,duration,total_pages) VALUES(?,?,?,?,?)').run(id, 200 - n * 6 + p, Math.floor(+at / 1000) + p * 130, 90 + (p * 37 + n * 11) % 90, pages);
  for (let c = 0; c < 6 + n % 5; c++) db.prepare("INSERT INTO srs_review_log(id,knowledge_id,reviewed_at,rating,duration_ms,state_before,entry_kind) VALUES(?,?,?,?,?,'review','review')").run(randomUUID(), cards[(c + n) % cards.length], new Date(+at + 3600000 + c * 60000).toISOString(), (c * 5 + n) % 8 === 0 ? 1 : 3, 5000 + c * 400);
}
db.exec('COMMIT');
db.exec(`UPDATE reading_book_stat SET total_read_pages=(SELECT count(DISTINCT page) FROM reading_page_stat s WHERE s.id_book=reading_book_stat.id), total_read_time=(SELECT coalesce(sum(duration),0) FROM reading_page_stat s WHERE s.id_book=reading_book_stat.id)`);
console.log(db.prepare('SELECT id, total_read_pages p, total_read_time t FROM reading_book_stat').all(), db.prepare('SELECT min(start_time) a, max(start_time) b FROM reading_page_stat').get());
db.close();
