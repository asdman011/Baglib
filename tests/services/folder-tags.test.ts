import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import {
  extractFolderTags,
  isSkippedFolderName,
  normalizeTagMatchKey,
  summarizeFolderTags,
  IMPORT_FOLDER_TAGS_SETTING,
} from '../../src/shared/folder-tags';
import { createTestDatabase } from '../helpers/test-db';
import { SqliteTagRepository } from '../../src/main/database/repositories/tag.repository';
import { SqliteWorkRepository } from '../../src/main/database/repositories/work.repository';
import { SqliteSettingsRepository } from '../../src/main/database/repositories/settings.repository';
import { discoverImportFiles } from '../../src/main/services/digital/import-files';
import { DigitalImportPipelineService } from '../../src/main/services/digital/digital-import-pipeline.service';
import { LectureLibrary } from '../../src/main/services/lectures/lecture-library';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { ImportWizardModal } from '../../src/renderer/components/library/ImportWizardModal';
import { translations } from '../../src/renderer/translations';

describe('Folder tags path rules (KEY-694)', () => {
  it('extracts flat tags for the user Arabic example path', () => {
    const tags = extractFolderTags(
      'كتب/علوم البلاغة/للمبتدئين/فقه اللغة وغريب العربية للثعالبي.pdf',
      'كتب'
    );
    assert.deepStrictEqual(tags, ['كتب', 'علوم البلاغة', 'للمبتدئين']);
  });

  it('handles Windows paths, mixed slashes, and drive-letter case differences', () => {
    const tags = extractFolderTags(
      'D:\\كتب\\علوم البلاغة\\للمبتدئين\\فقه اللغة وغريب العربية للثعالبي.pdf',
      'd:/كتب/'
    );
    assert.deepStrictEqual(tags, ['كتب', 'علوم البلاغة', 'للمبتدئين']);
  });

  it('includes the picked root itself and tags a file directly in the root', () => {
    assert.deepStrictEqual(
      extractFolderTags('C:\\Users\\Ammar\\Library\\التفسير\\تفسير.pdf', 'C:\\Users\\Ammar\\Library\\التفسير'),
      ['التفسير']
    );
    assert.deepStrictEqual(
      extractFolderTags('/mnt/drive/History/book.epub', '/mnt/drive/History'),
      ['History']
    );
  });

  it('skips drive roots, hidden folders, generic New folder copies, system folders, and blanks', () => {
    assert.equal(isSkippedFolderName('D:'), true);
    assert.equal(isSkippedFolderName('C:\\'), true);
    assert.equal(isSkippedFolderName('.git'), true);
    assert.equal(isSkippedFolderName('$RECYCLE.BIN'), true);
    assert.equal(isSkippedFolderName('New folder'), true);
    assert.equal(isSkippedFolderName('New folder (3)'), true);
    assert.equal(isSkippedFolderName('new folder (12)'), true);
    assert.equal(isSkippedFolderName('مجلد جديد'), true);
    assert.equal(isSkippedFolderName('مجلد جديد (2)'), true);
    assert.equal(isSkippedFolderName('مجلد جديد (٣)'), true);
    assert.equal(isSkippedFolderName('Users'), true);
    assert.equal(isSkippedFolderName('Desktop'), true);
    assert.equal(isSkippedFolderName('Downloads'), true);
    assert.equal(isSkippedFolderName('Documents'), true);
    assert.equal(isSkippedFolderName('OneDrive'), true);
    assert.equal(isSkippedFolderName('سطح المكتب'), true);
    assert.equal(isSkippedFolderName('التنزيلات'), true);
    assert.equal(isSkippedFolderName('المستندات'), true);
    assert.equal(isSkippedFolderName('   '), true);
    assert.equal(isSkippedFolderName('علوم البلاغة'), false);

    assert.deepStrictEqual(
      extractFolderTags(
        'D:\\Desktop\\.hidden\\New folder (3)\\مجلد جديد (2)\\$RECYCLE.BIN\\فقه\\كتاب.pdf',
        'D:\\Desktop'
      ),
      ['فقه']
    );
    assert.deepStrictEqual(
      extractFolderTags('D:\\كتب\\تاريخ\\book.pdf', 'D:\\'),
      ['كتب', 'تاريخ']
    );
    assert.deepStrictEqual(extractFolderTags('D:\\book.pdf', 'D:\\'), []);
  });

  it('returns empty for files outside root, prefix traps, or single-file imports without root', () => {
    assert.deepStrictEqual(extractFolderTags('D:\\Books\\a.pdf', undefined), []);
    assert.deepStrictEqual(extractFolderTags('D:\\Books2\\a.pdf', 'D:\\Books'), []);
    assert.deepStrictEqual(extractFolderTags('E:\\Books\\a.pdf', 'D:\\Books'), []);
  });

  it('deduplicates repeated folders along a path and summarizes previews with +N more', () => {
    assert.deepStrictEqual(
      extractFolderTags('D:\\كتب\\كُتُب\\الأدب\\book.pdf', 'D:\\كتب'),
      ['كتب', 'الأدب']
    );

    const preview = summarizeFolderTags(
      [
        { path: 'D:\\كتب\\علوم البلاغة\\للمبتدئين\\a.pdf', folderRoot: 'D:\\كتب' },
        { path: 'D:\\كتب\\الفقه\\الشافعي\\المتون\\الشروح\\b.pdf', folderRoot: 'D:\\كتب' },
      ],
      5
    );
    assert.deepStrictEqual(preview.shown, ['كتب', 'علوم البلاغة', 'للمبتدئين', 'الفقه', 'الشافعي']);
    assert.equal(preview.extraCount, 2);
    assert.equal(preview.all.length, 7);
  });

  it('normalizes Arabic search variants while keeping ة and ه distinct', () => {
    assert.equal(normalizeTagMatchKey('  عُلُوم البَلاغة  '), normalizeTagMatchKey('علوم البلاغة'));
    assert.equal(normalizeTagMatchKey('أُصُول الفقه'), normalizeTagMatchKey('اصول الفقه'));
    assert.equal(normalizeTagMatchKey('مـكـتـبـة'), normalizeTagMatchKey('مكتبة'));
    assert.notEqual(normalizeTagMatchKey('سنة'), normalizeTagMatchKey('سنه'));
    assert.notEqual(normalizeTagMatchKey('فقه'), normalizeTagMatchKey('فقة'));
  });
});

