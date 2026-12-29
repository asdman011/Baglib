import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { WorkspaceProvider, useWorkspace } from '../../src/renderer/components/context/WorkspaceContext';
import { AddonsProvider } from '../../src/renderer/components/features/useAddons';
import { PackStatus } from '../../src/renderer/components/layout/PackStatus';
import { PoetryProvisioner } from '../../src/main/services/poetry/provision';
import { defaultAddonsState, toAddonStatusList } from '../../src/shared/addons';
import { translations } from '../../src/renderer/translations';

async function renderPackStatus(
  lang: 'ar' | 'en',
  options: {
    poetryEnabled?: boolean;
    poetryStatus: () => Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }>;
  },
  run: (document: Document) => Promise<void>
) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const globals = { React, window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const addonsState = defaultAddonsState();
  if (options.poetryEnabled === false) addonsState.poetry = { enabled: false };
  const addonList = toAddonStatusList(addonsState);

  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      getAllBooks: async () => [],
      getAllNotes: async () => [],
      addons: {
        list: async () => addonList,
        setEnabled: async () => addonList,
        onChanged: () => () => {},
      },
      quran: {
        readerCatalog: async () => ({ ok: true, data: { sources: [{ id: 's1' }] } }),
      },
      sunnah: {
        catalog: async () => ({ ok: true, data: { hadithCount: 10 } }),
      },
      poetry: {
        status: options.poetryStatus,
      },
    },
  });

  let workspace!: ReturnType<typeof useWorkspace>;
  function Harness() {
    workspace = useWorkspace();
    return createElement(PackStatus);
  }
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => {
      root.render(createElement(WorkspaceProvider, null, createElement(AddonsProvider, null, createElement(Harness))));
    });
    if (lang === 'en') await act(async () => workspace.toggleLanguage());
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    await run(window.document as unknown as Document);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

function poetryRowStatus(document: Document): string {
  const rows = [...document.querySelectorAll('[data-pack-status] dl > div')];
  return rows[2]?.querySelector('dd')?.textContent?.trim() ?? '';
}

for (const lang of ['en', 'ar'] as const) {
  test(`KEY-942: PackStatus shows poetry as available when bundled with the app (not yet unpacked) in ${lang}`, async () => {
    await renderPackStatus(lang, {
      poetryStatus: async () => ({ ok: true, data: { phase: 'idle', downloaded: 0, total: null, imported: 0, bundled: true } }),
    }, async document => {
      assert.equal(poetryRowStatus(document), translations[lang].firstRunPresent);
    });
  });

  test(`KEY-942: PackStatus shows poetry as available when unpacked (phase ready) in ${lang}`, async () => {
    await renderPackStatus(lang, {
      poetryStatus: async () => ({ ok: true, data: { phase: 'ready', downloaded: 0, total: null, imported: 0 } }),
    }, async document => {
      assert.equal(poetryRowStatus(document), translations[lang].firstRunPresent);
    });
  });

  test(`KEY-942: PackStatus shows poetry as not installed when neither unpacked nor bundled in ${lang}`, async () => {
    await renderPackStatus(lang, {
      poetryStatus: async () => ({ ok: true, data: { phase: 'idle', downloaded: 0, total: null, imported: 0 } }),
    }, async document => {
      assert.equal(poetryRowStatus(document), translations[lang].firstRunMissing);
    });
  });

  test(`KEY-942: PackStatus shows poetry as Off when the add-on is switched off in ${lang}`, async () => {
    let called = false;
    await renderPackStatus(lang, {
      poetryEnabled: false,
      poetryStatus: async () => {
        called = true;
        return { ok: true, data: { phase: 'ready', downloaded: 0, total: null, imported: 0 } };
      },
    }, async document => {
      assert.equal(called, false, 'should not query poetry.status() when add-on is switched off');
      assert.equal(poetryRowStatus(document), translations[lang].addonStateOff);
    });
  });
}

test('KEY-942: PoetryProvisioner.getStatus() detects a partition added or removed on disk after startup', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baglib-key942-'));
  const profile = path.join(dir, 'profile');
  fs.mkdirSync(path.join(profile, 'partitions'), { recursive: true });
  try {
    const provisioner = new PoetryProvisioner(dir, profile);
    assert.equal(provisioner.getStatus().phase, 'idle');
    const dbFile = path.join(profile, 'partitions', 'bayan_poetry.sqlite');
    fs.writeFileSync(dbFile, 'stub');
    assert.equal(provisioner.getStatus().phase, 'ready');
    fs.rmSync(dbFile);
    assert.equal(provisioner.getStatus().phase, 'idle');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
