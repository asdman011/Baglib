import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('src/renderer');
const files = (directory: string): string[] => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? files(path.join(directory, entry.name)) : /\.tsx?$/.test(entry.name) ? [path.join(directory, entry.name)] : []);

describe('KEY-784: text on primary buttons', () => {
  it('uses the theme token that exists, not an undefined "foreground" colour', () => {
    const css = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');
    assert.match(css, /--color-primary-contrast:/);
    assert.doesNotMatch(css, /--color-primary-foreground:/);
    const wrong = files(path.join(root, 'components')).filter(file => /primary-foreground/.test(fs.readFileSync(file, 'utf8')));
    assert.deepEqual(wrong.map(file => path.relative(root, file)), []);
  });
});