describe('Tag repository folder tag reuse and deduplication (KEY-694)', () => {
  it('reuses normalized existing tags, creates new ones with origin folder, and avoids duplicate links', () => {
    const db = createTestDatabase();
    const tagRepo = new SqliteTagRepository(db);
    const workRepo = new SqliteWorkRepository(db);

    const manualExisting = tagRepo.createTag('أصول الفقه');
    const taTag = tagRepo.createTag('سنة');
    const w1 = workRepo.addBook({ title: 'كتاب ١', author: 'مؤلف', bookType: 'digital' });
    const w2 = workRepo.addBook({ title: 'كتاب ٢', author: 'مؤلف', bookType: 'digital' });

    const first = tagRepo.applyFolderTagsBatch([
      { workId: w1.id, tags: ['  اصول الفقه  ', 'علوم البلاغة', 'سنه'] },
      { workId: w2.id, tags: ['عُلُوم البَلاغة', 'للمبتدئين'] },
    ]);

    assert.equal(first.tagsCreated, 3, 'creates علوم البلاغة, سنه (distinct from سنة), and للمبتدئين');
    assert.equal(first.linksAdded, 5);

    const allTags = tagRepo.getAllTags();
    assert.equal(allTags.length, 5);

    const reused = allTags.find((t) => t.id === manualExisting.id)!;
    assert.equal(reused.name, 'أصول الفقه', 'keeps existing spelling');
    assert.equal(reused.origin, 'manual', 'keeps existing origin');
    assert.equal(reused.workCount, 1);

    const balagha = allTags.find((t) => t.name === 'علوم البلاغة')!;
    assert.equal(balagha.origin, 'folder');
    assert.equal(balagha.workCount, 2);

    const snh = allTags.find((t) => t.name === 'سنه')!;
    assert.ok(snh && snh.id !== taTag.id, 'does not falsely collide ه with ة');
    assert.equal(snh.origin, 'folder');

    // Calling again is idempotent via INSERT OR IGNORE
    const second = tagRepo.applyFolderTagsBatch([
      { workId: w1.id, tags: ['اصول الفقه', 'علوم البلاغة'] },
    ]);
    assert.equal(second.tagsCreated, 0);
    assert.equal(second.linksAdded, 0);

    // Book readback includes canonical tag names
    const loadedW1 = workRepo.getById(w1.id)!;
    assert.deepStrictEqual(
      [...(loadedW1.tags || [])].sort(),
      ['أصول الفقه', 'سنه', 'علوم البلاغة'].sort()
    );

    // Removing one tag from w1 via updateBook updates work_tag and metadata_json without deleting the tag from w2
    workRepo.updateBook({
      ...loadedW1,
      tags: ['أصول الفقه', 'سنه'],
      categories: ['أصول الفقه', 'سنه'],
    });
    const afterRemoveW1 = workRepo.getById(w1.id)!;
    assert.deepStrictEqual([...(afterRemoveW1.tags || [])].sort(), ['أصول الفقه', 'سنه'].sort());
    const balaghaAfter = tagRepo.getAllTags().find((t) => t.name === 'علوم البلاغة')!;
    assert.equal(balaghaAfter.workCount, 1, 'still linked to w2 only');

    db.close();
  });
});

