/* eslint-disable @typescript-eslint/no-require-imports */
// KEY-740: the app's entry point. It turns on Node's compile cache before loading the main code, so later starts reuse
// V8's compiled code for the large main file instead of compiling it again. The cache sits in BagLib's standard data
// folder; it is only a cache, keyed by the file's contents, and a missing or stale one just means a normal compile.
// BAGLIB_COMPILE_CACHE=0 turns it off (for timing comparisons).
import { app } from 'electron';
import path from 'node:path';
import nodeModuleBase from 'node:module';

// Node 22.8+ has these; the project's @types/node (20) doesn't describe them yet.
const nodeModule = nodeModuleBase as typeof nodeModuleBase & {
  enableCompileCache?: (directory?: string) => unknown;
  flushCompileCache?: () => void;
};

let cacheOn = false;
if (process.env.BAGLIB_COMPILE_CACHE !== '0' && typeof nodeModule.enableCompileCache === 'function') {
  try {
    nodeModule.enableCompileCache(path.join(app.getPath('userData'), 'compile-cache'));
    cacheOn = true;
  } catch {
    // An unwritable folder only means no cache.
  }
}

// A computed path keeps the bundler from inlining the main file into this one.
require(path.join(__dirname, 'index.js'));

// Node writes the cache when the process exits normally, which an Electron quit can skip. Write it once the start has
// settled instead (it only writes what changed).
if (cacheOn && typeof nodeModule.flushCompileCache === 'function') {
  setTimeout(() => { try { nodeModule.flushCompileCache?.(); } catch { /* cache only */ } }, 8000).unref?.();
}
