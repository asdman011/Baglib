// Live tests and the user's clipboard.
//
// privateClipboard(clipboard): use this first. Copies made through Electron's clipboard in the main process go to memory,
//   so the Windows clipboard is never touched. capturePageCopies(evaluate) does the same for navigator.clipboard.writeText.
// guardClipboard(): only for a test that cannot work without the real clipboard (a native copy or paste). It keeps every
//   readable format and puts them back, also when the test crashes. Await release() before the test exits.
const path = require('node:path');
const { spawn } = require('node:child_process');

function privateClipboard(clipboard) {
  let text = '';
  clipboard.writeText = value => { text = String(value); };
  clipboard.readText = () => text;
  clipboard.clear = () => { text = ''; };
  return { get text() { return text; }, clear() { text = ''; } };
}

/** Call again after each page load. Read the copy with takePageCopy. */
const capturePageCopies = evaluate => evaluate("window.__copied = ''; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__copied = String(text); } } }); true");
const takePageCopy = evaluate => evaluate("(() => { const text = window.__copied || ''; window.__copied = ''; return text; })()");

async function guardClipboard() {
  if (process.platform !== 'win32') return { release: async () => 'unsupported' };
  // Through cmd.exe: Windows ends a test's own children together with it, but not their children, so the guard outlives a crash.
  const child = spawn('cmd.exe', ['/d', '/c', 'powershell.exe', '-NoProfile', '-STA', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'clipboard-guard.ps1'), '-TestProcess', String(process.pid)], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let output = '';
  let exited = false;
  const closed = new Promise(resolve => child.once('close', () => { exited = true; resolve(); }));
  child.stdout.on('data', data => { output += data; });
  for (let i = 0; i < 300 && !output.includes('ready') && !exited; i++) await new Promise(resolve => setTimeout(resolve, 100));
  if (!output.includes('ready')) { child.kill(); throw new Error('The clipboard could not be kept, so the test does not use it'); }
  return {
    async release() {
      child.stdin.end();
      await closed;
      const [result, formats] = output.trim().split(/\r?\n/u).at(-1).split(' ');
      if (result === 'failed') throw new Error('The clipboard could not be put back');
      return { result, formats: Number(formats) };
    },
  };
}

module.exports = { privateClipboard, capturePageCopies, takePageCopy, guardClipboard };
