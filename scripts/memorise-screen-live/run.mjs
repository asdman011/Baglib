// KEY-653 live check: memorisation cards & review screen in Arabic and English (empty and with cards).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import electron from 'electron';
import next from 'next';
import { rendererAnswers } from '../lib/renderer.mjs';

const root = fs.realpathSync('.baglib-data');
const evidence = path.join(root, 'memorise-screen-evidence');
fs.rmSync(evidence, { recursive: true, force: true });
fs.mkdirSync(evidence, { recursive: true });
const log = fs.openSync(path.join(evidence, 'run.log'), 'a');

let renderer;
let server;
if (!(await rendererAnswers())) {
  renderer = next({ dev: true, quiet: true, dir: path.resolve('src/renderer'), hostname: '127.0.0.1', port: 3000 });
  await renderer.prepare();
  server = http.createServer(renderer.getRequestHandler());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(3000, '127.0.0.1', resolve);
  });
}

const runOne = (lang) =>
  new Promise((resolve, reject) => {
    const profile = fs.mkdtempSync(path.join(root, `memorise-${lang}-`));
    const env = {
      ...process.env,
      BAGLIB_MEMORISE_PROFILE: profile,
      BAGLIB_MEMORISE_EVIDENCE: evidence,
      BAGLIB_MEMORISE_LANG: lang,
      BAGLIB_REGISTER_PROTOCOL: '0',
      BAGLIB_DEV_URL: 'http://localhost:3000',
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.BAGLIB_LIVE_VISIBLE;
    const child = spawn(electron, ['scripts/memorise-screen-live/main.cjs', `--user-data-dir=${profile}`], {
      env,
      stdio: ['ignore', log, log],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* gone */
      }
    }, 180_000);
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timer);
      fs.rmSync(profile, { recursive: true, force: true });
      resolve(code ?? 1);
    });
  });

let exitCode = 1;
try {
  for (const lang of ['ar', 'en']) {
    const code = await runOne(lang);
    const errorFile = path.join(evidence, `error-${lang}.txt`);
    assert.equal(code, 0, fs.existsSync(errorFile) ? fs.readFileSync(errorFile, 'utf8') : `exit ${code}`);
    const result = JSON.parse(fs.readFileSync(path.join(evidence, `result-${lang}.json`), 'utf8'));
    assert.equal(result.navFound, true, `${lang}: nav item notes-cards must exist`);
    assert.equal(result.emptyDecksState.dir, lang === 'ar' ? 'rtl' : 'ltr');
    assert.ok(result.emptyDecksState.cardsViewRect.h > 400, `${lang}: empty cards view must not have height 0`);
    assert.equal(result.emptyDecksState.hasEmptyState, true, `${lang}: clear empty state shown when no cards`);
    assert.equal(result.emptyDecksState.hasEmptyAddBtn, true, `${lang}: Add CTA shown in empty state`);
    assert.ok(result.emptyDecksState.textLength > 40, `${lang}: empty cards screen must not be blank`);
    assert.equal(result.emptyReviewState.hasEmptyReviewState, true, `${lang}: empty review screen explains how to make cards`);
    assert.equal(result.uiAddedDeckVisible, true, `${lang}: card added via UI Add modal appears in decks`);
    assert.ok(result.withCardsDecksState.deckRows >= 1, `${lang}: at least 1 deck shown with cards`);
    assert.equal(result.reviewFrontState.hasSrsCard, true, `${lang}: review screen renders card front`);
    assert.ok(result.cardFrameFront?.inner?.htmlWidth > 100, `${lang}: front card iframe laid out (not 0x0)`);
    assert.ok(result.cardFrameFront?.inner?.cardHeight > 10, `${lang}: front card content height > 10px`);
    assert.ok(result.cardFrameFront?.inner?.text?.length > 10, `${lang}: front card text rendered inside iframe`);
    assert.ok(result.cardFrameFront?.nonBgPixels > 50, `${lang}: front card pixels visibly painted (not blank)`);
    assert.ok(result.reviewBackState?.hasAnswer, `${lang}: reveal shows answer`);
    assert.ok(result.cardFrameBack?.inner?.htmlWidth > 100, `${lang}: back card iframe laid out (not 0x0)`);
    assert.ok(result.cardFrameBack?.inner?.cardHeight > 10, `${lang}: back card content height > 10px`);
    assert.ok(result.cardFrameBack?.inner?.text?.length > 20, `${lang}: back card answer text rendered inside iframe`);
    assert.ok(result.cardFrameBack?.nonBgPixels > 80, `${lang}: back card pixels visibly painted (not blank)`);
    assert.equal(result.graded, true, `${lang}: grading review card succeeded`);
    assert.deepEqual(result.consoleErrors, [], `${lang}: 0 console errors`);
    assert.deepEqual(result.pageErrors, [], `${lang}: 0 page errors`);
    console.log(
      `[memorise-screen-live] ${lang}: PASS (empty=${result.emptyDecksState.hasEmptyState}, decks=${result.withCardsDecksState.deckRows}, frontPx=${result.cardFrameFront.nonBgPixels}, backPx=${result.cardFrameBack.nonBgPixels}, graded=${result.graded}, errors=0)`,
    );
  }
  exitCode = 0;
} finally {
  await Promise.race([
    (async () => {
      try {
        server?.closeAllConnections?.();
        server?.close();
      } catch {
        /* closed */
      }
      if (renderer) await renderer.close().catch(() => {});
    })(),
    new Promise((resolve) => setTimeout(resolve, 10_000)),
  ]);
  fs.closeSync(log);
  process.exit(exitCode);
}
