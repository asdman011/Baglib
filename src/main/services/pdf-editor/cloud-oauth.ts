import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { CloudSlot } from './cloud-vault';
import { translations } from '../../../renderer/translations';

export type OAuthProvider = 'google' | 'microsoft' | 'dropbox';
export const cloudOAuth = {
  google: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'https://www.googleapis.com/auth/drive' },
  microsoft: { authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', scope: 'offline_access https://graph.microsoft.com/Files.ReadWrite' },
  dropbox: { authorize: 'https://www.dropbox.com/oauth2/authorize', token: 'https://api.dropboxapi.com/oauth2/token', scope: 'account_info.read files.metadata.read files.content.read files.content.write' },
};
export function oauthProvider(slot: CloudSlot): OAuthProvider {
  const provider = slot.replace(/-backup$/u, '');
  if (provider !== 'google' && provider !== 'microsoft' && provider !== 'dropbox') throw new Error('invalid-request');
  return provider;
}
export interface OAuthCode { code: string; verifier: string; redirectUri: string }
export function pkce(verifier: string): string { return createHash('sha256').update(verifier).digest('base64url'); }

/** Where the browser returns to. `port` 0 takes a free one; a fixed port is for providers that compare the whole address. */
export interface LoginOptions { scope?: string; redirect?: { host: '127.0.0.1' | 'localhost'; port: number } }

export function loginReturnPage(language: 'ar' | 'en', done: boolean): string {
  const text = translations[language], escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  return `<!doctype html><html lang="${language}" dir="${language === 'ar' ? 'rtl' : 'ltr'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>BagLib</title>`
    + '<style>body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;font:18px/1.9 system-ui,sans-serif;padding:24px;box-sizing:border-box;color-scheme:light dark}h1{font-size:24px;margin:0 0 8px}p{margin:0}</style>'
    + `<h1>${escape(done ? text.signInReturnDone : text.signInReturnCancelled)}</h1><p>${escape(text.pdfCloudLoginReturn)}</p></html>`;
}

/** Only an explicit Connect action calls this function. No embedded browser or credentials. */
export async function nativeCloudLogin(provider: OAuthProvider, clientId: string, tenant: string, language: 'ar' | 'en', openBrowser: (url: string) => Promise<void>, signal: AbortSignal, options: LoginOptions = {}): Promise<OAuthCode> {
  const verifier = randomBytes(48).toString('base64url'), state = randomBytes(32).toString('base64url');
  const callbackPath = '/baglib-oauth';
  // Entra only documents variable-port matching for the literal localhost host.
  // The PDF tools use a registered, fixed 127.0.0.1 URI instead of relying on that exception.
  const redirect = options.redirect ?? { host: '127.0.0.1' as const, port: provider === 'microsoft' ? 43819 : 0 };
  let redirectUri = '';
  return new Promise<OAuthCode>((resolve, reject) => {
    let settled = false;
    const finish = (error?: string, code?: string) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal.removeEventListener('abort', abort); server.close(); server.closeAllConnections();
      if (error) reject(new Error(error)); else resolve({ code: code!, verifier, redirectUri });
    };
    const server = createServer((request, response) => {
      response.setHeader('Cache-Control', 'no-store'); response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
      if (request.method !== 'GET' || (request.url?.length || 0) > 8192 || request.headers.host !== new URL(redirectUri).host) { response.writeHead(400).end(); return; }
      const url = new URL(request.url!, redirectUri);
      const returnedState = url.searchParams.get('state') || '';
      const validState = Buffer.byteLength(returnedState) === Buffer.byteLength(state) && timingSafeEqual(Buffer.from(returnedState), Buffer.from(state));
      if (url.pathname !== callbackPath || !validState || url.searchParams.getAll('state').length !== 1) { response.writeHead(400).end(); return; }
      const code = url.searchParams.get('code');
      const accepted = !!code && code.length < 4096 && url.searchParams.getAll('code').length === 1 && !url.searchParams.has('error');
      response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.setHeader('Connection', 'close');
      // access_denied: the user pressed Cancel on the provider's page. The page is sent whole before the listener closes.
      const end = () => finish(accepted ? undefined : url.searchParams.get('error') === 'access_denied' ? 'login-cancelled' : 'login-failed', accepted ? code! : undefined);
      response.once('close', end);
      response.end(loginReturnPage(language, accepted));
    });
    const abort = () => finish('login-cancelled');
    const timer = setTimeout(() => finish('login-timeout'), 5 * 60_000);
    signal.addEventListener('abort', abort, { once: true });
    server.once('error', () => finish('login-failed'));
    server.listen(redirect.port, '127.0.0.1', () => {
      if (signal.aborted) { abort(); return; }
      const address = server.address();
      if (!address || typeof address === 'string') { finish('login-failed'); return; }
      redirectUri = `http://${redirect.host}:${address.port}${callbackPath}`;
      const url = new URL(provider === 'microsoft' ? cloudOAuth.microsoft.authorize.replace('/common/', `/${tenant}/`) : cloudOAuth[provider].authorize);
      for (const [key, value] of Object.entries({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: options.scope ?? cloudOAuth[provider].scope, state, code_challenge: pkce(verifier), code_challenge_method: 'S256' })) url.searchParams.set(key, value);
      if (provider === 'google') { url.searchParams.set('access_type', 'offline'); url.searchParams.set('prompt', 'consent'); }
      else if (provider === 'microsoft') url.searchParams.set('response_mode', 'query');
      else url.searchParams.set('token_access_type', 'offline');
      void openBrowser(url.href).catch(() => finish('login-failed'));
    });
  });
}
