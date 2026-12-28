// KEY-869, KEY-870, KEY-876: a colour class whose name the theme does not have is dropped without a word, so a button
// loses its fill or its text; and the dark green of the fills can't be read as text in the dark theme.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RENDERER = path.resolve('src/renderer');
const THEME = new Set(
  [...fs.readFileSync(path.join(RENDERER, 'app/globals.css'), 'utf8').matchAll(/--color-([a-z0-9-]+)\s*:/g)].map(match => match[1]),
);
/** Names from other design systems that were typed here by mistake, besides the first words of the theme's own names. */
const FOREIGN = ['background', 'foreground', 'ink', 'paper', 'card', 'popover', 'input', 'brand', 'secondary', 'destructive', 'error', 'info'];
/** The theme sets its own amber but for the darkest step, which stays Tailwind's. */
const TAILWIND = /^amber-(50|[1-9]00|950)$/;
const FAMILIES = new Set([...[...THEME].map(name => name.split('-')[0]), ...FOREIGN]);
const COLOUR = /(?<![\w/-])(?:bg|text|border(?:-[tbsexylr])?|ring|fill|stroke|from|to|via|divide|outline|accent|caret|decoration|placeholder|shadow)-([a-z]+(?:-[a-z]+)*(?:-\d+)?)(?![\w-])/g;

const sources = fs.readdirSync(RENDERER, { recursive: true })
  .map(String)
  .filter(file => /\.tsx?$/.test(file) && !/(^|[\\/])(\.next|node_modules|locales)[\\/]/.test(file));

function unknownColours(text: string): string[] {
  return [...text.matchAll(COLOUR)]
    .filter(([, name]) => FAMILIES.has(name.split('-')[0]) && !THEME.has(name) && !TAILWIND.test(name))
    .map(match => match[0]);
}

/** The class lists of a line: what stands between two quotation marks, so the two sides of a choice stay apart. */
const classLists = (line: string) => line.split(/["'`]/).map(part => part.split(/\s+/));
const bare = (name: string) => name.replace(/^(?:[^\s:]+:)+/, '');

/** Dark green text is right only on a fill that is light in both themes. */
const darkGreenText = (line: string) =>
  classLists(line).some(list => list.some(name => /^text-primary(\/\d+)?$/.test(bare(name))) && !list.some(name => /^bg-(white|\[#8fd0a8\])$/.test(name)));

/** The green for text on the green fill: nearly the same colour in the light theme. */
const greenOnGreen = (line: string) => classLists(line).some(list => list.includes('bg-primary') && list.includes('text-primary-text'));

function places(test: (line: string) => boolean): string[] {
  return sources.flatMap(file => fs.readFileSync(path.join(RENDERER, file), 'utf8').split('\n')
    .flatMap((line, index) => (test(line) ? [`${file.replaceAll('\\', '/')}:${index + 1}`] : [])));
}

describe('colour names', () => {
  it('finds the names that were wrong', () => {
    const wrong = ['bg-primary-600', 'hover:bg-primary-700', 'border-border-base', 'text-text-primary', 'text-text-tertiary', 'text-primary-fg', 'text-foreground/80', 'bg-background', 'text-ink', 'bg-surface-subtle/40', 'hover:border-subtle-accent'];
    for (const name of wrong) assert.equal(unknownColours(`className="p-2 ${name} rounded"`).length, 1, name);
    const right = 'bg-primary text-primary-contrast border-border text-text text-text-muted/80 bg-amber-950 border-s-accent text-sm border-t bg-surface-raised';
    assert.deepEqual(unknownColours(right), []);
    assert.deepEqual(unknownColours("from '../../libs/reader/text-highlights'"), []);

    assert.equal(darkGreenText(`<Bot className="size-8 text-primary" />`), true);
    assert.equal(darkGreenText(`<b className="text-muted hover:text-primary" />`), true);
    assert.equal(darkGreenText(`<b className="bg-white text-primary" />`), false);
    assert.equal(darkGreenText(`<b className="text-primary-text bg-primary" />`), false);
    assert.equal(greenOnGreen(`<b className="bg-primary px-3 text-primary-text" />`), true);
    assert.equal(greenOnGreen("`${on ? 'bg-primary text-white' : 'text-primary-text'}`"), false);
  });

  it('every colour the screens use is in the theme', () => {
    assert.ok(THEME.has('primary') && THEME.has('text-muted') && sources.length > 300, 'the theme and the screens were read');
    assert.deepEqual(places(line => unknownColours(line).length > 0), []);
  });

  it('text and icons use the green for text (text-primary-text), not the green for fills (text-primary)', () => {
    assert.deepEqual(places(darkGreenText), []);
  });

  it('a filled button writes in text-primary-contrast, not in the green for text', () => {
    assert.deepEqual(places(greenOnGreen), []);
  });
});
