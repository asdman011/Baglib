import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Global themed scrollbars in globals.css define rounded tokens, scrollbar-color/width, and ::-webkit-scrollbar* rules (KEY-315)', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../../src/renderer/app/globals.css'), 'utf8');

  const rootMatch = css.match(/:root\s*\{([\s\S]*?)\}/);
  assert.ok(rootMatch, ':root block exists in globals.css');
  const rootBlock = rootMatch[1];
  assert.match(rootBlock, /--scrollbar-track:\s*transparent;/, 'Light mode defines thin transparent scrollbar track');
  assert.match(
    rootBlock,
    /--scrollbar-thumb:\s*color-mix\(in srgb,\s*var\(--color-text-muted-val\)/,
    'Light mode defines warm grey thumb from tokens'
  );
  assert.match(
    rootBlock,
    /--scrollbar-thumb-hover:\s*var\(--color-text-muted-val\);/,
    'Light mode defines darker hover thumb from tokens'
  );

  const darkMatch = css.match(/\.dark\s*\{([\s\S]*?)\}/);
  assert.ok(darkMatch, '.dark block exists in globals.css');
  const darkBlock = darkMatch[1];
  assert.match(darkBlock, /--scrollbar-track:\s*transparent;/, 'Dark mode defines thin transparent scrollbar track');
  assert.match(
    darkBlock,
    /--scrollbar-thumb:\s*color-mix\(in srgb,\s*var\(--color-text-muted-val\)/,
    'Dark mode defines subtle light-grey thumb from tokens (not white)'
  );
  assert.doesNotMatch(darkBlock, /--scrollbar-thumb:\s*#fff/i, 'Dark mode thumb is never white');
  assert.match(
    darkBlock,
    /--scrollbar-thumb-hover:\s*color-mix\(in srgb,\s*var\(--color-text-muted-val\)/,
    'Dark mode defines darker hover thumb from tokens'
  );

  assert.match(css, /scrollbar-width:\s*thin;/, 'Defines scrollbar-width: thin');
  assert.match(
    css,
    /scrollbar-color:\s*var\(--scrollbar-thumb\)\s+var\(--scrollbar-track\);/,
    'Defines scrollbar-color from tokens'
  );
  assert.match(css, /\*::-webkit-scrollbar\s*\{[\s\S]*?width:\s*10px;/, 'Defines ::-webkit-scrollbar dimensions');
  assert.match(
    css,
    /\*::-webkit-scrollbar-thumb\s*\{[\s\S]*?border-radius:\s*9999px;[\s\S]*?border:\s*3px solid transparent;/,
    'Defines fully rounded thin ::-webkit-scrollbar-thumb'
  );
  assert.match(
    css,
    /\*::-webkit-scrollbar-thumb:hover\s*\{[\s\S]*?background-color:\s*var\(--scrollbar-thumb-hover\);[\s\S]*?border-width:\s*1\.5px;/,
    'Thumb gets slightly wider and darker on hover'
  );
  assert.match(
    css,
    /\.pdf-native-viewer-container\s*\{[\s\S]*?scrollbar-width:\s*auto\s*!important;/,
    'Never hides needed scrollbar in PDF viewer container'
  );
});
