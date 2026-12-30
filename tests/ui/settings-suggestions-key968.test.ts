import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { ToastProvider } from '../../src/renderer/components/ui/Toast';
import { SettingsDirectory } from '../../src/renderer/components/layout/SettingsDirectory';
import { searchSettings } from '../../src/renderer/components/layout/settings-directory-model';
import { AdvancedSettings } from '../../src/renderer/components/layout/AdvancedSettings';
import { formatByteSize, localizeStorageError } from '../../src/renderer/components/layout/storage-format';
import { CloudSyncModal } from '../../src/renderer/components/sync/CloudSyncModal';
import { translations, type TranslationKey } from '../../src/renderer/translations';

function makeTranslator(lang: 'ar' | 'en') {
  return (key: TranslationKey, params?: Record<string, string | number>) => {
    let text = String(translations[lang][key] ?? key);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return text;
  };
}

function setupDom() {
  const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>');
  const globals: Record<string, unknown> = {
    React,
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    CustomEvent: window.CustomEvent,
    Event: window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(globals)) {
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  Object.defineProperty(globalThis, 'getComputedStyle', {
    configurable: true,
    value: (el: HTMLElement) => ({ visibility: el.style?.visibility || 'visible' }),
  });
  Object.defineProperty(window.HTMLElement.prototype, 'tabIndex', {
    configurable: true,
    get() {
      const value = this.getAttribute('tabindex');
      return value === null ? (/^(BUTTON|INPUT|SELECT|TEXTAREA|A)$/.test(this.tagName) ? 0 : -1) : Number(value);
    },
  });
  window.HTMLElement.prototype.getClientRects = function () { return this.closest('[hidden]') ? [] : [{}] as unknown as DOMRectList; };
  window.HTMLElement.prototype.focus = function () {
    Object.defineProperty(window.document, 'activeElement', { configurable: true, value: this });
    this.dispatchEvent(new window.Event('focusin', { bubbles: true }));
  };
  const cleanup = () => {
    for (const [k, desc] of previous.entries()) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else Reflect.deleteProperty(globalThis, k);
    }
  };
  return { window, cleanup };
}

