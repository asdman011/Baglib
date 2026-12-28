/**
 * Baglib — KEY-918 & KEY-919 regression tests:
 *  - Migration 048 updates stock-basic-typing back template safely, idempotently, and reversibly.
 *  - Existing cards made before migration 048 compare typed answers against the updated template.
 *  - computeTypeDiff & renderTemplate handle Latin, Arabic (with/without tashkeel via type:nc),
 *    empty answers, RTL/LTR direction, and grouped spans for Arabic letter joining.
 *  - Anki export/import works cleanly with the updated stock-basic-typing template.
 *  - cardTextForList & cardTextForSingleLine produce clean plain words for Quran, Hadith, Poetry,
 *    Cloze, Narrator, and picture/Image Occlusion cards.
 *  - RevisionBrowserService search matches plain card text, never HTML tags/attributes ("class", "div").
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import migration048, {
  BASIC_TYPING_NOTE_TYPE_ID,
  NEW_BASIC_TYPING_BACK,
  OLD_BASIC_TYPING_BACK,
} from '../../src/main/database/migrations/048_basic_typing_back';
import { runMigrations } from '../../src/main/database/migrator';
import { CardNoteRepository } from '../../src/main/database/repositories/card-note.repository';
import { RevisionBrowserService } from '../../src/main/services/revision-browser.service';
import { AnkiExportService } from '../../src/main/services/anki/apkg-export';
import { AnkiImportService } from '../../src/main/services/anki/apkg-import';
import { readAnkiPackage } from '../../src/main/services/anki/apkg-reader';
import { CardMediaStore } from '../../src/main/services/card-media';
import { computeTypeDiff, renderTemplate } from '../../src/shared/revision/template-engine';
import { cardTextForList, cardTextForSingleLine } from '../../src/shared/revision/card-text';
import { IMAGE_OCCLUSION_NOTE_TYPE_ID } from '../../src/main/database/migrations/033_image_occlusion_note_type';
import { NARRATOR_NOTE_TYPE_ID } from '../../src/main/database/migrations/034_sunnah_deck_note_types';

function freshDb(maxMigrationId?: number) {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  const list = maxMigrationId === undefined ? migrations : migrations.filter(m => m.id <= maxMigrationId);
  runMigrations(db, list);
  return db;
}

test('KEY-918: migration 048 updates stock-basic-typing original back, leaves edited/copied types alone, is idempotent and reversible', () => {
  const db = freshDb(47);
  try {
    const getBack = (noteTypeId: string) =>
      (
        db
          .prepare(`SELECT back FROM card_note_template WHERE note_type_id = ? AND ord = 0`)
          .get(noteTypeId) as { back: string }
      ).back;

    // Pre-048 seeded value is the old broken back
    assert.equal(getBack(BASIC_TYPING_NOTE_TYPE_ID), OLD_BASIC_TYPING_BACK);

    // Add a copied/custom note type with the exact same old back text — must NOT be modified
    const now = '2026-12-28T10:00:00.000Z';
    db.prepare(
      `INSERT INTO card_note_type (id, name, kind, stock_kind, css, sort_field_ord, created_at, updated_at)
       VALUES ('custom-typing-copy', 'My Typing Copy', 'normal', NULL, '', 0, ?, ?)`
    ).run(now, now);
    db.prepare(
      `INSERT INTO card_note_template (note_type_id, ord, name, front, back)
       VALUES ('custom-typing-copy', 0, 'Card 1', '{{Front}}\n\n{{type:Back}}', ?)`
    ).run(OLD_BASIC_TYPING_BACK);

    // Run migration 048
    runMigrations(db, migrations);
    assert.equal(getBack(BASIC_TYPING_NOTE_TYPE_ID), NEW_BASIC_TYPING_BACK);
    assert.equal(getBack('custom-typing-copy'), OLD_BASIC_TYPING_BACK, 'copied user type must stay untouched');

    // Safe to run twice (idempotent)
    migration048.up(db);
    assert.equal(getBack(BASIC_TYPING_NOTE_TYPE_ID), NEW_BASIC_TYPING_BACK);

    // Reversible via down() while still at NEW_BASIC_TYPING_BACK
    migration048.down!(db);
    assert.equal(getBack(BASIC_TYPING_NOTE_TYPE_ID), OLD_BASIC_TYPING_BACK);

    // Customized stock-basic-typing back is left untouched by up()
    const customBack = '{{FrontSide}}<hr id=answer><div>{{Back}}</div>';
    db.prepare(`UPDATE card_note_template SET back = ? WHERE note_type_id = ? AND ord = 0`).run(
      customBack,
      BASIC_TYPING_NOTE_TYPE_ID
    );
    migration048.up(db);
    assert.equal(getBack(BASIC_TYPING_NOTE_TYPE_ID), customBack, 'user-edited built-in back must stay untouched');

    // down() also leaves customized back untouched
    migration048.down!(db);
    assert.equal(getBack(BASIC_TYPING_NOTE_TYPE_ID), customBack);
  } finally {
    db.close();
  }
});

test('KEY-918: existing card created before migration 048 compares typed answers using the updated template', () => {
  const db = freshDb(47);
  try {
    const repo = new CardNoteRepository(db);
    const created = repo.saveNote({
      noteTypeId: BASIC_TYPING_NOTE_TYPE_ID,
      fields: { Front: 'ما عاصمة مصر؟', Back: 'القَاهِرَة' },
      deckId: 'memorization',
    });
    assert.equal(created.cards.length, 1);
    // Stored back from pre-048 had no type comparison
    assert.ok(!created.cards[0].back.includes('type-answer-comparison'));

    // Upgrade via migration 048
    runMigrations(db, migrations);

    // Review screen renders from live CardNote + CardNoteType template
    const note = repo.getNote(created.note.id)!;
    const noteType = repo.getNoteType(note.noteTypeId)!;
    const tpl = noteType.templates[0];
    const frontHtml = renderTemplate(tpl.front, { fields: note.fields, cardOrd: 0 }, 'front');
    const backRight = renderTemplate(
      tpl.back,
      { fields: note.fields, cardOrd: 0, frontRendered: frontHtml, typedAnswer: 'القاهرة' },
      'back'
    );
    assert.ok(backRight.includes('type-answer-comparison'));
    assert.ok(backRight.includes('data-correct="1"'));
    assert.ok(backRight.includes('<span class="type-good">القَاهِرَة</span>'));
    assert.ok(!backRight.includes('type-bad'));
    assert.ok(!backRight.includes('type-missed'));
  } finally {
    db.close();
  }
});

test('KEY-918: computeTypeDiff and renderTemplate compare Latin and Arabic (with/without tashkeel), group spans, and keep empty answers clean', () => {
  // Latin: exact, wrong, missing, grouped spans, LTR
  const latinOk = computeTypeDiff('Paris', 'Paris', true);
  assert.equal(latinOk.isCorrect, true);
  assert.ok(latinOk.html.includes('dir="ltr"'));
  assert.ok(latinOk.html.includes('<span class="type-good">Paris</span>'));

  const latinWrong = computeTypeDiff('Pariz', 'Paris', true);
  assert.equal(latinWrong.isCorrect, false);
  assert.ok(latinWrong.html.includes('dir="ltr"'));
  assert.ok(latinWrong.html.includes('<span class="type-good">Pari</span>'), 'neighbouring good chars grouped');
  assert.ok(latinWrong.html.includes('<span class="type-bad">z</span>'));
  assert.ok(latinWrong.html.includes('<span class="type-missed">s</span>'));

  // Arabic with tashkeel vs typed without tashkeel (type:nc = ignoreCombining true)
  const expectedAr = 'قَالَ رَسُولُ اللَّهِ';
  const typedPlain = 'قال رسول الله';
  const arNc = computeTypeDiff(typedPlain, expectedAr, true);
  assert.equal(arNc.isCorrect, true);
  assert.ok(arNc.html.includes('dir="rtl"'));
  assert.ok(
    arNc.html.includes(`<span class="type-good">${expectedAr}</span>`),
    'full vowelled Arabic phrase preserved intact in a single span without truncation'
  );

  // Arabic with hamza + tashkeel vs plain alef without tashkeel
  const hadithAr = 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ';
  const arHamza = computeTypeDiff('انما الاعمال بالنيات', hadithAr, true);
  assert.equal(arHamza.isCorrect, true);
  assert.ok(arHamza.html.includes(`<span class="type-good">${hadithAr}</span>`));

  // Arabic partial mistake: neighbouring letters of same kind are grouped for cursive joining
  const arWrong = computeTypeDiff('انما الاقوال بالنيات', hadithAr, true);
  assert.equal(arWrong.isCorrect, false);
  assert.ok(arWrong.html.includes('dir="rtl"'));
  assert.ok(arWrong.html.includes('<span class="type-bad">قو</span>'), 'adjacent bad Arabic letters grouped');
  assert.ok(arWrong.html.includes('<span class="type-missed">عْمَ</span>'), 'adjacent missing Arabic letters grouped with tashkeel');
  assert.ok(arWrong.html.includes('<span class="type-good">الُ بِالنِّيَّاتِ</span>'), 'trailing good Arabic run grouped');

  // Strict mode (ignoreCombining = false) still catches missing tashkeel
  const arStrict = computeTypeDiff(typedPlain, expectedAr, false);
  assert.equal(arStrict.isCorrect, false);

  // Empty answer shows only the right answer cleanly without red/missed spans
  const tplBack = NEW_BASIC_TYPING_BACK;
  const emptyRendered = renderTemplate(
    tplBack,
    { fields: { Front: 'Q', Back: 'القَاهِرَة' }, frontRendered: 'Q', typedAnswer: '' },
    'back'
  );
  assert.ok(emptyRendered.includes('القَاهِرَة'));
  assert.ok(!emptyRendered.includes('type-bad'));
  assert.ok(!emptyRendered.includes('type-missed'));
  assert.ok(!emptyRendered.includes('type-diff'));

  const whitespaceRendered = renderTemplate(
    tplBack,
    { fields: { Front: 'Q', Back: 'Paris' }, frontRendered: 'Q', typedAnswer: '   ' },
    'back'
  );
  assert.ok(whitespaceRendered.includes('Paris'));
  assert.ok(!whitespaceRendered.includes('type-bad'));
  assert.ok(!whitespaceRendered.includes('type-missed'));
});

test('KEY-918: Anki .apkg export and round-trip import preserve updated stock-basic-typing template', () => {
  const db = freshDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-key918-apkg-'));
  const media = new CardMediaStore(path.join(dir, 'media'));
  try {
    const repo = new CardNoteRepository(db);
    repo.saveNote({
      noteTypeId: BASIC_TYPING_NOTE_TYPE_ID,
      fields: { Front: 'Capital of France', Back: 'Paris' },
      deckId: 'memorization',
    });

    const outPath = path.join(dir, 'typing.apkg');
    const report = new AnkiExportService(db, media).exportToFile(outPath);
    assert.equal(report.notes, 1);
    assert.equal(report.cards, 1);

    const pkg = readAnkiPackage(outPath);
    const models = [...pkg.models.values()];
    assert.equal(models.length, 1);
    const tmpls = models[0].tmpls as Array<{ qfmt: string; afmt: string }>;
    assert.equal(tmpls[0].qfmt, '{{Front}}\n\n{{type:Back}}');
    assert.equal(tmpls[0].afmt, NEW_BASIC_TYPING_BACK);

    // Round-trip into a fresh database
    const db2 = freshDb();
    try {
      const imp = new AnkiImportService(db2, new CardMediaStore(path.join(dir, 'media2'))).importFile(outPath);
      assert.equal(imp.notes.added, 1);
      assert.equal(imp.cards.added, 1);
    } finally {
      db2.close();
    }
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('KEY-919: cardTextForList and cardTextForSingleLine extract clean plain text for Quran, Hadith, Poetry, Cloze, Narrator, and Picture cards', () => {
  const db = freshDb();
  try {
    const repo = new CardNoteRepository(db);

    const quran = repo.saveNote({
      noteTypeId: 'stock-quran',
      fields: { Surah: 'الفاتحة ٥', Ayah: 'إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ', Translation: 'You alone we worship', Notes: '' },
      deckId: 'memorization',
    });
    const quranLine = cardTextForSingleLine(quran.cards[0].front, 'front', 'Picture');
    assert.equal(quranLine, 'الفاتحة ٥ · إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ');
    assert.ok(!quranLine.includes('<') && !quranLine.includes('div') && !quranLine.includes('surah'));

    const hadith = repo.saveNote({
      noteTypeId: 'stock-hadith',
      fields: { Bab: 'باب بدء الوحي', Hadith: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ', Sharh: '' },
      deckId: 'memorization',
    });
    assert.equal(cardTextForSingleLine(hadith.cards[0].front, 'front', 'Picture'), 'باب بدء الوحي');

    const poetry = repo.saveNote({
      noteTypeId: 'stock-poetry',
      fields: { Poet: 'امرؤ القيس', Poem: 'قفا نبك من ذكرى حبيب ومنزل', Sharh: '' },
      deckId: 'memorization',
    });
    assert.equal(
      cardTextForSingleLine(poetry.cards[0].front, 'front', 'Picture'),
      'امرؤ القيس · قفا نبك من ذكرى حبيب ومنزل'
    );

    const cloze = repo.saveNote({
      noteTypeId: 'stock-cloze',
      fields: { Text: 'The capital of {{c1::France}} is {{c2::Paris::city}}', 'Back Extra': 'Europe' },
      deckId: 'memorization',
    });
    assert.equal(
      cardTextForSingleLine(cloze.cards[0].front, 'front', 'Picture'),
      'The capital of [...] is Paris'
    );
    assert.equal(
      cardTextForSingleLine(cloze.cards[1].front, 'front', 'Picture'),
      'The capital of France is [city]'
    );

    const narrator = repo.saveNote({
      noteTypeId: NARRATOR_NOTE_TYPE_ID,
      fields: { Name: 'أبو هريرة', Kunya: 'أبو هريرة', Nasab: '', Laqab: '', Tabaqah: 'صحابي', Death: '57', Grade: '', Teachers: '', Students: '' },
      deckId: 'memorization',
    });
    assert.equal(cardTextForSingleLine(narrator.cards[0].front, 'front', 'Picture'), 'أبو هريرة');

    // Image Occlusion without Header -> falls back to short localized picture word
    const ioNoHeader = repo.saveNote({
      noteTypeId: IMAGE_OCCLUSION_NOTE_TYPE_ID,
      fields: {
        Occlusion: '{{c1::image-occlusion:rect:left=.1:top=.1:width=.2:height=.2:oi=1}}',
        Image: '<img src="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png">',
        Header: '',
        'Back Extra': '',
        Comments: '',
      },
      deckId: 'memorization',
    });
    assert.equal(cardTextForSingleLine(ioNoHeader.cards[0].front, 'front', 'Picture'), 'Picture');
    assert.equal(cardTextForSingleLine(ioNoHeader.cards[0].front, 'front', 'صورة'), 'صورة');
    assert.equal(cardTextForList(ioNoHeader.cards[0].front, 'front'), '');

    // Plain image-only card -> short picture word
    assert.equal(cardTextForSingleLine('<img src="diagram.png">', 'front', 'Picture'), 'Picture');
    assert.equal(cardTextForSingleLine('<img src="diagram.png">', 'front', 'صورة'), 'صورة');
  } finally {
    db.close();
  }
});

test('KEY-919: RevisionBrowserService searches plain words and ignores HTML markup like "class" and "div"', () => {
  const db = freshDb();
  try {
    const repo = new CardNoteRepository(db);
    const browser = new RevisionBrowserService(db);

    repo.saveNote({
      noteTypeId: 'stock-quran',
      fields: { Surah: 'الفاتحة ٥', Ayah: 'إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ', Translation: 'You alone we worship', Notes: '' },
      deckId: 'memorization',
    });
    repo.saveNote({
      noteTypeId: 'stock-hadith',
      fields: { Bab: 'باب بدء الوحي', Hadith: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ', Sharh: 'شرح الحديث' },
      deckId: 'memorization',
    });
    repo.saveNote({
      noteTypeId: 'stock-poetry',
      fields: { Poet: 'امرؤ القيس', Poem: 'قفا نبك من ذكرى حبيب ومنزل', Sharh: '' },
      deckId: 'memorization',
    });
    repo.saveNote({
      noteTypeId: 'stock-cloze',
      fields: { Text: 'The capital of {{c1::Morocco}} is Rabat', 'Back Extra': '' },
      deckId: 'memorization',
    });
    repo.saveNote({
      noteTypeId: IMAGE_OCCLUSION_NOTE_TYPE_ID,
      fields: {
        Occlusion: '{{c1::image-occlusion:rect:left=.1:top=.1:width=.2:height=.2:oi=1}}',
        Image: '<img src="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png">',
        Header: '',
        'Back Extra': '',
        Comments: '',
      },
      deckId: 'memorization',
    });

    assert.equal(browser.browse({}).total, 5);

    // Searching HTML tag/attribute names must find 0 cards
    for (const markupToken of ['class', 'div', 'span', 'surah', 'script', 'image-occlusion-container', 'cloze']) {
      assert.equal(
        browser.browse({ search: markupToken }).total,
        0,
        `searching "${markupToken}" must not match HTML markup`
      );
    }

    // Searching real plain words (including Arabic without tashkeel & Cloze hidden answer) succeeds
    assert.equal(browser.browse({ search: 'اياك نعبد' }).total, 1);
    assert.equal(browser.browse({ search: 'انما الاعمال' }).total, 1);
    assert.equal(browser.browse({ search: 'امرؤ القيس' }).total, 1);
    assert.equal(browser.browse({ search: 'Morocco' }).total, 1, 'finds cloze hidden answer on back');
    assert.equal(browser.browse({ search: 'Rabat' }).total, 1);
    assert.equal(browser.browse({ search: 'worship' }).total, 1);
  } finally {
    db.close();
  }
});
