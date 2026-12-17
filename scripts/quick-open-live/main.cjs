// KEY-716 live check: verifies the + quick-open menu stays inside the app window in AR (RTL) & EN (LTR) at 1280px and 700px.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = process.env.BAGLIB_QO_PROFILE;
const evidence = process.env.BAGLIB_QO_EVIDENCE;
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;

app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3) errors.push(message);
  });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, tries = 200) => {
    for (let i = 0; i < tries; i++) {
      try { if (await evaluate(code)) return; } catch {}
      await pause(150);
    }
    throw new Error('Timed out waiting for: ' + code);
  };
  const key = (keyCode, modifiers = []) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  };
  const shot = async name => {
    await pause(300);
    fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };

  win.webContents.on('did-finish-load', () => {
    void evaluate("window.electronAPI && window.electronAPI.settings.set('onboarding.v1', { seen: true })").catch(() => {});
  });

  (async () => {
    win.setMinimumSize(320, 400);
    win.setContentSize(1280, 800);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');

    // Seed long Arabic and English recent items so truncation & dir="auto" are visible in the screenshots.
    const seededRecent = [
      { view: 'reader', target: 'book:long-en', title: 'New Scientist International Edition: 3 May 2026 — Deep Dive Into Quantum Computing', openedAt: Date.now() - 1000 },
      { view: 'lectures', target: 'lecture:long-ar', title: 'تعدد طرق تربية الأطفال وما بينها. ومن بينها العقاب. مقطع ممتع للمهندس أيمن عبد الرحيم', openedAt: Date.now() - 2000 },
      { view: 'reader', target: 'book:ar-2', title: 'قواعد الأحكام في مصالح الأنام — الإمام العز بن عبد السلام رحمه الله', openedAt: Date.now() - 3000 },
      { view: 'quran', target: 'quran:2:255', title: 'سورة البقرة — آية الكرسي (٢٥٥)', openedAt: Date.now() - 4000 },
      { view: 'sunnah', target: 'sunnah:Bukhari:1:1', title: 'Sahih al-Bukhari — Book of Revelation, Hadith 1 (Innama al-A\'malu bin-Niyyat)', openedAt: Date.now() - 5000 },
      { view: 'notes', target: 'note:n1', title: 'Study notes on Arabic morphology and syntax patterns across classical texts', openedAt: Date.now() - 6000 },
    ];
    await evaluate(`window.electronAPI.settings.set('workspace.recent.v1', ${JSON.stringify(seededRecent)})`);

    const summary = [];

    for (const language of ['ar', 'en']) {
      const rtl = language === 'ar';
      for (const width of [1280, 700]) {
        const height = width === 700 ? 600 : 800;
        errors.length = 0;
        await evaluate("(() => { window.__baglibDisableTabsPersist = true; return Promise.all(['workspace.tabs.v1', 'workspace.closed.v1'].map(k => window.electronAPI.settings.set(k, null))); })()");
        await evaluate('localStorage.setItem("baglib-lang", ' + JSON.stringify(language) + ')');
        win.setContentSize(width, height);
        await win.loadURL('http://localhost:3000');
        await until("!!document.querySelector('[data-tab-new]') && !!document.querySelector('[data-workspace-tabbar]')");
        assert.equal(await evaluate('document.documentElement.dir'), rtl ? 'rtl' : 'ltr');

        // Open quick-open panel via keyboard ↓ on the + button (same panel as hover)
        await evaluate("document.querySelector('[data-tab-new]').focus()");
        key('Down');
        await until("!!document.querySelector('[data-quick-open]') && getComputedStyle(document.querySelector('[data-quick-open-wrapper]')).visibility !== 'hidden' && document.querySelectorAll('[data-quick-open-item=\"recent\"]').length >= 2");

        const metrics = await evaluate(`(() => {
          const panel = document.querySelector('[data-quick-open]');
          const rect = panel.getBoundingClientRect();
          const items = [...panel.querySelectorAll('[data-quick-open-item="recent"]')].map(btn => ({
            title: btn.getAttribute('title'),
            dir: btn.querySelector('span')?.getAttribute('dir'),
            text: btn.textContent,
          }));
          return {
            left: Math.round(rect.left),
            right: Math.round(rect.right),
            top: Math.round(rect.top),
            bottom: Math.round(rect.bottom),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            vw: window.innerWidth,
            vh: window.innerHeight,
            items,
          };
        })()`);

        assert.ok(metrics.left >= 0, `${language}@${width}: left ${metrics.left} clipped`);
        assert.ok(metrics.right <= metrics.vw, `${language}@${width}: right ${metrics.right} > vw ${metrics.vw}`);
        assert.ok(metrics.top >= 0, `${language}@${width}: top ${metrics.top} clipped`);
        assert.ok(metrics.bottom <= metrics.vh, `${language}@${width}: bottom ${metrics.bottom} > vh ${metrics.vh}`);
        assert.ok(metrics.width >= 160 && metrics.height >= 80, `${language}@${width}: panel size unexpected ${metrics.width}x${metrics.height}`);
        assert.ok(metrics.items.length >= 2, `${language}@${width}: expected seeded recent items`);
        for (const item of metrics.items) {
          assert.ok(item.title && item.title.length > 0, 'recent item has title attribute');
          assert.equal(item.dir, 'auto', 'recent item span has dir="auto"');
        }

        const shotName = `${language}-${width}`;
        await shot(shotName);
        summary.push({ case: shotName, rect: { left: metrics.left, right: metrics.right, top: metrics.top, bottom: metrics.bottom, vw: metrics.vw, vh: metrics.vh }, errors: errors.length });

        // Also open 5 more tabs so the + button moves toward the opposite edge and re-check bounds
        await evaluate("document.querySelector('[data-quick-open]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
        await until("!document.querySelector('[data-quick-open]')");
        for (let i = 0; i < 5; i++) {
          await evaluate("document.querySelector('[data-tab-new]').click()");
          await pause(100);
        }
        await evaluate("document.querySelector('[data-tab-new]').focus()");
        key('Down');
        await until("!!document.querySelector('[data-quick-open]') && getComputedStyle(document.querySelector('[data-quick-open-wrapper]')).visibility !== 'hidden'");
        const multiRect = await evaluate(`(() => {
          const r = document.querySelector('[data-quick-open]').getBoundingClientRect();
          return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: window.innerWidth, vh: window.innerHeight };
        })()`);
        assert.ok(multiRect.left >= 0 && multiRect.right <= multiRect.vw, `${language}@${width} (6 tabs): horizontal overflow ${JSON.stringify(multiRect)}`);
        assert.ok(multiRect.top >= 0 && multiRect.bottom <= multiRect.vh, `${language}@${width} (6 tabs): vertical overflow ${JSON.stringify(multiRect)}`);
        summary.push({ case: `${shotName}-6tabs`, rect: multiRect });
      }
    }

    fs.writeFileSync(path.join(evidence, 'summary.json'), JSON.stringify(summary, null, 2));
    console.log('KEY-716 LIVE PASS:', JSON.stringify(summary));
    process.exit(0);
  })().catch(err => {
    console.error('KEY-716 LIVE FAIL:', err);
    process.exit(1);
  });
});

require('../../dist/main/index.js');