describe('Digital and lecture folder import tagging (KEY-694)', () => {
  it('tags supported library files, skips code files, and does not re-add manually removed tags on re-import', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'baglib-key694-'));
    const db = createTestDatabase();
    try {
      const root = path.join(dir, 'كتب');
      const arBook = path.join(root, 'علوم البلاغة', 'للمبتدئين', 'فقه اللغة.txt');
      const enBook = path.join(root, 'New folder (3)', '.hidden', 'History', 'notes.txt');
      const codeFile = path.join(root, 'علوم البلاغة', 'script.js');
      const pyFile = path.join(root, 'History', 'tool.py');

      await mkdir(path.dirname(arBook), { recursive: true });
      await mkdir(path.dirname(enBook), { recursive: true });
      await mkdir(path.dirname(pyFile), { recursive: true });
      await writeFile(arBook, 'محتوى عربي تجريبي للكتاب الأول في البلاغة.', 'utf8');
      await writeFile(enBook, 'Sample English text for the history book.', 'utf8');
      await writeFile(codeFile, 'console.log("not a book");', 'utf8');
      await writeFile(pyFile, 'print("not a book")', 'utf8');

      const discovery = await discoverImportFiles([root]);
      assert.equal(discovery.files.length, 2, 'only supported files discovered; .js and .py ignored');
      assert.ok(discovery.files.every((f) => Boolean(f.folderRoot)));

      const workRepo = new SqliteWorkRepository(db);
      const tagRepo = new SqliteTagRepository(db);
      const pipeline = new DigitalImportPipelineService(workRepo);

      const options = discovery.files.map((f) => ({
        filePath: f.path,
        folderRoot: f.folderRoot,
        addFolderTags: true,
        duplicateAction: 'skip' as const,
        skipExactDuplicatesOnly: true,
      }));

      const firstRun = await pipeline.importFiles(options);
      assert.equal(firstRun.successfulImports, 2);

      const arResult = firstRun.results.find((r) => r.fileName === 'فقه اللغة.txt')!;
      const enResult = firstRun.results.find((r) => r.fileName === 'notes.txt')!;

      const arWork = workRepo.getById(arResult.workId!)!;
      const enWork = workRepo.getById(enResult.workId!)!;
      assert.deepStrictEqual(
        [...(arWork.tags || [])].sort(),
        ['كتب', 'علوم البلاغة', 'للمبتدئين'].sort()
      );
      assert.deepStrictEqual(
        [...(enWork.tags || [])].sort(),
        ['History', 'كتب'].sort()
      );

      const allTagsBefore = tagRepo.getAllTags();
      assert.ok(allTagsBefore.every((t) => t.origin === 'folder'));
      assert.equal(allTagsBefore.length, 4);

      // Re-import: all duplicates skipped, no new tags or links
      const secondRun = await pipeline.importFiles(options);
      assert.equal(secondRun.skippedImports, 2);
      assert.equal(tagRepo.getAllTags().length, 4);

      // Remove one tag by hand from arWork, re-import, and verify it is NOT added back
      workRepo.updateBook({
        ...arWork,
        tags: ['كتب', 'علوم البلاغة'],
        categories: ['كتب', 'علوم البلاغة'],
      });
      const thirdRun = await pipeline.importFiles(options);
      assert.equal(thirdRun.skippedImports, 2);
      const arAfter = workRepo.getById(arWork.id)!;
      assert.deepStrictEqual([...(arAfter.tags || [])].sort(), ['كتب', 'علوم البلاغة'].sort());
      const removedTagCount = db
        .prepare('SELECT COUNT(*) AS c FROM work_tag wt JOIN tag t ON t.id = wt.tag_id WHERE wt.work_id = ? AND t.name = ?')
        .get(arWork.id, 'للمبتدئين') as { c: number };
      assert.equal(removedTagCount.c, 0);

      // addFolderTags: false adds no folder tags for a brand-new book
      const optOutBook = path.join(root, 'تفسير', 'optout.txt');
      await mkdir(path.dirname(optOutBook), { recursive: true });
      await writeFile(optOutBook, 'Opt-out book content.', 'utf8');
      const optOutRun = await pipeline.importFiles([
        { filePath: optOutBook, folderRoot: root, addFolderTags: false },
      ]);
      assert.equal(optOutRun.successfulImports, 1);
      const optOutWork = workRepo.getById(optOutRun.results[0].workId!)!;
      assert.deepStrictEqual(optOutWork.tags || [], []);
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('applies folder tags to lecture folder imports and respects the remembered setting', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'baglib-key694-lec-'));
    const db = createTestDatabase();
    try {
      const root = path.join(dir, 'محاضرات');
      const mp3 = path.join(root, 'السيرة', 'New folder (2)', 'درس 1.mp3');
      const code = path.join(root, 'السيرة', 'notes.py');
      await mkdir(path.dirname(mp3), { recursive: true });
      await writeFile(mp3, Buffer.concat([Buffer.from([73, 68, 51, 3, 0, 0, 0, 0, 0, 0]), Buffer.from('lec1')]));
      await writeFile(code, 'x = 1', 'utf8');

      const lectureLib = new LectureLibrary(db, dir);
      const workRepo = new SqliteWorkRepository(db);
      const added = await lectureLib.add([root]);
      assert.equal(added.length, 1);

      const lecWork = workRepo.getById(added[0].id)!;
      assert.deepStrictEqual([...(lecWork.tags || [])].sort(), ['السيرة', 'محاضرات'].sort());

      // Removing a tag by hand and re-adding the same folder never re-adds it
      workRepo.updateBook({ ...lecWork, tags: ['محاضرات'], categories: ['محاضرات'] });
      const again = await lectureLib.add([root]);
      assert.equal(again.length, 0);
      assert.deepStrictEqual(workRepo.getById(added[0].id)!.tags, ['محاضرات']);

      // Turning off the setting skips folder tags for new lecture folders
      new SqliteSettingsRepository(db).set(IMPORT_FOLDER_TAGS_SETTING, false);
      const mp3Two = path.join(root, 'العقيدة', 'درس 2.mp3');
      await mkdir(path.dirname(mp3Two), { recursive: true });
      await writeFile(mp3Two, Buffer.concat([Buffer.from([73, 68, 51, 3, 0, 0, 0, 0, 0, 0]), Buffer.from('lec2')]));
      const addedOff = await lectureLib.add([root]);
      assert.equal(addedOff.length, 1);
      assert.deepStrictEqual(workRepo.getById(addedOff[0].id)!.tags || [], []);
    } finally {
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('ImportWizardModal folder tags option and preview (KEY-694)', () => {
  for (const language of ['ar', 'en'] as const) {
    it(`shows default-on checkbox, preview line with dir="auto", and remembers toggle in ${language}`, async () => {
      const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
      const savedWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
      const savedDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
      Object.defineProperty(globalThis, 'window', { value: window, configurable: true });
      Object.defineProperty(globalThis, 'document', { value: window.document, configurable: true });
      Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true, writable: true });

      const settingsStore = new Map<string, unknown>();
      const capturedOptions: { filePath: string; folderRoot?: string; addFolderTags?: boolean }[] = [];
      const files = [
        { path: 'D:/كتب/علوم البلاغة/للمبتدئين/a.pdf', name: 'a.pdf', size: 100, folderRoot: 'D:/كتب' },
        { path: 'D:/كتب/الفقه/الشافعي/المتون/الشروح/b.pdf', name: 'b.pdf', size: 100, folderRoot: 'D:/كتب' },
      ];

      Object.defineProperty(window, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => [],
          getAllNotes: async () => [],
          getCategoryTree: async () => [],
          tags: { getAll: async () => [] },
          settings: {
            get: async (key: string, fallback?: unknown) =>
              settingsStore.has(key) ? settingsStore.get(key) : fallback,
            set: async (key: string, value: unknown) => {
              settingsStore.set(key, value);
              return true;
            },
          },
          discoverDigitalFiles: async () => ({ files, errors: [] }),
          validateDigitalFiles: async (paths: string[]) => ({
            results: paths.map((filePath) => ({ filePath, fileName: filePath, isValid: true })),
          }),
          checkDigitalDuplicates: async () =>
            files.map((file) => ({ filePath: file.path, fileName: file.name, matchType: 'none', confidence: 0, reason: '' })),
          onDigitalImportProgress: () => () => {},
          importDigitalFiles: async (options: { filePath: string; folderRoot?: string; addFolderTags?: boolean }[]) => {
            capturedOptions.push(...options);
            return {
              totalFiles: options.length,
              successfulImports: options.length,
              failedImports: 0,
              skippedImports: 0,
              results: options.map((opt) => ({
                filePath: opt.filePath,
                fileName: path.basename(opt.filePath),
                fileSizeBytes: 100,
                success: true,
              })),
            };
          },
        },
      });

      let workspace!: ReturnType<typeof useWorkspace>;
      function Harness() {
        workspace = useWorkspace();
        return createElement(ImportWizardModal, { isOpen: true, initialPaths: ['D:/كتب'], onClose: () => {} });
      }
      const root = createRoot(window.document.getElementById('root')!);

      try {
        await act(async () => {
          root.render(createElement(WorkspaceProvider, null, createElement(Harness)));
        });
        if (language === 'en') {
          await act(async () => workspace.toggleLanguage());
        }

        const checkbox = window.document.querySelector('[data-import-folder-tags]') as HTMLInputElement;
        assert.ok(checkbox, 'checkbox rendered');
        assert.equal(checkbox.checked, true, 'on by default');
        assert.ok(window.document.body.textContent?.includes(translations[language].importAddFolderTags));

        const preview = window.document.querySelector('[data-import-folder-tags-preview]');
        assert.ok(preview, 'preview line rendered');
        assert.ok(preview.textContent?.includes(translations[language].importFolderTagsPreviewLabel));
        assert.ok(preview.textContent?.includes('كتب'));
        assert.ok(preview.textContent?.includes('علوم البلاغة'));
        assert.ok(preview.textContent?.includes(translations[language].importFolderTagsMore.replace('{count}', '2')));
        const bdis = [...preview.querySelectorAll('bdi[dir="auto"]')];
        assert.equal(bdis.length, 5);

        const triggerCheckbox = async (nextChecked: boolean) => {
          const el = window.document.querySelector('[data-import-folder-tags]') as HTMLInputElement;
          const propsKey = Object.keys(el).find((k) => k.startsWith('__reactProps'))!;
          const handler = (
            el as unknown as Record<string, { onChange: (event: { target: { checked: boolean } }) => void }>
          )[propsKey].onChange;
          await act(async () => handler({ target: { checked: nextChecked } }));
        };

        // Toggle off -> persists to settings store and hides preview
        await triggerCheckbox(false);
        assert.equal(settingsStore.get(IMPORT_FOLDER_TAGS_SETTING), false);
        assert.equal(window.document.querySelector('[data-import-folder-tags-preview]'), null);

        // Toggle back on -> persists true and passes folderRoot + addFolderTags: true on import
        await triggerCheckbox(true);
        assert.equal(settingsStore.get(IMPORT_FOLDER_TAGS_SETTING), true);
        assert.ok(window.document.querySelector('[data-import-folder-tags-preview]'));

        const scanBtn = [...window.document.querySelectorAll('button')].find(
          (b) => b.textContent?.trim() === translations[language].scanDuplicatesBtn
        )!;
        await act(async () => scanBtn.click());
        assert.equal(capturedOptions.length, 2);
        assert.equal(capturedOptions[0].folderRoot, 'D:/كتب');
        assert.equal(capturedOptions[0].addFolderTags, true);
      } finally {
        await act(async () => root.unmount());
        if (savedWindow) Object.defineProperty(globalThis, 'window', savedWindow);
        else Reflect.deleteProperty(globalThis, 'window');
        if (savedDocument) Object.defineProperty(globalThis, 'document', savedDocument);
        else Reflect.deleteProperty(globalThis, 'document');
      }
    });
  }
});
