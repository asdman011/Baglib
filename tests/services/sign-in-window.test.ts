import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openSignInWindow, signInAddress, startPage, type SignInBrowser } from '../../src/main/services/sign-in-window';

const PAGE = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x&state=</script>';
function browser(program: string | null, starts = true) {
  const started: { file: string; args: string[] }[] = [], tabs: string[] = [];
  const value: SignInBrowser = { defaultBrowser: async () => { if (program === 'throws') throw new Error('unknown'); return program; }, start: async (file, args) => { started.push({ file, args }); return starts; }, openTab: async url => { tabs.push(url); } };
  return { value, started, tabs };
}

test('a Chromium default browser gets a small window through a page of ours; nothing else does', async () => {
  for (const program of ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'D:\\b\\Brave.exe']) {
    const { value, started, tabs } = browser(program);
    assert.equal(await openSignInWindow(PAGE, value), 'window');
    assert.deepEqual(tabs, []);
    const [{ file, args }] = started;
    assert.equal(file, program);
    assert.equal(args.length, 2);
    assert.match(args[0], /^--app=http:\/\/127\.0\.0\.1:\d+\/[\w-]{32}$/u);
    assert.match(args[1], /^--window-size=\d+,\d+$/u);
    assert.ok(!args.join(' ').includes('client_id'), 'the sign-in address is not on the command line');
    const address = args[0].slice('--app='.length), answer = await fetch(address), html = await answer.text();
    assert.ok(html.includes('resizeTo(') && html.includes('location.replace("https://accounts.google.com/'));
    assert.equal(html.match(/<\/script>/gu)?.length, 1, 'the address cannot end the script');
    const nonce = /nonce-([^']+)'/u.exec(answer.headers.get('content-security-policy')!)![1];
    assert.ok(html.includes(`nonce="${nonce}"`));
    assert.equal((await fetch(new URL('/other', address))).status, 404);
  }
  for (const program of [null, 'throws', 'C:\\Program Files\\Mozilla Firefox\\firefox.exe', 'msedge.exe', 'C:\\x\\msedge.exe.bat', 'C:\\x\\cmd.exe']) {
    const { value, started, tabs } = browser(program);
    assert.equal(await openSignInWindow(PAGE, value), 'tab');
    assert.deepEqual([started.length, tabs.length], [0, 1]);
  }
  const failing = browser('C:\\x\\chrome.exe', false);
  assert.equal(await openSignInWindow(PAGE, failing.value), 'tab');
  assert.equal(failing.tabs.length, 1);
});

test('only the providers\' own https pages are opened', async () => {
  for (const url of ['https://accounts.google.com/a', 'https://login.microsoftonline.com/common/x', 'https://www.dropbox.com/oauth2/authorize']) assert.ok(signInAddress(url));
  assert.ok(signInAddress('https://cloud.example:8443/login', 'cloud.example:8443'));
  for (const url of ['http://accounts.google.com/', 'https://accounts.google.com.evil.example/', 'https://u:p@accounts.google.com/', 'https://cloud.example/login', 'file:///c:/x', 'javascript:1', 'not an address']) {
    const { value, started, tabs } = browser('C:\\x\\chrome.exe');
    await assert.rejects(openSignInWindow(url, value));
    assert.deepEqual([started.length, tabs.length], [0, 0], url);
  }
  const page = await startPage('https://accounts.google.com/');
  page.close();
  await assert.rejects(fetch(page.address));
});
