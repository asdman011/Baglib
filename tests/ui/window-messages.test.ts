// KEY-909: the catalogues window says in plain words what went wrong, "Explain it back" tells a busy service from a
// second question, and the lines and messages of these windows can be seen in the light theme too.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { opdsErrorKey } from '../../src/shared/opds-errors';
import { ERROR_KEYS } from '../../src/renderer/components/ai/ExplainBackModal';
import { isUnreachable } from '../../src/shared/errors';
import { translations } from '../../src/renderer/translations';

const read = (file: string) => fs.readFileSync(`src/renderer/components/${file}`, 'utf8');

describe('messages of the windows', () => {
  it('the catalogues window names the cause, not the technical message', () => {
    const remote = (reason: string) => `Error invoking remote method 'opds:browse-catalog': ${reason}`;
    assert.equal(opdsErrorKey(remote('TypeError: fetch failed'), 'catalogue'), 'opdsErrorUnreachable');
    assert.equal(opdsErrorKey('fetch failed', 'download'), 'opdsErrorUnreachable');
    assert.equal(opdsErrorKey(remote('Error: OPDS request failed: 401 Unauthorized'), 'catalogue'), 'opdsErrorSignIn');
    assert.equal(opdsErrorKey('Download failed: 403 Forbidden', 'download'), 'opdsErrorSignIn');
    assert.equal(opdsErrorKey(remote('Error: OPDS request failed: 500 Server Error'), 'catalogue'), 'opdsErrorCatalogue');
    assert.equal(opdsErrorKey('Download failed: 404 Not Found', 'download'), 'opdsErrorDownload');
    assert.equal(opdsErrorKey('listen EADDRINUSE: address already in use 0.0.0.0:8085', 'server'), 'opdsErrorPort');
    assert.equal(opdsErrorKey('anything else', 'server'), 'opdsErrorServer');
    assert.doesNotMatch(read('opds/OPDSHubModal.tsx'), /text: (?:msg|result)/, 'no raw message on the screen');
  });

  it('the clipper tells a page that cannot be reached from its other failures', () => {
    for (const reason of ['fetch failed', 'getaddrinfo ENOTFOUND example.com', 'net::ERR_INTERNET_DISCONNECTED']) assert.equal(isUnreachable(reason), true, reason);
    for (const reason of ['engine-missing', 'Article not found', 'HTTP 404']) assert.equal(isUnreachable(reason), false, reason);
    assert.doesNotMatch(read('clipper/WebClipperModal.tsx'), /text: (?:msg|res)/);
  });

  it('"Explain it back" says that the service is busy, and keeps the other text for a second question', () => {
    assert.equal(ERROR_KEYS['provider-busy'], 'aiErrorBusy');
    assert.equal(ERROR_KEYS.busy, 'assistantErrorBusy');
    for (const lang of ['en', 'ar'] as const) assert.notEqual(translations[lang].aiErrorBusy, translations[lang].assistantErrorBusy);
  });

  it('lines, fills and messages use the colours of the theme, which change with it', () => {
    for (const file of ['opds/OPDSHubModal.tsx', 'clipper/WebClipperModal.tsx']) {
      assert.doesNotMatch(read(file), /(?:border|bg)-white\/|text-(?:emerald|rose)-\d/, file);
    }
    assert.doesNotMatch(read('library/StorageManagerModal.tsx'), /text-(?:emerald|rose|amber|orange|purple)-\d+\/\d/);
  });
});
