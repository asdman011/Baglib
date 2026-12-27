// KEY-754 live check: the redesigned Pathways screen, in the real app, in one language per run.
// Seeds through the app's own API: a curriculum in its final review (exam in 5 days), a curriculum with a nearer-than-
// research but later exam (12 days), a research project with a deadline (26 days) and real PDFs as sources, one more
// research project without a date, and a Coursera course list. Then checks the focus order, the curriculum page in
// final review, the research sources' sort and filter, the New pathway dialog with a deadline, and narrow widths.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const profile = process.env.BAGLIB_DATA_DIR;
const evidence = process.env.BAGLIB_KEY754_EVIDENCE;
const lang = process.env.BAGLIB_KEY754_LANG || 'ar';
const pdfs = JSON.parse(process.env.BAGLIB_KEY754_PDFS || '[]');
fs.mkdirSync(evidence, { recursive: true });

app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '../..'));
app.setAsDefaultProtocolClient = () => { throw new Error('No protocol registration in live check'); };

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const civil = days => {
  const d = new Date(); d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
let started = false;

app.on('browser-window-created', (_, win) => {
  if (started) return;
  started = true;
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3 && !/Download the React DevTools|favicon/u.test(message)) errors.push(message);
  });
  win.webContents.on('did-finish-load', () => { win.webContents.executeJavaScript("window.electronAPI && window.electronAPI.settings.set('onboarding.v1',{seen:true})").catch(() => {}); });
  const evaluate = code => win.webContents.executeJavaScript(code, true);
  const until = async (code, timeoutMs = 60000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try { if (await evaluate(code)) return; } catch {}
      await pause(200);
    }
    throw new Error(`Timeout waiting for: ${code}`);
  };
  const click = async selector => {
    await until(`!!document.querySelector(${JSON.stringify(selector)})`);
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await pause(400);
  };
  const shot = async name => {
    await pause(500);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(evidence, `${lang}-${name}.png`), image.toPNG());
    console.log(`[live] captured ${lang}-${name}.png`);
  };
  const noOverflow = async label => {
    const [scroll, client] = await evaluate('[document.querySelector("[data-pathways-space]").scrollWidth, document.querySelector("[data-pathways-space]").clientWidth]');
    assert.ok(scroll <= client + 2, `${label}: no sideways scroll (${scroll} <= ${client})`);
  };

  (async () => {
    win.setContentSize(1360, 920);
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await evaluate(`localStorage.setItem('baglib-lang', ${JSON.stringify(lang)})`);
    win.reload();
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");

    const ar = lang === 'ar';
    // Real files: one Arabic and one English PDF as library books.
    for (const pdf of pdfs) {
      await evaluate(`window.electronAPI.addBook(${JSON.stringify({ id: pdf.id, title: pdf.title, author: pdf.author, bookType: 'digital', digitalFormat: 'PDF', filePath: pdf.filePath })})`);
    }
    const seeded = await evaluate(`(async () => {
      const api = window.electronAPI;
      const week = { 0: 60, 1: 60, 2: 60, 3: 60, 4: 60, 5: 0, 6: 60 };
      const make = async (name, kind, outline, description = '') => api.pathways.save({ name, kind, description, outline });
      const doneStages = async (id, count) => {
        const detail = await api.pathways.get(id);
        const stages = [...new Set(detail.items.filter(i => i.kind === 'step').map(i => i.section))];
        for (const item of detail.items) if (item.kind === 'step' && stages.indexOf(item.section) < count) await api.pathways.setDone(item.id, true);
        return stages;
      };
      const tafsir = await make(${JSON.stringify(ar ? 'تفسير جزء عمّ' : 'Tafsir of Juzʼ ʻAmma')}, 'curriculum', ${JSON.stringify(ar
        ? '# القراءة الأولى\n- سورة النبأ\n- سورة النازعات\n# الحفظ والفهم\n- معاني الكلمات\n- أسباب النزول\n# مراجعة نهائية\n- اختبر نفسك في سورة النبأ دون الرجوع إلى ملاحظاتك\n- اختبر نفسك في سورة النازعات\n- راجع أسباب النزول'
        : '# First reading\n- Surat an-Nabaʼ\n- Surat an-Naziʻat\n# Memorise and understand\n- Word meanings\n- Reasons of revelation\n# Final review\n- Test yourself on an-Nabaʼ without your notes\n- Test yourself on an-Naziʻat\n- Review the reasons of revelation')});
      const stages = await doneStages(tafsir.id, 2);
      await api.pathwayPrerequisites.save(tafsir.id, { [stages[1]]: [stages[0]], [stages[2]]: [stages[1]] });
      await api.pathwayExam.saveConfig({ pathwayId: tafsir.id, examDate: ${JSON.stringify(civil(5))}, availableMinutesPerDay: week, finalReview: true });

      const grammar = await make(${JSON.stringify(ar ? 'أساسيات النحو العربي' : 'Foundations of Arabic grammar')}, 'curriculum', ${JSON.stringify(ar
        ? '# الكلمة\n- الاسم\n- الفعل\n- الحرف\n# الجملة\n- الجملة الاسمية\n- الجملة الفعلية\n# الإعراب\n- المرفوعات\n- المنصوبات'
        : '# The word\n- The noun\n- The verb\n- The particle\n# The sentence\n- The nominal sentence\n- The verbal sentence\n# Case endings\n- Nominative\n- Accusative')});
      const g = await api.pathways.get(grammar.id);
      await api.pathways.setDone(g.items.find(i => i.kind === 'step').id, true);
      await api.pathwayExam.saveConfig({ pathwayId: grammar.id, examDate: ${JSON.stringify(civil(12))}, availableMinutesPerDay: week, finalReview: true });

      const paper = await make(${JSON.stringify(ar ? 'الخطاب المدني في الفكر المعاصر' : 'Civil discourse in modern thought')}, 'research', ${JSON.stringify(ar
        ? '# تحديد السؤال\n- صياغة السؤال\n# جمع المصادر\n- قراءة المصادر الأساسية\n- تدوين الاقتباسات\n# الكتابة\n- المسودة الأولى'
        : '# Define the question\n- Write the question\n# Gather sources\n- Read the main sources\n- Note the quotations\n# Writing\n- First draft')},
        ${JSON.stringify(ar ? 'ما مآلات الخطاب المدني على الفكر الإسلامي المعاصر؟' : 'Where does civil discourse lead modern Islamic thought?')});
      const p = await api.pathways.get(paper.id);
      await api.pathways.setDone(p.items.find(i => i.kind === 'step').id, true);
      const books = ${JSON.stringify(pdfs.map(pdf => ({ id: pdf.id, title: pdf.title })))};
      for (const book of books) await api.pathways.addItem({ pathwayId: paper.id, section: '', kind: 'resource', reference: 'book:' + book.id, title: book.title });
      await api.pathways.addItem({ pathwayId: paper.id, section: '', kind: 'resource', reference: 'quran:hafs:2:143', title: ${JSON.stringify(ar ? 'البقرة ١٤٣' : 'al-Baqarah 143')} });
      await api.pathways.addItem({ pathwayId: paper.id, section: '', kind: 'link', title: ${JSON.stringify(ar ? 'مقالة عن الخطاب المدني' : 'An article on civil discourse')}, url: 'https://example.org/civil-discourse' });
      const added = await api.pathways.get(paper.id);
      await api.pathways.setPinned(added.items.find(i => i.reference === 'book:' + books[0].id).id, true);
      await api.pathwayExam.saveConfig({ pathwayId: paper.id, examDate: ${JSON.stringify(civil(26))}, availableMinutesPerDay: week });

      await make(${JSON.stringify(ar ? 'مسار بلا موعد' : 'A pathway with no date')}, 'research', ${JSON.stringify(ar ? '# البداية\n- خطوة أولى' : '# Start\n- First step')});

      await api.settings.set('courses.coursera.v1', { importedAt: new Date().toISOString(), learner: 'live', organizationId: '', provider: 'coursera', courses: [
        { id: 'c1', name: 'Learning How to Learn', type: 'course', program: '', progress: 40, completed: false, lastActivity: null, url: 'https://www.coursera.org/learn/learning-how-to-learn', partner: 'Deep Teaching Solutions' },
        { id: 'c2', name: 'Introduction to Statistics', type: 'course', program: '', progress: 15, completed: false, lastActivity: null, url: 'https://www.coursera.org/learn/stanford-statistics', partner: 'Stanford University' },
      ] });
      return { tafsir: tafsir.id, grammar: grammar.id, paper: paper.id };
    })()`);

    win.reload();
    await until('!!window.electronAPI && !!document.querySelector("[data-app-shell]")');
    await pause(800);
    await click('[data-nav-item="pathways"]');
    await until('!!document.querySelector("[data-pathways-home]")');
    await pause(800);

    // 1. Home: the final-review curriculum is the focus even though its exam is not the only one; others follow by date.
    const home = await evaluate(`({
      focus: document.querySelector('[data-pathway-focus]')?.getAttribute('data-pathway-focus'),
      reason: document.querySelector('[data-pathway-focus]')?.getAttribute('data-pathway-focus-reason'),
      badge: document.querySelector('[data-pathway-focus-badge]')?.textContent,
      upcoming: [...document.querySelectorAll('[data-pathway-upcoming]')].map(n => n.getAttribute('data-pathway-upcoming')),
      cards: document.querySelectorAll('[data-pathway-row]').length,
      courses: document.querySelectorAll('[data-pathways-online-courses] [data-course-item]').length,
      coursesAfterAll: !!document.querySelector('[data-pathway-list]') && !!(document.querySelector('[data-pathway-list]').compareDocumentPosition(document.querySelector('[data-pathways-online-courses]')) & Node.DOCUMENT_POSITION_FOLLOWING),
      dir: document.querySelector('[data-pathways-space]').getAttribute('dir'),
    })`);
    console.log('[live] home', JSON.stringify(home));
    assert.equal(home.focus, seeded.tafsir, 'the pathway in final review is the focus');
    assert.equal(home.reason, 'final-review');
    assert.deepEqual(home.upcoming, [seeded.grammar, seeded.paper], 'other dated pathways follow, nearest first');
    assert.equal(home.cards, 4);
    assert.equal(home.courses, 2, 'online courses show under all pathways');
    assert.ok(home.coursesAfterAll, 'online courses come after all pathways');
    assert.equal(home.dir, ar ? 'rtl' : 'ltr');
    await shot('01-home');
    await evaluate('document.querySelector("[data-pathways-space]").scrollTo({ top: 99999 })');
    await shot('02-home-bottom');

    // 2. Curriculum page in final review: only the last stage shows until "Show all stages".
    await click('[data-pathway-focus-open]');
    await until('!!document.querySelector("[data-pathway-page=curriculum]")');
    const review = await evaluate(`({
      banner: !!document.querySelector('[data-pathway-final-review]'),
      stages: [...document.querySelectorAll('[data-pathway-stage]')].map(n => n.getAttribute('data-pathway-stage-state')),
      next: !!document.querySelector('[data-pathway-next]'),
    })`);
    console.log('[live] final review', JSON.stringify(review));
    assert.ok(review.banner && review.next);
    assert.deepEqual(review.stages, ['current']);
    await shot('03-curriculum-final-review');
    await click('[data-pathway-final-review] button');
    const all = await evaluate(`[...document.querySelectorAll('[data-pathway-stage]')].map(n => n.getAttribute('data-pathway-stage-state'))`);
    assert.deepEqual(all, ['done', 'done', 'current']);
    await shot('04-curriculum-all-stages');
    await click('[data-pathway-back]');

    // 3. Grammar: a locked-free early curriculum with an exam shows pace and the next step.
    await click(`[data-pathway-upcoming="${seeded.grammar}"]`);
    await until('!!document.querySelector("[data-pathway-pace]")');
    await shot('05-curriculum-early');
    await click('[data-pathway-back]');

    // 4. Research sources: chips, Sort menu and Filter menu.
    await click(`[data-pathway-upcoming="${seeded.paper}"]`);
    await until('!!document.querySelector("[data-source-list]")');
    const titles = () => evaluate(`[...document.querySelectorAll('[data-source-list] > li')].map(n => n.querySelector('button span').textContent)`);
    const before = await titles();
    assert.equal(before.length, pdfs.length + 2, 'books, ayah and link are sources');
    await click('[data-source-sort]');
    await until('!!document.querySelector("[data-menu-action=sort-title]")');
    await shot('06-research-sort-menu');
    await click('[data-menu-action="sort-title"]');
    const sorted = await titles();
    const collator = new Intl.Collator(ar ? 'ar' : 'en', { sensitivity: 'base', numeric: true });
    assert.deepEqual(sorted, [...before].sort(collator.compare), 'Sort by title orders the list');
    await click('[data-source-filter]');
    await until('!!document.querySelector("[data-menu-action=type-book]")');
    await click('[data-menu-action="type-book"]');
    const types = await evaluate(`[...document.querySelectorAll('[data-source-list] > li')].map(n => n.getAttribute('data-source-type'))`);
    assert.deepEqual(types, pdfs.map(() => 'book'), 'Filter by type keeps books only');
    await shot('07-research-filtered');
    await evaluate(`document.querySelector('[data-source-active-filters] button:last-child').click()`);
    await pause(300);
    await click('[data-source-chip="pinned"]');
    assert.equal(await evaluate(`document.querySelectorAll('[data-source-list] > li').length`), 1, 'Pinned shows the pinned book');
    await click('[data-source-chip="unread"]');
    const unread = await evaluate(`document.querySelectorAll('[data-source-list] > li').length`);
    await evaluate(`document.querySelector('[data-source-read]').click()`);
    await pause(500);
    assert.equal(await evaluate(`document.querySelectorAll('[data-source-list] > li').length`), unread - 1, 'Marking read leaves Unread');
    assert.deepEqual(await evaluate(`window.electronAPI.settings.get('pathways.sourcesRead.v1', [])`).then(v => v.length), 1, 'the read mark is saved');
    await click('[data-source-chip="all"]');
    await shot('08-research-sources');
    win.setContentSize(520, 880);
    await pause(700);
    await noOverflow('research page at 520px');
    await shot('09-research-narrow');
    win.setContentSize(1360, 920);
    await pause(500);
    await click('[data-pathway-back]');

    // 5. New pathway with a deadline: template, one month, fit check, final review kept.
    await click('[data-pathway-new]');
    await until('!!document.querySelector("[data-pathway-create]")');
    await click('[data-pathway-more-plan]'); await click('[data-template-use="staged"]');
    await click('[data-deadline-preset="month"]');
    await until('!!document.querySelector("[data-deadline-fit]")');
    const fit = await evaluate(`({ fit: document.querySelector('[data-deadline-fit]').getAttribute('data-deadline-fit'), review: !!document.querySelector('[data-deadline-final-review]'), date: document.querySelector('[data-deadline-date]').value })`);
    console.log('[live] create', JSON.stringify(fit));
    assert.equal(fit.fit, 'fits');
    assert.equal(fit.date, civil(30));
    assert.ok(fit.review, 'final review is offered for a staged curriculum');
    await shot('10-create-with-deadline');
    await click('[data-pathway-create-submit]');
    await until('!!document.querySelector("[data-pathway-page=curriculum] [data-pathway-exam-badge]")');
    const createdId = await evaluate(`document.querySelector('[data-pathway-title-id]').getAttribute('data-pathway-title-id')`);
    const config = await evaluate(`window.electronAPI.pathwayExam.getConfig(${JSON.stringify(createdId)})`);
    assert.equal(config.examDate, civil(30));
    assert.equal(config.finalReview, true);
    const prereqs = await evaluate(`window.electronAPI.pathwayPrerequisites.get(${JSON.stringify(createdId)})`);
    assert.ok(Object.keys(prereqs).length >= 1, 'stages open in order');
    await shot('11-created');

    // 6. KEY-756: several dates in one pathway. A midterm covering the first stage, then a second one, before the final.
    const setField = (selector, value) => evaluate(`(() => {
      const [row, field] = ${JSON.stringify(selector)}.split(' ');
      const at = Number((row.match(/:nth-of-type\\((\\d)\\)/) || [0, 1])[1]) - 1;
      const el = document.querySelectorAll('[data-deadline-milestone]')[at].querySelector(field);
      const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await click('[data-pathway-exam-btn]');
    await until('!!document.querySelector("[data-pathway-deadline-dialog] [data-deadline-milestones]")');
    const midterm = ar ? 'الاختبار النصفي الأول' : 'Midterm 1';
    await click('[data-deadline-milestone-add]');
    await setField('[data-deadline-milestone]:nth-of-type(1) [data-milestone-name]', midterm);
    await setField('[data-deadline-milestone]:nth-of-type(1) [data-milestone-date]', civil(9));
    const firstStage = await evaluate(`(() => { const s = document.querySelector('[data-deadline-milestone] [data-milestone-stage]'); return s ? s.options[1]?.value ?? '' : null; })()`);
    if (firstStage) await setField('[data-deadline-milestone]:nth-of-type(1) [data-milestone-stage]', firstStage);
    await click('[data-deadline-milestone-add]');
    await setField('[data-deadline-milestone]:nth-of-type(2) [data-milestone-name]', ar ? 'الاختبار النصفي الثاني' : 'Midterm 2');
    await setField('[data-deadline-milestone]:nth-of-type(2) [data-milestone-date]', civil(20));
    await pause(400);
    await shot('13-several-dates-dialog');
    await click('[data-deadline-save]');
    await until('!document.querySelector("[data-pathway-deadline-dialog]")');
    const saved = await evaluate(`window.electronAPI.pathwayExam.getConfig(${JSON.stringify(createdId)})`);
    console.log('[live] milestones', JSON.stringify(saved.milestones));
    assert.equal(saved.examDate, civil(30), 'the main exam stays');
    assert.equal(saved.milestones.length, 2);
    assert.equal(saved.milestones[0].label, midterm);
    if (firstStage) assert.equal(saved.milestones[0].untilStage, firstStage);
    await until(`(document.querySelector('[data-pathway-exam-badge]')?.textContent || '').includes(${JSON.stringify(midterm)})`);
    const badge = await evaluate(`document.querySelector('[data-pathway-exam-badge]').textContent`);
    console.log('[live] badge', badge);
    await shot('14-several-dates-badge');
    await click('[data-pathway-back]');
    win.setContentSize(520, 880);
    await pause(700);
    await noOverflow('home at 520px');
    await shot('12-home-narrow');

    const real = errors.filter(message => !/net::ERR|Failed to load resource|coursera/iu.test(message));
    assert.deepEqual(real, [], 'no console errors');
    console.log(`[live] ${lang} passed`);
    app.exit(0);
  })().catch(error => {
    console.error(`[live error] ${error.stack || error}`);
    if (errors.length) console.error('[live console errors]', errors.slice(0, 10).join('\n'));
    app.exit(1);
  });
});

require('../../dist/main/index.js');
