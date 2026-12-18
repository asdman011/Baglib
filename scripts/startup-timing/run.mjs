import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const [, , repo, dataDir, label = 'run', runsArg = '3'] = process.argv;

if (!repo || !dataDir) {
  console.error('Usage: node scripts/startup-timing/run.mjs <repo> <dataDir> [label] [runs]');
  process.exit(1);
}

const runs = Number(runsArg) || 3;
const electron = path.join(repo, 'node_modules/electron/dist/electron.exe');

function isPortListening(port = 3000) {
  return new Promise(resolve => {
    const s = net.connect({ host: '127.0.0.1', port });
    const done = ok => { s.destroy(); resolve(ok); };
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
    s.setTimeout(1000, () => done(false));
  });
}

function warmHttp(timeoutMs = 60_000) {
  return new Promise(resolve => {
    const req = http.get('http://127.0.0.1:3000/', res => {
      res.resume();
      res.once('end', () => resolve(res.statusCode >= 200 && res.statusCode < 500));
    });
    req.on('error', () => resolve(false));
    req.setTimeout(timeoutMs, () => { req.destroy(); resolve(false); });
  });
}

let devServer = null;
async function ensureRendererServer() {
  if (await isPortListening(3000)) {
    await warmHttp(60_000);
    return false;
  }
  devServer = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npm',
    process.platform === 'win32' ? ['/c', 'npm', 'run', 'dev:next'] : ['run', 'dev:next'],
    { cwd: repo, stdio: 'ignore', windowsHide: true },
  );
  for (let i = 0; i < 120; i++) {
    if (await isPortListening(3000)) {
      if (await warmHttp(60_000)) return true;
    }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('Timed out waiting for renderer dev server on :3000');
}

function stopRendererServer() {
  if (!devServer || !devServer.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(devServer.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try { devServer.kill('SIGTERM'); } catch {}
  }
  devServer = null;
}

try {
  // BAGLIB_RENDERER=export times the built page (npm run build:renderer) instead of the dev server.
  if (process.env.BAGLIB_RENDERER !== 'export') await ensureRendererServer();
  for (let i = 1; i <= runs; i++) {
    const env = {
      ...process.env,
      BAGLIB_REPO: repo,
      BAGLIB_DATA_DIR: dataDir,
      BAGLIB_LAUNCH_MS: String(Date.now()),
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_LIVE_HARNESS: '1',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const out = await new Promise(res => {
      const c = spawn(electron, [path.join(__dirname, 'main.cjs')], { env, cwd: repo, windowsHide: true });
      let buf = '';
      c.stdout.on('data', d => { buf += d; });
      c.stderr.on('data', d => { buf += d; });
      const kill = setTimeout(() => {
        if (process.platform === 'win32' && c.pid) {
          spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } else {
          try { c.kill('SIGKILL'); } catch {}
        }
      }, 90000);
      c.on('exit', () => { clearTimeout(kill); res(buf); });
    });
    const line = out.split('\n').find(l => l.startsWith('STARTUP_JSON'));
    const addonDisabledLines = out.split(/\r?\n/).filter(l => /addon-disabled/i.test(l));
    if (line) {
      try {
        const parsed = JSON.parse(line.slice(13));
        parsed.addonDisabledInOutput = addonDisabledLines.map(l => l.trim().slice(0, 200));
        console.log(label, i, JSON.stringify(parsed));
      } catch {
        console.log(label, i, line.slice(13));
      }
    } else {
      console.log(label, i, 'NO RESULT\n' + out.slice(-1500));
    }
  }
} finally {
  stopRendererServer();
}
process.exit(0);
