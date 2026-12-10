import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

interface BundleBaseline {
  recordedAt: string;
  initialJsTotalBytes: number;
  largestInitialChunkBytes: number;
  maxGrowthRatio: number;
}

const REPO_ROOT = path.resolve(__dirname, '../..');
const OUT_DIR = path.join(REPO_ROOT, 'out');
const INDEX_HTML = path.join(OUT_DIR, 'index.html');
const BASELINE_PATH = path.join(__dirname, 'renderer-bundle-baseline.json');

export function measureInitialRendererBundle(outDir = OUT_DIR): {
  scripts: Array<{ src: string; bytes: number }>;
  totalBytes: number;
  largestBytes: number;
} | null {
  const indexPath = path.join(outDir, 'index.html');
  if (!fs.existsSync(indexPath)) return null;
  const html = fs.readFileSync(indexPath, 'utf8');
  const srcs = [...new Set([...html.matchAll(/src="(\/_next\/static\/chunks\/[^"]+\.js)"/g)].map(m => m[1]))];
  const scripts = srcs.map(src => {
    const filePath = path.join(outDir, src);
    const bytes = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
    return { src, bytes };
  });
  const totalBytes = scripts.reduce((sum, item) => sum + item.bytes, 0);
  const largestBytes = scripts.reduce((max, item) => Math.max(max, item.bytes), 0);
  return { scripts, totalBytes, largestBytes };
}

describe('KEY-589: Renderer startup bundle size guard', () => {
  it('stays within 10% of the recorded main renderer chunk size after build:renderer', (t) => {
    const measured = measureInitialRendererBundle();
    if (!measured) {
      t.skip('out/index.html not built yet (run npm run build:renderer)');
      return;
    }
    const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')) as BundleBaseline;
    const maxTotal = Math.ceil(baseline.initialJsTotalBytes * (1 + baseline.maxGrowthRatio));
    const maxLargest = Math.ceil(baseline.largestInitialChunkBytes * (1 + baseline.maxGrowthRatio));

    t.diagnostic(
      `Initial renderer JS: ${(measured.totalBytes / 1024).toFixed(1)} KB ` +
      `(baseline ${(baseline.initialJsTotalBytes / 1024).toFixed(1)} KB, limit ${(maxTotal / 1024).toFixed(1)} KB); ` +
      `largest chunk: ${(measured.largestBytes / 1024).toFixed(1)} KB ` +
      `(baseline ${(baseline.largestInitialChunkBytes / 1024).toFixed(1)} KB, limit ${(maxLargest / 1024).toFixed(1)} KB); ` +
      `chunks: ${measured.scripts.length}`
    );

    assert.ok(measured.scripts.length > 0, 'out/index.html should reference built renderer chunks');
    assert.ok(
      measured.totalBytes <= maxTotal,
      `Initial renderer JS grew more than ${Math.round(baseline.maxGrowthRatio * 100)}%: ` +
      `${measured.totalBytes} bytes > limit ${maxTotal} bytes (baseline ${baseline.initialJsTotalBytes} bytes). ` +
      `Check for accidental static imports of deferred screens or heavy libraries.`
    );
    assert.ok(
      measured.largestBytes <= maxLargest,
      `Largest initial renderer chunk grew more than ${Math.round(baseline.maxGrowthRatio * 100)}%: ` +
      `${measured.largestBytes} bytes > limit ${maxLargest} bytes (baseline ${baseline.largestInitialChunkBytes} bytes).`
    );
  });
});