describe('KEY-968: Settings suggestions (SET-06, SET-08, SET-10, SET-13, SET-14)', () => {
  it('SET-06: lock, assistant and cloud sync windows use BagLib theme tokens without foreign indigo/stone/zinc shells', () => {
    const files = [
      'src/renderer/components/security/AppLockModal.tsx',
      'src/renderer/components/ai/AISettingsModal.tsx',
      'src/renderer/components/ai/CustomProviderFields.tsx',
      'src/renderer/components/sync/CloudSyncModal.tsx',
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.resolve(file), 'utf8');
      assert.equal(/\bindigo-\d+/u.test(source), false, `${file} must not use indigo`);
      assert.equal(/\b(?:bg|border|text)-stone-\d+/u.test(source), false, `${file} must not use stone`);
      assert.equal(/\b(?:bg|border|text)-zinc-\d+/u.test(source), false, `${file} must not use zinc`);
      assert.equal(/\b(?:border|text|bg)-amber-\d+/u.test(source), false, `${file} must not use amber decoration`);
    }
  });

  it('SET-08: everyday English and Arabic words find the matching settings and put direct matches first', () => {
    const cases: Array<[string, string]> = [
      ['dark', 'theme'],
      ['light', 'theme'],
      ['night', 'theme'],
      ['داكن', 'theme'],
      ['ليلي', 'theme'],
      ['password', 'lock'],
      ['كلمة المرور', 'lock'],
      ['lock', 'lock'],
      ['قفل', 'lock'],
      ['microphone', 'transcribeRecordings'],
      ['ميكروفون', 'transcribeRecordings'],
      ['trash', 'appStorage'],
      ['deleted', 'appStorage'],
      ['محذوف', 'appStorage'],
      ['سلة', 'appStorage'],
      ['language', 'language'],
      ['لغة', 'language'],
      ['letters', 'reader'],
      ['حروف', 'reader'],
      ['size', 'appStorage'],
      ['حجم', 'appStorage'],
      ['backup', 'sync'],
      ['نسخة احتياطية', 'sync'],
    ];
    for (const [query, expectedId] of cases) {
      const results = searchSettings(query);
      assert.ok(results.some(e => e.id === expectedId), `searchSettings("${query}") must find "${expectedId}"`);
    }
    assert.equal(searchSettings('dark')[0]?.id, 'theme', '"dark" should put Theme first');
    assert.equal(searchSettings('داكن')[0]?.id, 'theme', '«داكن» should put Theme first');
  });

  for (const lang of ['ar', 'en'] as const) {
    it(`SET-08: SettingsDirectory search results show section name and allow inline theme toggle (${lang})`, async () => {
      const { window, cleanup } = setupDom();
      Object.defineProperty(window, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => [],
          getAllNotes: async () => [],
          getCategoryTree: async () => [],
          settings: { get: async () => undefined, set: async () => true },
        },
      });
      let ws!: ReturnType<typeof useWorkspace>;
      function Harness() {
        ws = useWorkspace();
        return createElement(SettingsDirectory);
      }
      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness))));
        if (lang === 'en') await act(async () => ws.toggleLanguage());

        const searchInput = window.document.querySelector('[data-settings-search]')!;
        const propsKey = Object.keys(searchInput).find(k => k.startsWith('__reactProps$'))!;
        await act(async () => {
          (searchInput as unknown as Record<string, { onChange: (e: unknown) => void }>)[propsKey].onChange({
            target: { value: lang === 'ar' ? 'داكن' : 'dark' },
          });
        });

        const themeRow = window.document.querySelector('[data-settings-row="theme"]');
        assert.ok(themeRow, 'Theme row must appear in search results');
        const sectionTag = themeRow.querySelector('[data-settings-result-section="appearance"]');
        assert.equal(sectionTag?.textContent, translations[lang].settingsSectionAppearance);

        const beforeTheme = ws.theme;
        const toggleBtn = themeRow.querySelector<HTMLButtonElement>('[data-settings-entry="theme"]')!;
        await act(async () => toggleBtn.click());
        assert.notEqual(ws.theme, beforeTheme, 'inline Light/Dark toggle must change theme directly from search results');
      } finally {
        await act(async () => root.unmount());
        cleanup();
      }
    });
  }

  it('SET-10: formatByteSize and localizeStorageError output single-language strings with consistent units', () => {
    const tEn = makeTranslator('en');
    const tAr = makeTranslator('ar');

    assert.equal(formatByteSize(0, 'en'), '0 B');
    assert.equal(formatByteSize(0, 'ar'), '٠ بايت');
    assert.equal(formatByteSize(8.4 * 1024 * 1024, 'en'), '8.4 MB');
    assert.equal(formatByteSize(8.4 * 1024 * 1024, 'ar'), '٨٫٤ م.ب');

    const bilingualMissing = 'الملف غير موجود في المسار المحدد / File not found at specified path';
    assert.equal(localizeStorageError(bilingualMissing, 'en', tEn), translations.en.storageReasonNotFound);
    assert.equal(localizeStorageError(bilingualMissing, 'ar', tAr), translations.ar.storageReasonNotFound);
    assert.equal(/[\u0600-\u06ff]/u.test(localizeStorageError(bilingualMissing, 'en', tEn)), false);
    assert.equal(/[A-Za-z]/u.test(localizeStorageError(bilingualMissing, 'ar', tAr)), false);

    const bilingualDrive = 'القرص أو وسيط التخزين (E:\\) غير متصل / Drive or mount point is unmounted';
    assert.ok(localizeStorageError(bilingualDrive, 'en', tEn).includes('E:\\'));
    assert.equal(/[\u0600-\u06ff]/u.test(localizeStorageError(bilingualDrive, 'en', tEn)), false);
    assert.ok(localizeStorageError(bilingualDrive, 'ar', tAr).includes('E:\\'));
    assert.equal(/[A-Za-z]{2,}/u.test(localizeStorageError(bilingualDrive, 'ar', tAr)), false);

    const genericBilingual = 'خطأ مخصص / Custom failure';
    assert.equal(localizeStorageError(genericBilingual, 'ar', tAr), 'خطأ مخصص');
    assert.equal(localizeStorageError(genericBilingual, 'en', tEn), 'Custom failure');
  });

  for (const lang of ['ar', 'en'] as const) {
    it(`SET-13: AdvancedSettings shows one calm healthy line with inner table list folded under Details (${lang})`, async () => {
      const { window, cleanup } = setupDom();
      Object.defineProperty(window, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => [],
          getAllNotes: async () => [],
          getCategoryTree: async () => [],
          settings: { get: async () => false, set: async () => true },
          driveBackup: { status: async () => ({ ok: false, error: 'not-configured' }) },
          advanced: {
            onRebuildProgress: () => () => {},
            health: async () => ({
              integrity: ['ok'],
              pageCount: 8947,
              pageSize: 4096,
              sizeBytes: 36_646_912,
              rows: [
                { table: '_migrations', count: 48 },
                { table: 'work', count: 28 },
              ],
            }),
          },
        },
      });
      let ws!: ReturnType<typeof useWorkspace>;
      function Harness() {
        ws = useWorkspace();
        return createElement(AdvancedSettings);
      }
      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(ToastProvider, null, createElement(Harness)))));
        if (lang === 'en') await act(async () => ws.toggleLanguage());

        await act(async () => {
          window.document.querySelector<HTMLButtonElement>('[data-database-health]')!.click();
        });
        await act(async () => new Promise(r => setTimeout(r, 20)));

        const summary = window.document.querySelector('[data-database-health-summary]');
        assert.ok(summary, 'single-line summary must render');
        assert.ok(summary.textContent?.includes(formatByteSize(36_646_912, lang)));

        const details = window.document.querySelector<HTMLDetailsElement>('[data-database-health-details]')!;
        assert.ok(details, 'Details disclosure must exist');
        assert.equal(details.hasAttribute('open'), false, 'Details must be closed by default');
        assert.equal(details.querySelector('summary')?.textContent, translations[lang].advancedHealthDetails);
        assert.ok(details.textContent?.includes('_migrations'), 'inner table list must remain reachable inside Details');
      } finally {
        await act(async () => root.unmount());
        cleanup();
      }
    });
  }

  for (const lang of ['ar', 'en'] as const) {
    it(`SET-14 & SET-10: CloudSyncModal uses BagLib confirmation modal with Cancel default and never calls window.confirm (${lang})`, async () => {
      const source = fs.readFileSync(path.resolve('src/renderer/components/sync/CloudSyncModal.tsx'), 'utf8');
      assert.equal(source.includes('window.confirm'), false, 'CloudSyncModal must not use window.confirm');

      const { window, cleanup } = setupDom();
      let confirmCalled = 0;
      (window as unknown as { confirm: () => boolean }).confirm = () => { confirmCalled++; return true; };

      const restored: string[] = [];
      const deleted: string[] = [];
      const sampleSnapshot = {
        id: 'snap-1',
        fileName: 'Baglib-Backup-1798497663628.zip',
        timestamp: Date.UTC(2026, 11, 29, 10, 41),
        formattedDate: '2026-12-29T10:41:00.000Z',
        sizeBytes: Math.round(8.4 * 1024 * 1024),
        description: 'Point-in-time library backup',
        stats: { booksCount: 30, annotationsCount: 0, settingsCount: 10, databaseSizeBytes: 8_800_000 },
        appVersion: '0.2.0',
        baglibVersion: '0.2.0',
      };

      Object.defineProperty(window, 'electronAPI', {
        configurable: true,
        value: {
          getAllBooks: async () => [],
          getAllNotes: async () => [],
          getCategoryTree: async () => [],
          cloudSync: {
            getCloudConfig: async () => ({ provider: 'webdav', enabled: false, remoteBackupFolder: 'Baglib/Backups', webdav: { url: '', username: '', password: '' } }),
            listSnapshots: async () => [sampleSnapshot],
            restoreSnapshot: async (fileName: string) => { restored.push(fileName); return { success: true }; },
            deleteSnapshot: async (fileName: string) => { deleted.push(fileName); return { success: true }; },
          },
          driveBackup: { status: async () => ({ ok: false, error: 'not-configured' }) },
        },
      });

      let ws!: ReturnType<typeof useWorkspace>;
      function Harness() {
        ws = useWorkspace();
        return createElement(CloudSyncModal, { isOpen: true, onClose: () => {}, initialTab: 'snapshots' });
      }
      const root = createRoot(window.document.getElementById('root')!);
      try {
        await act(async () => root.render(createElement(WorkspaceProvider, null, createElement(Harness))));
        if (lang === 'en') await act(async () => ws.toggleLanguage());
        await act(async () => new Promise(r => setTimeout(r, 20)));

        // SET-10 checks on snapshot row
        const row = window.document.querySelector(`[data-snapshot-row="${sampleSnapshot.fileName}"]`)!;
        assert.ok(row, 'snapshot row must render');
        assert.ok(row.textContent?.includes(translations[lang].snapshotDefaultDescription), 'default description must be localized');
        assert.equal(row.textContent?.includes('Point-in-time library backup'), false, 'raw English default description must not appear');
        assert.ok(row.textContent?.includes(formatByteSize(sampleSnapshot.sizeBytes, lang)), 'size must use localized units');
        if (lang === 'ar') {
          assert.ok(row.textContent?.includes('٣٠ كتابًا'), 'Arabic book count must use proper plural and digits');
          assert.equal(row.textContent?.includes('30 كتب'), false, 'must not show grammatically wrong "30 كتب"');
        }

        // SET-14: Restore -> opens modal, does NOT restore yet, Cancel is focused, Cancel aborts
        await act(async () => {
          window.document.querySelector<HTMLButtonElement>(`[data-snapshot-restore="${sampleSnapshot.fileName}"]`)!.click();
        });
        assert.equal(confirmCalled, 0);
        assert.deepEqual(restored, [], 'opening restore confirm must not restore yet');
        const restoreDialog = window.document.querySelector('[data-snapshot-confirm-dialog="restore-snapshot"]');
        assert.ok(restoreDialog, 'restore confirmation modal must open');
        assert.ok(restoreDialog.querySelector('[data-snapshot-confirm-card]')?.textContent?.includes(formatByteSize(sampleSnapshot.sizeBytes, lang)));
        const cancelBtn = window.document.querySelector<HTMLButtonElement>('[data-snapshot-confirm-cancel]')!;
        assert.equal(window.document.activeElement, cancelBtn, 'Cancel must be the default focused button');

        await act(async () => cancelBtn.click());
        assert.equal(window.document.querySelector('[data-snapshot-confirm-dialog]'), null);
        assert.deepEqual(restored, [], 'cancelling must not restore');

        // Re-open Restore -> confirm button actually restores
        await act(async () => {
          window.document.querySelector<HTMLButtonElement>(`[data-snapshot-restore="${sampleSnapshot.fileName}"]`)!.click();
        });
        await act(async () => {
          window.document.querySelector<HTMLButtonElement>('[data-snapshot-confirm-action]')!.click();
        });
        await act(async () => new Promise(r => setTimeout(r, 20)));
        assert.deepEqual(restored, [sampleSnapshot.fileName], 'confirming must call restoreSnapshot');

        // SET-14: Delete -> opens modal, Cancel does not delete, Confirm deletes
        await act(async () => {
          window.document.querySelector<HTMLButtonElement>(`[data-snapshot-delete="${sampleSnapshot.fileName}"]`)!.click();
        });
        assert.deepEqual(deleted, [], 'opening delete confirm must not delete yet');
        const deleteDialog = window.document.querySelector('[data-snapshot-confirm-dialog="delete-snapshot"]');
        assert.ok(deleteDialog, 'delete confirmation modal must open');
        const deleteCancelBtn = window.document.querySelector<HTMLButtonElement>('[data-snapshot-confirm-cancel]')!;
        assert.equal(window.document.activeElement, deleteCancelBtn, 'Cancel must be default focused for delete too');
        const deleteActionBtn = window.document.querySelector<HTMLButtonElement>('[data-snapshot-confirm-action]')!;
        assert.ok(deleteActionBtn.className.includes('bg-danger-fill'), 'Delete action must keep clear danger styling');

        await act(async () => deleteCancelBtn.click());
        assert.deepEqual(deleted, [], 'cancelling delete must not delete');

        await act(async () => {
          window.document.querySelector<HTMLButtonElement>(`[data-snapshot-delete="${sampleSnapshot.fileName}"]`)!.click();
        });
        await act(async () => {
          window.document.querySelector<HTMLButtonElement>('[data-snapshot-confirm-action]')!.click();
        });
        await act(async () => new Promise(r => setTimeout(r, 20)));
        assert.deepEqual(deleted, [sampleSnapshot.fileName], 'confirming delete must call deleteSnapshot');
        assert.equal(confirmCalled, 0, 'window.confirm must never be called');
      } finally {
        await act(async () => root.unmount());
        cleanup();
      }
    });
  }
});
