/**
 * KEY-937 unit tests:
 * - Online search providers report network/quota failures instead of silent empty lists.
 * - SearchOrchestratorService marks timed-out providers as failed (and parent-aborted as cancelled).
 * - SearchHubModal classifies all-failed vs partial-failed vs answered states accurately and opens
 *   book details in handleViewLocal(workId).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { OpenLibrarySearchProvider } from '../../src/main/services/search/providers/open-library-search.provider';
import { GoogleBooksSearchProvider } from '../../src/main/services/search/providers/google-books-search.provider';
import { InternetArchiveSearchProvider } from '../../src/main/services/search/providers/internet-archive-search.provider';
import { GutenbergSearchProvider } from '../../src/main/services/search/providers/gutenberg-search.provider';
import { SearchOrchestratorService } from '../../src/main/services/search/search-orchestrator.service';
import { HttpClient, openLibraryClient, googleBooksClient, internetArchiveClient } from '../../src/main/services/metadata/http-client';
import { QuotaTracker } from '../../src/main/services/metadata/quotaTracker';
import { summarizeProviderStatuses } from '../../src/renderer/components/search/SearchHubModal';
import { translations } from '../../src/renderer/translations';
import type { ISearchProvider } from '../../src/shared/types/search';

describe('KEY-937: Search provider failure reporting & SearchHubModal states', () => {
  it('all online providers throw on network errors so orchestrator records status=failed instead of empty success', async () => {
    const netError = new Error('getaddrinfo ENOTFOUND offline.invalid');

    const origOl = openLibraryClient.getJson;
    const origGb = googleBooksClient.getJson;
    const origIa = internetArchiveClient.getJson;
    try {
      openLibraryClient.getJson = async () => { throw netError; };
      googleBooksClient.getJson = async () => { throw netError; };
      internetArchiveClient.getJson = async () => { throw netError; };

      const failingGutenbergClient = {
        getJson: async () => { throw netError; },
      } as unknown as HttpClient;

      const memDb = new Database(':memory:');
      const quota = new QuotaTracker(memDb);

      const orchestrator = new SearchOrchestratorService(() => []);
      orchestrator.registerProvider(new OpenLibrarySearchProvider());
      orchestrator.registerProvider(new GoogleBooksSearchProvider(quota));
      orchestrator.registerProvider(new InternetArchiveSearchProvider());
      orchestrator.registerProvider(new GutenbergSearchProvider(failingGutenbergClient));

      const res = await orchestrator.search({ query: 'Ibn Khaldun', scope: 'online' });
      assert.equal(res.results.length, 0);
      for (const id of ['openlibrary', 'googlebooks', 'internetarchive', 'gutenberg'] as const) {
        assert.equal(res.providerStatuses[id]?.status, 'failed', `${id} must report failed when offline`);
      }

      const outcome = summarizeProviderStatuses(res.providerStatuses);
      assert.equal(outcome.allFailed, true);
      assert.equal(outcome.someFailed, false);
      assert.equal(outcome.showNoResults, false);
      assert.equal(outcome.failedIds.length, 4);

      memDb.close();
    } finally {
      openLibraryClient.getJson = origOl;
      googleBooksClient.getJson = origGb;
      internetArchiveClient.getJson = origIa;
    }
  });

  it('orchestrator records timed-out providers as failed and user-cancelled searches as cancelled', async () => {
    const slowProvider: ISearchProvider = {
      id: 'openlibrary',
      name: 'Open Library',
      nameAr: 'المكتبة المفتوحة',
      description: '',
      descriptionAr: '',
      icon: 'globe',
      supportsDownload: false,
      supportsFullText: false,
      isEnabled: () => true,
      setEnabled: () => {},
      search: async (_q, signal) => {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 200);
          signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
        });
        return [];
      },
    };

    const orchestrator = new SearchOrchestratorService(() => []);
    orchestrator.registerProvider(slowProvider);

    // Timeout -> failed
    const timedOutRes = await orchestrator.search({ query: 'timeout-test', scope: 'online' }, { timeoutMs: 25 });
    assert.equal(timedOutRes.providerStatuses['openlibrary']?.status, 'failed');

    // Explicit parent cancellation -> cancelled
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 15);
    const cancelledRes = await orchestrator.search(
      { query: 'cancel-test', scope: 'online' },
      { timeoutMs: 500, signal: controller.signal }
    );
    assert.equal(cancelledRes.providerStatuses['openlibrary']?.status, 'cancelled');
  });

  it('summarizeProviderStatuses distinguishes all-failed, partial-failed, and answered-empty', () => {
    const allFailed = summarizeProviderStatuses({
      openlibrary: { status: 'failed', count: 0 },
      googlebooks: { status: 'failed', count: 0 },
    });
    assert.equal(allFailed.allFailed, true);
    assert.equal(allFailed.someFailed, false);
    assert.equal(allFailed.showNoResults, false);

    const partial = summarizeProviderStatuses({
      local: { status: 'completed', count: 2 },
      openlibrary: { status: 'failed', count: 0 },
      gutenberg: { status: 'failed', count: 0 },
    });
    assert.equal(partial.allFailed, false);
    assert.equal(partial.someFailed, true);
    assert.equal(partial.showNoResults, true);
    assert.deepEqual(partial.failedIds, ['openlibrary', 'gutenberg']);

    const emptyAnswered = summarizeProviderStatuses({
      openlibrary: { status: 'completed', count: 0 },
      googlebooks: { status: 'completed', count: 0 },
    });
    assert.equal(emptyAnswered.allFailed, false);
    assert.equal(emptyAnswered.someFailed, false);
    assert.equal(emptyAnswered.showNoResults, true);

    const requestErr = summarizeProviderStatuses({}, true);
    assert.equal(requestErr.allFailed, true);
    assert.equal(requestErr.showNoResults, false);
  });

  it('SearchHubModal wires failure states, bilingual strings, and book details sheet in handleViewLocal', () => {
    assert.equal(translations.en.searchSourcesUnreachable, 'The sources could not be reached. Check the internet connection.');
    assert.ok(translations.ar.searchSourcesUnreachable.length > 0);
    assert.ok(translations.en.searchSomeSourcesFailed.includes('{sources}'));
    assert.ok(translations.ar.searchSomeSourcesFailed.includes('{sources}'));
    assert.equal(translations.en.searchRetry, 'Try again');
    assert.ok(translations.ar.searchRetry.length > 0);
    assert.ok(translations.en.providerUnpaywall.length > 0);
    assert.ok(translations.ar.providerUnpaywall.length > 0);

    const src = fs.readFileSync(path.resolve('src/renderer/components/search/SearchHubModal.tsx'), 'utf8');
    assert.ok(src.includes('data-search-all-failed'), 'renders all-failed unreachable state');
    assert.ok(src.includes('data-search-partial-failure'), 'renders partial-failure one-line banner');
    assert.ok(src.includes('LazyBookDetailModal'), 'opens BookDetailModal for handleViewLocal');
    assert.ok(src.includes('setDetailBook(target)'), 'handleViewLocal sets the target work for BookDetailModal');
    assert.ok(src.includes('setProviderStatuses(res.providerStatuses)'), 'stores final providerStatuses from search response');
  });
});
