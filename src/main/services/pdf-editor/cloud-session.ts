import type { CloudSlot, CloudTokens, CloudVault } from './cloud-vault';
import { cloudOAuth, oauthProvider, type OAuthCode } from './cloud-oauth';

type Json = Record<string, unknown>;

export async function boundedBody(response: Response, limit: number): Promise<Buffer> {
  if (Number(response.headers.get('content-length')) > limit) { await response.body?.cancel(); throw new Error('too-large'); }
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Buffer[] = []; let size = 0;
  try {
    for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.byteLength; if (size > limit) throw new Error('too-large'); chunks.push(Buffer.from(value)); }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size);
}

/** The provider refused a token request. The provider's own text and the request never leave this module. */
export class CloudSignInError extends Error {
  constructor(readonly reason: 'expired' | 'client-secret' | 'rejected') { super('login-failed'); }
}

/** Token exchange and renewal, shared by the PDF cloud tools and the backups. Tokens stay in the vault. */
export class CloudSession {
  private refreshing = new Map<CloudSlot, Promise<CloudTokens>>();
  constructor(private vault: CloudVault, private request: typeof fetch = fetch) {}

  private async tokenRequest(slot: CloudSlot, fields: Record<string, string>, signal?: AbortSignal): Promise<Json> {
    const config = this.vault.read(slot).config;
    const url = cloudOAuth[oauthProvider(slot)].token.replace('/common/', `/${config.tenant || 'common'}/`);
    const body = new URLSearchParams({ client_id: config.clientId, ...(config.clientSecret ? { client_secret: config.clientSecret } : {}), ...fields });
    const response = await this.request(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000) });
    if (!response.ok) {
      const text = (await boundedBody(response, 64 * 1024).catch(() => Buffer.alloc(0))).toString('utf8');
      if (response.status >= 500 || response.status === 429) throw new Error('network');
      let problem: Json = {};
      try { problem = JSON.parse(text) as Json; } catch { /* not JSON: an unexplained refusal */ }
      const code = String(problem?.error || '');
      throw new CloudSignInError(code === 'invalid_grant' ? 'expired'
        : code === 'invalid_client' || /client_secret/iu.test(String(problem?.error_description || '')) ? 'client-secret' : 'rejected');
    }
    return JSON.parse((await boundedBody(response, 256 * 1024)).toString('utf8')) as Json;
  }
  private tokens(value: Json, previous?: CloudTokens): CloudTokens {
    if (typeof value.access_token !== 'string' || value.access_token.length > 32000 || value.token_type && String(value.token_type).toLowerCase() !== 'bearer') throw new Error('login-failed');
    if (value.refresh_token !== undefined && (typeof value.refresh_token !== 'string' || value.refresh_token.length > 32000)) throw new Error('login-failed');
    const seconds = Number(value.expires_in);
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 86400) throw new Error('login-failed');
    return { access: value.access_token, refresh: value.refresh_token as string | undefined || previous?.refresh, expires: Date.now() + seconds * 1000 };
  }
  /** `requiredScope`: refuse a sign-in on which the user did not grant it. */
  async exchange(slot: CloudSlot, login: OAuthCode, signal: AbortSignal, requiredScope?: string): Promise<void> {
    const account = this.vault.read(slot);
    const value = await this.tokenRequest(slot, { grant_type: 'authorization_code', code: login.code, redirect_uri: login.redirectUri, code_verifier: login.verifier }, signal);
    if (signal.aborted) throw new Error('login-cancelled');
    // Microsoft may leave out the address before a permission's name.
    if (requiredScope && !String(value.scope ?? '').split(' ').some(scope => scope === requiredScope || scope.endsWith(`/${requiredScope}`))) throw new Error('permission-denied');
    this.vault.write(slot, { config: account.config, tokens: this.tokens(value) });
  }
  async access(slot: CloudSlot, renew = false): Promise<string> {
    const account = this.vault.read(slot);
    if (!account.tokens) throw new Error('not-connected');
    if (!renew && account.tokens.expires > Date.now() + 60_000) return account.tokens.access;
    if (!account.tokens.refresh) throw new Error('not-connected');
    let pending = this.refreshing.get(slot);
    if (!pending) {
      pending = (async () => {
        const data = await this.tokenRequest(slot, { grant_type: 'refresh_token', refresh_token: account.tokens!.refresh! });
        const latest = this.vault.read(slot);
        if (latest.config.clientId !== account.config.clientId || latest.tokens?.refresh !== account.tokens!.refresh) throw new Error('not-connected');
        const tokens = this.tokens(data, account.tokens); this.vault.write(slot, { config: account.config, tokens }); return tokens;
      })().finally(() => this.refreshing.delete(slot));
      this.refreshing.set(slot, pending);
    }
    return (await pending).access;
  }
}
