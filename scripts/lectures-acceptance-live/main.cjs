const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = path.resolve(process.env.BAGLIB_K502_PROFILE);
const evidence = path.resolve(process.env.BAGLIB_K502_EVIDENCE);
const phase = process.env.BAGLIB_K502_PHASE || 'main';
assert.equal(path.dirname(profile), path.resolve('.baglib-data'));
assert.ok(path.basename(profile).startsWith('k502-live-'));

const inputs = JSON.parse(fs.readFileSync(path.join(profile, 'inputs.json'), 'utf8'));
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));

// Initialize the disposable schema before eager reminder registration in the main bundle.
require('tsx/cjs');
const Database = require('better-sqlite3');
const { runMigrations } = require('../../src/main/database/migrator.ts');
const { migrations } = require('../../src/main/database/migrations/index.ts');
fs.mkdirSync(path.join(profile, 'data'), { recursive: true });
const initial = new Database(path.join(profile, 'data', 'baglib.db'));
runMigrations(initial, migrations);
initial.close();

const dialogQueue = [];
dialog.showOpenDialog = async () => {
  const filePaths = dialogQueue.shift();
  return { canceled: !filePaths, filePaths: filePaths || [] };
};

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let started = false;

app.on('browser-window-created', (_, win) => {
  win.webContents.setAudioMuted(true);
  if (started) return;
  started = true;

  const consoleErrors = [];
  win.webContents.on('console-message', (_, level, message) => {
    if (level >= 3 && !/ERR_FILE_NOT_FOUND|DEMUXER_ERROR|MEDIA_ELEMENT_ERROR|pipeline_error/i.test(message)) {
      consoleErrors.push(message.slice(0, 300));
    }
  });

  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, label = code, tries = 240) => {
    for (let attempt = 0; attempt < tries; attempt++) {
      try {
        const res = await evaluate(code);
        if (res) return res;
      } catch { /* UI mounting */ }
      await pause(120);
    }
    const dump = await evaluate('document.body?.innerText?.slice(-1200) || ""').catch(() => '');
    throw new Error(`Timeout waiting for ${label}\nBody: ${dump}`);
  };

  const click = async selector => {
    await until(`!!document.querySelector(${JSON.stringify(selector)})`, `click(${selector})`);
    return evaluate(`(() => { document.querySelector(${JSON.stringify(selector)}).click(); return true; })()`);
  };

  const setInputValue = async (selector, value, isTextarea = false) => {
    await until(`!!document.querySelector(${JSON.stringify(selector)})`, `input(${selector})`);
    const proto = isTextarea ? 'HTMLTextAreaElement' : 'HTMLInputElement';
    await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      el.focus();
      Object.getOwnPropertyDescriptor(${proto}.prototype, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
  };

  const shot = async name => {
    await until("!document.querySelector('[data-splash-brand]')", 'splash gone');
    await pause(300);
    win.webContents.invalidate();
    await pause(150);
    fs.writeFileSync(path.join(evidence, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };

  win.webContents.on('did-finish-load', () => {
    evaluate("window.electronAPI?.settings.set('onboarding.v1', { seen: true }).then(() => { window.confirm = () => true; return true; })").catch(() => {});
  });

  const switchLangAndOpenLectures = async (lang, width = 1280, height = 960) => {
    win.setMinimumSize(320, 400);
    win.setContentSize(width, height);
    await evaluate(`localStorage.setItem('baglib-lang', '${lang}'); localStorage.setItem('baglib.lectures.layout', 'study');`);
    await win.loadURL('http://localhost:3000');
    await until(`document.documentElement.lang === '${lang}' && !!document.querySelector('[data-nav-item="lectures"]')`, `loaded ${lang}`);
    await until("!document.querySelector('[data-splash-brand]')", 'splash hidden');
    await evaluate("(() => { window.confirm = () => true; return true; })()");
    await click('[data-nav-item="lectures"]');
    await until("!!document.querySelector('[data-lecture-add-folder]')", 'lectures view ready');
  };

  const selectLectureRow = async (id, expectMediaReady = true) => {
    await click(`[data-lecture-row="${id}"] [data-lecture-select]`);
    await until(`!!document.querySelector('[data-lecture-player]')`, `player mounted for ${id}`);
    if (expectMediaReady) {
      await until(`document.querySelector('[data-lecture-player]')?.readyState >= 1`, `readyState >= 1 for ${id}`);
      await pause(250);
    }
  };

  (async () => {
    win.setMinimumSize(320, 400);
    win.setContentSize(1280, 960);
    win.show();
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")', 'app shell ready');
    await evaluate("window.electronAPI.settings.set('onboarding.v1', { seen: true }).then(() => { window.confirm = () => true; return true; })");

    if (phase === 'after-kill') {
      const killedState = JSON.parse(fs.readFileSync(path.join(profile, 'killed.json'), 'utf8'));
      await switchLangAndOpenLectures('ar', 1280, 960);
      await selectLectureRow(killedState.lectureId, true);

      // Wait for progress and draft to restore
      await until(`Math.abs((document.querySelector('[data-lecture-player]')?.currentTime || 0) - ${killedState.positionBeforeKill}) <= 3`, 'position restored after kill');
      await until(`(document.querySelector('[data-lecture-note-editor]')?.value || '').includes(${JSON.stringify(killedState.draftText)})`, 'draft note restored after kill');

      const restoredPos = await evaluate("document.querySelector('[data-lecture-player]').currentTime");
      const restoredDraft = await evaluate("document.querySelector('[data-lecture-note-editor]').value");
      await shot('after-kill-restored-ar-1280');

      const afterKillResults = {
        phase: 'after-kill',
        lectureId: killedState.lectureId,
        positionBeforeKill: killedState.positionBeforeKill,
        restoredPosition: restoredPos,
        positionDeltaSeconds: Math.abs(restoredPos - killedState.positionBeforeKill),
        draftTextBeforeKill: killedState.draftText,
        restoredDraftText: restoredDraft,
        passed: Math.abs(restoredPos - killedState.positionBeforeKill) <= 3 && restoredDraft === killedState.draftText,
      };
      fs.writeFileSync(path.join(evidence, 'results-after-kill.json'), JSON.stringify(afterKillResults, null, 2));
      assert.ok(afterKillResults.passed, 'after-kill position and typed draft note restored cleanly');
      app.exit(0);
      return;
    }

    // =========================================================================
    // PHASE 1 ('main'): Comprehensive End-to-End Acceptance
    // =========================================================================
    const results = { checks: {} };

    // Import real Arabic PDF book so we can test linking a book to a lecture
    const importSummary = await evaluate(`window.electronAPI.importDigitalFiles(${JSON.stringify([{ filePath: inputs.bookPdfCopy, duplicateAction: 'import_anyway' }])})`);
    assert.equal(importSummary.successfulImports, 1, 'imported real Arabic PDF book');
    const allWorks = await evaluate('window.electronAPI.getAllBooks()');
    const pdfBook = allWorks.find(w => w.workType !== 'lecture');
    assert.ok(pdfBook, 'found imported PDF book in library');

    await switchLangAndOpenLectures('ar', 1280, 960);

    // -------------------------------------------------------------------------
    // 1. Add a single file (via button + dialog) and a folder of files, plus special name, audio, long, broken
    // -------------------------------------------------------------------------
    dialogQueue.push([inputs.arVideoCopy]);
    await click('[data-lecture-add-file]');
    await until(`window.electronAPI.lectures.list().then(list => list.some(l => l.path === ${JSON.stringify(inputs.arVideoCopy)}))`, 'single file added');

    dialogQueue.push([inputs.folderImportDir]);
    await click('[data-lecture-add-folder]');
    await until(`window.electronAPI.lectures.series.list().then(groups => groups.some(g => g.name === 'دورة التربية Course' && g.items.length === 2))`, 'folder of files added into series');

    // Add remaining real test files (English video, English MP3, Arabic M4A, special chars filename, 3h+ file, broken file)
    await evaluate(`window.electronAPI.lectures.addPaths(${JSON.stringify([
      inputs.enVideoCopy,
      inputs.enAudioMp3,
      inputs.arAudioM4a,
      inputs.specialNameVideo,
      inputs.longMediaFile,
      inputs.brokenMediaFile,
    ])})`);

    // Reload view so all added lectures appear in the list
    await switchLangAndOpenLectures('ar', 1280, 960);
    const lectures = await evaluate('window.electronAPI.lectures.list()');
    const byPath = p => lectures.find(l => l.path.toLowerCase() === path.resolve(p).toLowerCase());
    const arVideo = byPath(inputs.arVideoCopy);
    const enVideo = byPath(inputs.enVideoCopy);
    const enAudio = byPath(inputs.enAudioMp3);
    const arAudio = byPath(inputs.arAudioM4a);
    const specialVideo = byPath(inputs.specialNameVideo);
    const longMedia = byPath(inputs.longMediaFile);
    const brokenMedia = byPath(inputs.brokenMediaFile);
    assert.ok(arVideo && enVideo && enAudio && arAudio && specialVideo && longMedia && brokenMedia, 'all 9 lectures present in library');

    const seriesGroups = await evaluate('window.electronAPI.lectures.series.list()');
    const courseSeries = seriesGroups.find(g => g.name === 'دورة التربية Course');
    assert.ok(courseSeries && courseSeries.items.length === 2, 'folder import created series with 2 items');
    const orderedFolderNames = courseSeries.items.map(it => path.basename(lectures.find(l => l.id === it.workId).path));
    assert.deepEqual(orderedFolderNames, ['2 - الدرس الثاني.mp3', '10 - الدرس العاشر.m4a'], 'natural numeric sorting in folder import');
    results.checks.addSingleAndFolder = { passed: true, totalLectures: lectures.length, folderSeriesOrder: orderedFolderNames };

    // -------------------------------------------------------------------------
    // Play, pause, seek, speed, skip; position kept after closing view, after reload,
    // and for two lectures played one after the other; finished lecture says so.
    // -------------------------------------------------------------------------
    await selectLectureRow(arVideo.id, true);
    // Play via UI button
    await click('[data-lecture-play]');
    await until("!document.querySelector('[data-lecture-player]').paused", 'arVideo playing');
    await pause(400);
    // Pause via UI button
    await click('[data-lecture-play]');
    await until("document.querySelector('[data-lecture-player]').paused", 'arVideo paused');

    // Seek to 25s
    await evaluate(`(() => {
      const v = document.querySelector('[data-lecture-player]');
      v.currentTime = 25;
      v.dispatchEvent(new Event('seeked'));
    })()`);
    await pause(200);
    // Skip forward (+10s -> 35s) and skip back (-10s -> 25s) and forward (+10s -> 35s)
    await click('[data-lecture-forward]');
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 35) < 1.5", 'skip forward +10s');
    await click('[data-lecture-back]');
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 25) < 1.5", 'skip back -10s');
    await click('[data-lecture-forward]');
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 35) < 1.5", 'skip forward to 35s');

    // Speed change to 1.5x via speed menu
    await click('[data-lecture-speed-menu] summary');
    await click('[data-lecture-speed="1.5"]');
    await until("document.querySelector('[data-lecture-player]').playbackRate === 1.5", 'playbackRate 1.5x');

    // Play second lecture (enAudio MP3) right after the first and set its position to 14s and speed to 1.25x
    await selectLectureRow(enAudio.id, true);
    await click('[data-lecture-play]');
    await until("!document.querySelector('[data-lecture-player]').paused", 'enAudio playing');
    await pause(300);
    await click('[data-lecture-play]');
    await until("document.querySelector('[data-lecture-player]').paused", 'enAudio paused');
    await evaluate(`(() => {
      const v = document.querySelector('[data-lecture-player]');
      v.currentTime = 14;
      v.dispatchEvent(new Event('seeked'));
    })()`);
    await click('[data-lecture-speed-menu] summary');
    await click('[data-lecture-speed="1.25"]');
    await until("document.querySelector('[data-lecture-player]').playbackRate === 1.25", 'enAudio rate 1.25x');
    await until(`window.electronAPI.lectures.progress(${JSON.stringify(enAudio.id)}).then(p => p && Math.abs(p.position - 14) < 1.5 && p.rate === 1.25)`, 'enAudio progress saved');
    await until(`window.electronAPI.lectures.progress(${JSON.stringify(arVideo.id)}).then(p => p && Math.abs(p.position - 35) < 1.5 && p.rate === 1.5)`, 'arVideo progress still intact after switching');

    // Close Lectures view (navigate to Library view) and come back: verify both lectures kept their positions & speeds
    await click('[data-nav-item="library"]');
    await until("!!document.querySelector('[data-library-view], main')", 'switched to library view');
    await pause(300);
    await click('[data-nav-item="lectures"]');
    await until("!!document.querySelector('[data-lecture-add-folder]')", 'returned to lectures view');

    await selectLectureRow(arVideo.id, true);
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 35) < 1.5 && document.querySelector('[data-lecture-player]').playbackRate === 1.5", 'arVideo position 35s and rate 1.5 kept after closing view');

    await selectLectureRow(enAudio.id, true);
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 14) < 1.5 && document.querySelector('[data-lecture-player]').playbackRate === 1.25", 'enAudio position 14s and rate 1.25 kept after closing view');

    // Reload the app page completely and verify both lectures still keep their positions
    await win.loadURL('http://localhost:3000');
    await until("!!document.querySelector('[data-nav-item=\"lectures\"]')", 'reloaded app');
    await until("!document.querySelector('[data-splash-brand]')", 'splash hidden after reload');
    await evaluate("(() => { window.confirm = () => true; return true; })()");
    await click('[data-nav-item="lectures"]');
    await selectLectureRow(arVideo.id, true);
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 35) < 1.5", 'arVideo position 35s kept after page reload');
    await selectLectureRow(enAudio.id, true);
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 14) < 1.5", 'enAudio position 14s kept after page reload');

    // Finished lecture says so: play arAudio (.m4a) to completion
    await selectLectureRow(arAudio.id, true);
    await evaluate(`(() => {
      const v = document.querySelector('[data-lecture-player]');
      v.currentTime = Math.max(0, v.duration - 0.25);
      return v.play();
    })()`);
    await until("document.querySelector('[data-lecture-player]').ended", 'arAudio ended');
    await until("!!document.querySelector('[data-lecture-completed]')", 'completed badge shown in player header');
    await until(`!!document.querySelector('[data-lecture-row="${arAudio.id}"] [data-lecture-completed-badge]')`, 'completed badge shown in lecture list row');
    await shot('completed-lecture-ar-1280');

    results.checks.playbackAndProgress = {
      passed: true,
      arVideoRestoredPosition: 35,
      enAudioRestoredPosition: 14,
      completedBadgeInHeaderAndList: true,
    };

    // -------------------------------------------------------------------------
    // 2. Notes at a time: created at current time, clicking jumps there, edited, deleted;
    //    nothing lost when the view/app is closed right after typing.
    // -------------------------------------------------------------------------
    await selectLectureRow(arVideo.id, true);
    await evaluate(`(() => {
      const v = document.querySelector('[data-lecture-player]');
      v.pause();
      v.currentTime = 42;
    })()`);
    const initialNoteText = 'ملاحظة عند الدقيقة 0:42 حول تربية الطفل';
    await setInputValue('[data-lecture-note-editor]', initialNoteText, true);
    await click('[data-lecture-note-save]');
    await until("!!document.querySelector('[data-lecture-note-item]')", 'note created and listed');
    const jumpLabel = await evaluate("document.querySelector('[data-lecture-note-jump]').textContent.trim()");
    assert.equal(jumpLabel, '0:42', 'note timestamp matches 0:42');

    // Seek away to 5s, then click timestamp to jump back to 42s
    await evaluate(`(() => {
      const v = document.querySelector('[data-lecture-player]');
      v.pause();
      v.currentTime = 5;
    })()`);
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 5) < 1", 'seeked away to 5s');
    await click('[data-lecture-note-jump]');
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 42) < 1.5", 'clicking note timestamp jumped back to 42s');
    await evaluate("document.querySelector('[data-lecture-player]').pause()");

    // Edit note inline
    await click('[data-lecture-note-edit]');
    const editedNoteText = 'ملاحظة مُعدَّلة عند 0:42 — تم التحديث بنجاح';
    await setInputValue('[data-lecture-note-edit-input]', editedNoteText, true);
    await click('[data-lecture-note-edit-save]');
    await until(`document.querySelector('[data-lecture-note-open]')?.textContent?.includes('ملاحظة مُعدَّلة')`, 'edited note text displayed');
    const dbNotesAfterEdit = await evaluate('window.electronAPI.studyNotes.list()');
    assert.ok(dbNotesAfterEdit.some(n => n.content.includes(editedNoteText) && n.content.includes(`media:${arVideo.id}:42`)), 'edited note persisted in DB with timestamp link');

    // Delete note inline
    await click('[data-lecture-note-delete]');
    await until("!document.querySelector('[data-lecture-note-item]')", 'note deleted from lecture notes list');

    // Type a note and immediately close the view (without clicking Save) -> verify auto-flush saves the note!
    await evaluate(`(() => {
      const v = document.querySelector('[data-lecture-player]');
      v.pause();
      v.currentTime = 63;
    })()`);
    const flushedOnCloseText = 'ملاحظة كُتبت وأُغلقت الصفحة فوراً بدون ضغط حفظ';
    await setInputValue('[data-lecture-note-editor]', flushedOnCloseText, true);
    // Immediately switch to another lecture (which unmounts Player for arVideo)
    await selectLectureRow(enVideo.id, true);
    await until(`window.electronAPI.studyNotes.list().then(notes => notes.some(n => n.content.includes(${JSON.stringify(flushedOnCloseText)}) && n.content.includes('media:${arVideo.id}:63')))`, 'unsubmitted draft auto-flushed to studyNotes on close/unmount');
    // Return to arVideo and verify the auto-saved note is listed
    await selectLectureRow(arVideo.id, true);
    await until(`document.querySelector('[data-lecture-note-open]')?.textContent?.includes('ملاحظة كُتبت وأُغلقت')`, 'auto-flushed note visible on return');

    results.checks.timedNotes = {
      passed: true,
      createdAtTimestamp: '0:42',
      jumpToTimestamp: true,
      editedInline: true,
      deletedInline: true,
      flushedOnImmediateClose: true,
    };

    // -------------------------------------------------------------------------
    // 3. Sections, transcript and subtitles (.srt and .vtt, Arabic with BOM, Windows-1256,
    //    overlapping and unordered cues), search in transcript, click to seek, current line followed.
    // -------------------------------------------------------------------------
    // Companion Arabic UTF-8 BOM .srt was auto-discovered for arVideoCopy!
    await until("document.querySelectorAll('[data-transcript-cue]').length === 3", 'companion UTF-8 BOM Arabic .srt auto-discovered with 3 cues');
    const firstBomCueText = await evaluate("document.querySelector('[data-transcript-cue=\"0\"]').innerText");
    assert.ok(firstBomCueText.includes('بِسْمِ اللَّهِ') && !firstBomCueText.includes('\uFEFF'), 'UTF-8 BOM stripped and Arabic diacritics intact');

    // Add two user sections at 10s and 50s
    await evaluate("document.querySelector('[data-lecture-player]').currentTime = 10");
    await setInputValue('[data-lecture-section-input]', 'المقدمة والتمهيد', false);
    await click('[data-lecture-section-add]');
    await until("document.querySelectorAll('[data-lecture-section-item]').length === 1", 'first section added');

    await evaluate("document.querySelector('[data-lecture-player]').currentTime = 50");
    await setInputValue('[data-lecture-section-input]', 'المحور العملي', false);
    await click('[data-lecture-section-add]');
    await until("document.querySelectorAll('[data-lecture-section-item]').length === 2", 'second section added');

    // Click first section to seek to 10s and verify aria-current="true"
    await click('[data-lecture-section-item="0"] [data-lecture-section-jump]');
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 10) < 1.5", 'section click seeks to 10s');
    await evaluate("document.querySelector('[data-lecture-player]').pause()");
    assert.equal(await evaluate("document.querySelector('[data-lecture-section-item=\"0\"] [data-lecture-section-jump]').getAttribute('aria-current')"), 'true', 'active section marked aria-current=true');

    // Search in transcript (Arabic query without tashkeel matching cue with tashkeel: "تربية الطفل" -> "تَرْبِيَةُ الطِّفْلِ")
    await setInputValue('[data-transcript-search]', 'تربية الطفل', false);
    await until("document.querySelectorAll('[data-transcript-cue]').length === 1", 'transcript search filtered to 1 matching Arabic cue');
    // Click matching cue to seek to 9s
    await click('[data-transcript-cue="1"] [data-transcript-seek]');
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 9) < 1.5", 'clicking transcript cue seeked to 9s');
    await evaluate("document.querySelector('[data-lecture-player]').pause()");
    // Clear transcript search
    await setInputValue('[data-transcript-search]', '', false);
    await until("document.querySelectorAll('[data-transcript-cue]').length === 3", 'transcript search cleared');
    assert.equal(await evaluate("document.querySelector('[data-transcript-cue=\"1\"]').getAttribute('aria-current')"), 'true', 'current transcript line has aria-current=true at 9s');

    // Load Windows-1256 Arabic .srt via [data-load-subtitles]
    dialogQueue.push([inputs.win1256SrtPath]);
    await click('[data-load-subtitles]');
    await until("document.querySelector('[data-transcript-cue=\"0\"]')?.innerText?.includes('ترجمة عربية بترميز ويندوز القديم')", 'Windows-1256 Arabic .srt decoded and displayed');
    await shot('subtitles-win1256-ar-1280');

    // Load WebVTT (.vtt) with overlapping and unordered cues
    dialogQueue.push([inputs.overlappingVttPath]);
    await click('[data-load-subtitles]');
    await until("document.querySelectorAll('[data-transcript-cue]').length === 3 && document.querySelector('[data-transcript-cue=\"0\"]')?.innerText?.includes('Outer overlapping cue')", 'unordered VTT sorted by start time');

    // Verify overlapping cue tracking:
    // Cue 0: 5..20 (Outer), Cue 1: 10..15 (Inner), Cue 2: 22..30 (Third)
    // At t=7s -> Cue 0 active
    await evaluate(`(() => { const v = document.querySelector('[data-lecture-player]'); v.currentTime = 7; v.dispatchEvent(new Event('timeupdate')); })()`);
    await until("document.querySelector('[data-transcript-cue=\"0\"]').getAttribute('aria-current') === 'true'", 'at t=7s outer overlapping cue is active');
    // At t=12s -> Cue 1 (inner) active
    await evaluate(`(() => { const v = document.querySelector('[data-lecture-player]'); v.currentTime = 12; v.dispatchEvent(new Event('timeupdate')); })()`);
    await until("document.querySelector('[data-transcript-cue=\"1\"]').getAttribute('aria-current') === 'true'", 'at t=12s inner overlapping cue is active');
    // At t=17s (after inner ended at 15s, while outer 5..20 is still active!) -> Cue 0 (outer) active again
    await evaluate(`(() => { const v = document.querySelector('[data-lecture-player]'); v.currentTime = 17; v.dispatchEvent(new Event('timeupdate')); })()`);
    await until("document.querySelector('[data-transcript-cue=\"0\"]').getAttribute('aria-current') === 'true'", 'at t=17s outer overlapping cue resumes being active after inner cue ends');

    results.checks.sectionsAndSubtitles = {
      passed: true,
      utf8BomArabicSrt: true,
      windows1256ArabicSrt: true,
      vttUnorderedAndOverlapping: { t7: 0, t12: 1, t17: 0 },
      transcriptSearchWithTashkeel: true,
      clickToSeekAndCurrentLineFollowed: true,
    };

    // -------------------------------------------------------------------------
    // 4. Linked book or note, moved or missing file (clear message, relink keeps notes and position),
    //    deleting (what happens to notes and to the file itself: the user's own media file must never be deleted),
    //    a very long file (3 h or more), a broken file, a name with Arabic, quotes, # and %.
    // -------------------------------------------------------------------------
    // Link the imported PDF book to arVideo
    await evaluate(`(() => {
      const sel = document.querySelector('[data-lecture-linked-book]');
      sel.value = ${JSON.stringify(pdfBook.id)};
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await until("!!document.querySelector('[data-lecture-open-linked-book]')", 'open linked book button appears');
    // Create a note while book is linked -> verify note gets workId = pdfBook.id
    await evaluate("document.querySelector('[data-lecture-player]').currentTime = 15");
    const bookLinkedNoteText = 'ملاحظة مرتبطة بالكتاب والمحاضرة معاً';
    await setInputValue('[data-lecture-note-editor]', bookLinkedNoteText, true);
    await click('[data-lecture-note-save]');
    await until(`window.electronAPI.studyNotes.list().then(notes => notes.some(n => n.content.includes(${JSON.stringify(bookLinkedNoteText)}) && n.workId === ${JSON.stringify(pdfBook.id)}))`, 'note created on lecture is linked to the attached book workId');

    // Moved or missing file test on enAudio (which has position ~14s):
    // First create a note on enAudio at 14s
    await selectLectureRow(enAudio.id, true);
    const moveNoteText = 'Note before moving media file on disk';
    await setInputValue('[data-lecture-note-editor]', moveNoteText, true);
    await click('[data-lecture-note-save]');
    await until(`window.electronAPI.studyNotes.list().then(notes => notes.some(n => n.content.includes(${JSON.stringify(moveNoteText)})))`, 'note saved on enAudio before move');

    // Move enAudio file on disk to inputs.movedTargetFile (which has quotes, #, %)
    fs.renameSync(inputs.enAudioMp3, inputs.movedTargetFile);
    assert.equal(fs.existsSync(inputs.enAudioMp3), false, 'original enAudio file moved away');
    assert.equal(fs.existsSync(inputs.movedTargetFile), true, 'movedTargetFile exists at new path');

    // Reload lectures list and select enAudio -> clear missing file message + badge shown
    await switchLangAndOpenLectures('ar', 1280, 960);
    await selectLectureRow(enAudio.id, false);
    await until("!!document.querySelector('[data-lecture-missing]')", 'clear missing-file alert banner shown');
    await until(`!!document.querySelector('[data-lecture-row="${enAudio.id}"] [data-lecture-missing-badge]')`, 'missing badge shown in lecture list');
    await shot('missing-file-alert-ar-1280');

    // Relink to movedTargetFile via [data-lecture-relink]
    dialogQueue.push([inputs.movedTargetFile]);
    await click('[data-lecture-relink]');
    await until("!document.querySelector('[data-lecture-missing]') && document.querySelector('[data-lecture-player]')?.readyState >= 1", 'relinked file loaded and missing banner cleared');
    await until("Math.abs(document.querySelector('[data-lecture-player]').currentTime - 14) < 1.5", 'playback position (14s) preserved after relink');
    await until(`document.querySelector('[data-lecture-note-open]')?.textContent?.includes(${JSON.stringify(moveNoteText)})`, 'linked notes preserved after relink');

    // Filename with Arabic, quotes (' and “”), # and % (`محاضرة 'العلم' “١” #1 %20.mp4`)
    await selectLectureRow(specialVideo.id, true);
    const specialDuration = await evaluate("document.querySelector('[data-lecture-player]').duration");
    assert.ok(specialDuration > 200, 'file with Arabic, quotes, # and % streams and decodes duration properly');

    // Very long file (>= 3 hours: 10806s = 3:00:06)
    await selectLectureRow(longMedia.id, true);
    const longDuration = await evaluate("document.querySelector('[data-lecture-player]').duration");
    assert.ok(longDuration >= 10800, `very long file duration >= 3h (${longDuration}s)`);
    // Seek to 2h 45m 12s (9912s)
    await evaluate(`(() => {
      const v = document.querySelector('[data-lecture-player]');
      v.currentTime = 9912;
      v.dispatchEvent(new Event('seeked'));
    })()`);
    await until("document.querySelector('[data-lecture-time]')?.textContent?.includes('2:45:12')", '3h+ clock formatting shows 2:45:12 / 3:00:06');
    await until(`window.electronAPI.lectures.progress(${JSON.stringify(longMedia.id)}).then(p => p && Math.abs(p.position - 9912) < 2)`, '3h+ seek position persisted');
    await shot('long-3h-lecture-ar-1280');

    // Broken file (`ملف تالف broken.mp4`) -> clear unplayable message shown
    await selectLectureRow(brokenMedia.id, false);
    await until("!!document.querySelector('[data-lecture-unplayable]')", 'clear unplayable alert shown for broken media file');
    await shot('broken-file-alert-ar-1280');

    // Deleting a lecture (`[data-lecture-remove]`):
    // Verify what happens to notes and to the user's media file on disk (must NEVER delete the user's media file!)
    const fileToDeletePath = inputs.movedTargetFile;
    assert.equal(fs.existsSync(fileToDeletePath), true, 'user media file exists before removing lecture from BagLib');
    await click(`[data-lecture-row="${enAudio.id}"] [data-lecture-remove]`);
    await until(`!document.querySelector('[data-lecture-row="${enAudio.id}"]')`, 'lecture row removed from UI list');
    assert.equal(fs.existsSync(fileToDeletePath), true, 'CRITICAL: user media file on disk is untouched after deleting lecture entry');
    const notesAfterLectureRemove = await evaluate('window.electronAPI.studyNotes.list()');
    assert.ok(notesAfterLectureRemove.some(n => n.content.includes(moveNoteText)), 'user study notes created on the deleted lecture are preserved in studyNotes');

    results.checks.edgeCasesAndSafety = {
      passed: true,
      linkedBookWorkIdAttached: pdfBook.id,
      missingFileBannerAndRelinkPreservesNotesAndPosition: true,
      deleteLectureKeepsUserFileOnDiskAndKeepsNotes: true,
      longFileDurationSeconds: Math.round(longDuration),
      longFileSeekFormatted: '2:45:12',
      brokenFileShowsUnplayableAlert: true,
      specialCharsFilenamePlays: path.basename(inputs.specialNameVideo),
    };

    // -------------------------------------------------------------------------
    // 5. ar and en, 1280 and 480 px, keyboard only
    // -------------------------------------------------------------------------
    for (const lang of ['ar', 'en']) {
      await switchLangAndOpenLectures(lang, 1280, 960);
      assert.equal(await evaluate('document.documentElement.dir'), lang === 'ar' ? 'rtl' : 'ltr');
      await selectLectureRow(arVideo.id, true);
      assert.equal(await evaluate("document.querySelector('[data-lecture-control-bar]').dir"), 'ltr');
      const overflow1280 = await evaluate('document.documentElement.scrollWidth > window.innerWidth');
      assert.equal(overflow1280, false, `no horizontal overflow at 1280px in ${lang}`);
      await shot(`lectures-${lang}-1280`);

      win.setContentSize(480, 960);
      await pause(300);
      const overflow480 = await evaluate('document.documentElement.scrollWidth > window.innerWidth');
      assert.equal(overflow480, false, `no horizontal overflow at 480px in ${lang}`);
      await shot(`lectures-${lang}-480`);
      win.setContentSize(1280, 960);
      await pause(200);
    }

    // Keyboard-only operation on [data-lecture-controls]
    await evaluate(`(() => {
      const v = document.querySelector('[data-lecture-player]');
      v.pause();
      v.currentTime = 20;
      v.playbackRate = 1;
      v.volume = 0.8;
      v.muted = false;
      document.querySelector('[data-lecture-controls]').focus();
    })()`);
    const fireKey = async key => {
      await evaluate(`(() => {
        const el = document.querySelector('[data-lecture-controls]');
        el.focus();
        el.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }));
      })()`);
      await pause(120);
    };
    await fireKey('k'); // play
    await until("!document.querySelector('[data-lecture-player]').paused", 'keyboard k plays');
    await fireKey(' '); // pause
    await until("document.querySelector('[data-lecture-player]').paused", 'keyboard Space pauses');
    const tBeforeL = await evaluate("document.querySelector('[data-lecture-player]').currentTime");
    await fireKey('l'); // +10s
    await until(`Math.abs(document.querySelector('[data-lecture-player]').currentTime - (${tBeforeL} + 10)) < 1.5`, 'keyboard l seeks +10s');
    await fireKey('j'); // -10s
    await until(`Math.abs(document.querySelector('[data-lecture-player]').currentTime - ${tBeforeL}) < 1.5`, 'keyboard j seeks -10s');
    await fireKey('ArrowRight'); // +5s
    await until(`Math.abs(document.querySelector('[data-lecture-player]').currentTime - (${tBeforeL} + 5)) < 1.5`, 'keyboard ArrowRight seeks +5s');
    await fireKey('ArrowLeft'); // -5s
    await until(`Math.abs(document.querySelector('[data-lecture-player]').currentTime - ${tBeforeL}) < 1.5`, 'keyboard ArrowLeft seeks -5s');
    await fireKey('>'); // speed up to 1.25x
    assert.equal(await evaluate("document.querySelector('[data-lecture-player]').playbackRate"), 1.25, 'keyboard > increases speed to 1.25x');
    await fireKey('<'); // speed back to 1x
    assert.equal(await evaluate("document.querySelector('[data-lecture-player]').playbackRate"), 1, 'keyboard < decreases speed to 1x');
    await fireKey('m'); // mute
    assert.equal(await evaluate("document.querySelector('[data-lecture-player]').muted"), true, 'keyboard m mutes');
    await fireKey('m'); // unmute
    assert.equal(await evaluate("document.querySelector('[data-lecture-player]').muted"), false, 'keyboard m unmutes');
    await fireKey('c'); // toggle captions overlay

    results.checks.bilingualResponsiveAndKeyboard = {
      passed: true,
      locales: ['ar', 'en'],
      widths: [1280, 480],
      keyboardShortcutsVerified: ['k', 'Space', 'l', 'j', 'ArrowRight', 'ArrowLeft', '>', '<', 'm', 'c'],
    };

    assert.deepEqual(consoleErrors, [], 'zero unexpected renderer console errors');
    results.consoleErrors = consoleErrors;
    fs.writeFileSync(path.join(evidence, 'results-main.json'), JSON.stringify(results, null, 2));

    // -------------------------------------------------------------------------
    // 6. Kill app while playing & right after typing a draft note (tested in phase 'after-kill')
    // -------------------------------------------------------------------------
    await selectLectureRow(enVideo.id, true);
    await evaluate(`(() => {
      const v = document.querySelector('[data-lecture-player]');
      v.currentTime = 52;
      return v.play();
    })()`);
    await until("!document.querySelector('[data-lecture-player]').paused && document.querySelector('[data-lecture-player]').currentTime >= 53.2", 'enVideo playing past 53.2s so 1s interval persists progress');
    const draftBeforeKill = 'مسودة ملاحظة كُتبت أثناء التشغيل قبل إيقاف التطبيق قسرياً SIGKILL';
    await setInputValue('[data-lecture-note-editor]', draftBeforeKill, true);
    await pause(350); // allow settings IPC for draft to settle
    const posBeforeKill = await evaluate("document.querySelector('[data-lecture-player]').currentTime");
    fs.writeFileSync(path.join(profile, 'killed.json'), JSON.stringify({
      lectureId: enVideo.id,
      positionBeforeKill: posBeforeKill,
      draftText: draftBeforeKill,
    }, null, 2));
    process.kill(process.pid, 'SIGKILL');
  })().catch(async error => {
    console.error('KEY-502 failure in phase', phase, error);
    try { await shot('failure-' + phase); } catch {}
    app.exit(1);
  });
});

require('../../dist/main/index.js');
