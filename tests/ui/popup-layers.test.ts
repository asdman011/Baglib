import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// A popup with a dark backdrop is written inside <Layer>, <Modal> or <Sheet>: those put it over the app's bars (KEY-509).
test('KEY-509: every file with a full-page popup layer uses a shared layer', () => {
  const root = path.resolve('src/renderer/components');
  const own = /ui[\/]|QuranVerseWindow|QuranAyahInspector|PdfWorkstationPanel|AppLayout/u;
  const missing: string[] = [];
  const walk = (folder: string) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (file.endsWith('.tsx') && !own.test(path.relative(root, file))) {
        const text = fs.readFileSync(file, 'utf8');
        if (/"[^"]*\bfixed\b[^"]*\binset-0\b[^"]*\bbg-black\//u.test(text) && !/<(Layer|Modal|Sheet)\b|createPortal/u.test(text)) missing.push(path.relative(root, file));
      }
    }
  };
  walk(root);
  assert.deepEqual(missing, []);
});

test('KEY-509: the menus of clipped bars are drawn at the top of the page', () => {
  for (const file of ['layout/NewObjectMenu.tsx', 'notes/NoteEditorPane.tsx', 'reader/ReaderHeader.tsx']) assert.match(fs.readFileSync(path.resolve('src/renderer/components', file), 'utf8'), /<Menu portal\b/u, file);
});
