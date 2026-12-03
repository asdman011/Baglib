/**
 * 2026-12-03: the card editor says which side of the card each field shows on, built-in note types included.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrations } from '../../src/main/database/migrations';
import { runMigrations } from '../../src/main/database/migrator';
import { CardNoteRepository } from '../../src/main/database/repositories/card-note.repository';
import { fieldSides } from '../../src/shared/revision/field-sides';

test('basic, reversed and cloze templates give front, back, both and cloze', () => {
  const field = (name: string) => ({ name, ord: 0, sticky: false, rtl: false, font: '', size: 0, sourceText: false });
  const basic = { kind: 'standard', fields: [field('Front'), field('Back'), field('Extra')], templates: [{ ord: 0, name: 'Card 1', front: '{{Front}}', back: '{{FrontSide}}<hr id=answer>{{Back}}{{#Extra}}{{Extra}}{{/Extra}}' }] };
  assert.deepEqual(fieldSides(basic as never), { Front: 'front', Back: 'back', Extra: 'back' });
  const reversed = { ...basic, templates: [...basic.templates, { ord: 1, name: 'Card 2', front: '{{Back}}', back: '{{FrontSide}}<hr id=answer>{{Front}}' }] };
  assert.deepEqual(fieldSides(reversed as never), { Front: 'both', Back: 'both', Extra: 'back' });
  const cloze = { kind: 'cloze', fields: [field('Text'), field('Back Extra'), field('Hidden')], templates: [] };
  assert.deepEqual(fieldSides(cloze as never), { Text: 'cloze', 'Back Extra': 'back', Hidden: 'none' });
  const typed = { kind: 'standard', fields: [field('Q'), field('A')], templates: [{ ord: 0, name: 'T', front: '{{Q}} {{type:A}}', back: '{{FrontSide}}' }] };
  assert.deepEqual(fieldSides(typed as never), { Q: 'front', A: 'back' });
});

test('every built-in note type shows at least one field on the front', () => {
  const db = new Database(':memory:');
  runMigrations(db, migrations);
  const types = new CardNoteRepository(db).listNoteTypes().filter(type => type.stockKind);
  assert.ok(types.length > 3);
  for (const type of types) {
    const sides = Object.values(fieldSides(type));
    assert.ok(sides.some(side => side === 'front' || side === 'both' || side === 'cloze'), `${type.name}: ${JSON.stringify(fieldSides(type))}`);
  }
  // A poem (progressive context cloze) shows its poem field verse by verse, the hidden part on the back.
  const poem = types.find(type => type.kind === 'context_cloze');
  if (poem) assert.ok(Object.values(fieldSides(poem)).includes('cloze'), JSON.stringify(fieldSides(poem)));
  db.close();
});
