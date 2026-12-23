// Records the real packaged app for a demo video: drives it over the DevTools protocol with real mouse and keyboard
// events, draws a visible cursor and highlight boxes in the page, and saves the screen as timed frames.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
export const VIEW = { width: 1600, height: 824, scale: 1.2 }; // 1920 x 988; the caption strip takes the other 92 px

export function launch(exe, profile, port) {
  fs.mkdirSync(profile, { recursive: true });
  const env = { ...process.env, BAGLIB_REGISTER_PROTOCOL: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  return spawn(exe, [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--window-position=-4000,0', '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'], { env, stdio: 'ignore', detached: true });
}

export const targets = async port => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(t => t.type === 'page' || t.type === 'webview');

// Runs in the page: cursor, click ripple and highlight boxes, kept above dialogs through the top layer.
const OVERLAY = `(() => {
  if (window.top !== window || window.__demo) return;
  const start = () => {
    if (!document.documentElement || window.__demo) return;
    const host = document.createElement('div');
    host.setAttribute('popover', 'manual'); host.setAttribute('aria-hidden', 'true'); host.id = 'demo-overlay';
    host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;pointer-events:none;overflow:hidden;z-index:2147483647;display:block';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>#c{position:absolute;left:0;top:0;width:30px;height:38px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.55));transform:translate(800px,420px)}.r{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:3px solid #ffd54a;background:rgba(255,213,74,.35);animation:r .55s ease-out forwards}@keyframes r{from{transform:scale(.25);opacity:1}to{transform:scale(1.25);opacity:0}}.k{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:linear-gradient(135deg,#0e161b,#173026);color:#fff;font-family:"Segoe UI",Tahoma,sans-serif;transition:opacity .4s;animation:b .3s ease-out;text-align:center}.k h1{margin:0;font-size:64px;font-weight:800}.k p{margin:0;max-width:1000px;font-size:27px;line-height:1.5;color:#cfe3d8}.b{position:absolute;box-sizing:border-box;border:3px solid #ffd54a;border-radius:12px;box-shadow:0 0 0 4000px rgba(0,0,0,.22),0 0 22px rgba(255,213,74,.65);animation:b .3s ease-out}.t{position:absolute;box-sizing:border-box;max-width:380px;padding:9px 13px;border-radius:10px;background:#ffd54a;color:#14181b;font:600 16px/1.35 "Segoe UI",Tahoma,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.45);animation:b .3s ease-out}.t b{display:block;font-size:17px;font-weight:800}@keyframes b{from{opacity:0;transform:scale(1.05)}to{opacity:1;transform:none}}</style><div id=l></div><svg id=c viewBox="0 0 24 30"><path d="M2 1 L2 23 L7.6 18 L11.2 26.6 L15 25 L11.4 16.6 L19 16.2 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const c = root.getElementById('c'), l = root.getElementById('l');
    const top = () => { try { if (host.matches(':popover-open')) host.hidePopover(); host.showPopover(); } catch {} };
    const attach = () => { if (!host.isConnected) (document.body || document.documentElement).append(host); top(); };
    window.__demo = {
      attach,
      move(x, y) { window.__demoXY = [x, y]; if (!host.isConnected) attach(); c.style.transform = 'translate(' + (x - 2) + 'px,' + (y - 1) + 'px)'; },
      ripple(x, y) { const e = document.createElement('div'); e.className = 'r'; e.style.left = x + 'px'; e.style.top = y + 'px'; l.append(e); setTimeout(() => e.remove(), 600); },
      box(r, title, text) { attach(); l.querySelectorAll('.b,.t').forEach(e => e.remove()); if (!r) return; const e = document.createElement('div'); e.className = 'b'; Object.assign(e.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' }); l.append(e);
        if (!title) return;
        // The label sits beside the box, on the first side with room: below, above, right, left, else inside.
        const t = document.createElement('div'); t.className = 't'; t.dir = 'auto';
        const b = document.createElement('b'); b.textContent = title; t.append(b); if (text) t.append(text); l.append(t);
        const w = t.offsetWidth, h = t.offsetHeight, W = innerWidth, H = innerHeight, g = 12;
        const cx = Math.max(8, Math.min(W - w - 8, r.x + r.w / 2 - w / 2)), cy = Math.max(8, Math.min(H - h - 8, r.y + r.h / 2 - h / 2));
        const spot = r.y + r.h + g + h < H ? [cx, r.y + r.h + g] : r.y - g - h > 0 ? [cx, r.y - g - h] : r.x + r.w + g + w < W ? [r.x + r.w + g, cy] : r.x - g - w > 0 ? [r.x - g - w, cy] : [cx, r.y + r.h - h - 14];
        t.style.left = spot[0] + 'px'; t.style.top = spot[1] + 'px';
      },
    };
    window.__demo.card = (title, text) => { attach(); l.querySelectorAll('.k').forEach(e => { e.style.opacity = 0; setTimeout(() => e.remove(), 400); }); if (!title) return; const e = document.createElement('div'); e.className = 'k'; const h = document.createElement('h1'), p = document.createElement('p'); h.textContent = title; p.textContent = text || ''; e.append(h, p); l.append(e); };
    // A picture of an embedded web page, which the screen recording cannot see by itself.
    window.__demo.picture = (r, src) => { attach(); l.parentNode.querySelectorAll('.p').forEach(e => e.remove()); if (!r) return; const e = document.createElement('img'); e.className = 'p'; e.src = src; Object.assign(e.style, { position: 'absolute', left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' }); l.parentNode.insertBefore(e, l); };
    attach();
    addEventListener('mousemove', e => { if (e.isTrusted) window.__demo.move(e.clientX, e.clientY); }, true);
    addEventListener('mousedown', e => { if (e.isTrusted) window.__demo.ripple(e.clientX, e.clientY); }, true);
    // A dialog that opens later would cover the cursor; go back on top whenever the page's top layer changes.
    addEventListener('toggle', e => { if (e.target !== host) top(); }, true);
    new MutationObserver(list => { if (!host.isConnected) attach(); else if (list.some(m => [...m.addedNodes].some(n => n.nodeType === 1 && (n.matches('dialog,[role=dialog],[popover]') || n.querySelector('dialog,[role=dialog],[popover]'))))) top(); }).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.body) start(); else addEventListener('DOMContentLoaded', start);
})()`;

// Finds a visible element. Query forms: a CSS selector, "text=Label" (exact), "~Label" (contains), "css >> text=..".
const FIND = `(q => {
  const seen = e => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none' && !e.closest('#demo-overlay'); };
  const name = e => (e.getAttribute('aria-label') || e.getAttribute('title') || '').trim();
  const text = e => (e.textContent || e.value || '').replace(/\\s+/g, ' ').trim();
  let scope = [document], parts = q.split(' >> ');
  for (const part of parts) {
    const next = [];
    for (const s of scope) {
      const m = /^(text=|~)(.*)$/s.exec(part);
      if (!m) { next.push(...s.querySelectorAll(part)); continue; }
      const want = m[2].toLowerCase(), hit = v => m[1] === '~' ? v.toLowerCase().includes(want) : v.toLowerCase() === want;
      const all = [...(s === document ? [] : [s]), ...s.querySelectorAll('button,a,[role=button],[role=tab],[role=menuitem],[role=menuitemradio],[role=option],[role=switch],[role=radio],label,summary,input,select,textarea,h1,h2,h3,h4,p,li,span,div')].filter(seen);
      const found = all.filter(e => hit(name(e)) || hit(text(e)) || hit(e.getAttribute('placeholder') || ''));
      found.sort((a, b) => text(a).length - text(b).length || a.querySelectorAll('*').length - b.querySelectorAll('*').length);
      const action = found.find(e => e.matches('button,a,[role],input,select,textarea,label,summary'));
      if (action && (m[1] !== '~' || text(action).length < want.length + 60)) next.push(action);
      next.push(...found);
    }
    scope = next.filter(e => e === document || seen(e));
  }
  return scope;
})`;

export async function connect(port, match = t => t.url.startsWith('app://'), tries = 240) {
  let target;
  for (let i = 0; i < tries && !target; i++) { try { target = (await targets(port)).find(match); } catch {} if (!target) await pause(500); }
  if (!target) throw new Error('no page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const waiting = new Map();
  const page = { target, errors: [], x: 800, y: 420, onFrame: null };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; const t = setTimeout(() => { waiting.delete(n); reject(new Error(`no answer: ${method}`)); }, 60000); waiting.set(n, m => { clearTimeout(t); resolve(m); }); ws.send(JSON.stringify({ id: n, method, params })); });
  ws.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); return; }
    if (m.method === 'Page.screencastFrame') { ws.send(JSON.stringify({ id: ++id, method: 'Page.screencastFrameAck', params: { sessionId: m.params.sessionId } })); page.onFrame?.(m.params); }
    if (m.method === 'Runtime.exceptionThrown') page.errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 300) || m.params.exceptionDetails.text);
  };
  const evaluate = async expression => {
    const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (reply.result?.exceptionDetails) throw new Error(`${reply.result.exceptionDetails.exception?.description?.slice(0, 200) || reply.result.exceptionDetails.text}: ${expression.slice(-160)}`);
    return reply.result?.result?.value;
  };
  Object.assign(page, { send, evaluate, close: () => ws.close() });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: OVERLAY });
  page.size = () => send('Emulation.setDeviceMetricsOverride', { width: VIEW.width, height: VIEW.height, deviceScaleFactor: VIEW.scale, mobile: false });
  await page.size();
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await evaluate(OVERLAY);

  page.until = async (expression, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await evaluate(expression)) return true; } catch {} await pause(200); } return false; };
  page.rect = async (q, nth = 0, scroll = true) => evaluate(`(async () => { const e = ${FIND}(${JSON.stringify(q)})[${nth}]; if (!e) return null; let r = e.getBoundingClientRect(); if (${scroll} && (r.top < 50 || r.bottom > innerHeight - 10) && r.height < innerHeight - 80) { e.scrollIntoView({ block: 'center', behavior: 'smooth' }); await new Promise(f => setTimeout(f, 700)); r = e.getBoundingClientRect(); } return { x: r.x, y: r.y, w: r.width, h: r.height, tag: e.tagName, text: (e.textContent || '').slice(0, 60) }; })()`);
  page.has = async (q, ms = 0) => { const end = Date.now() + ms; do { if (await page.rect(q, 0, false).catch(() => null)) return true; await pause(200); } while (Date.now() < end); return false; };
  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...extra });
  page.moveTo = async (x, y, { held = false } = {}) => {
    const x0 = page.x, y0 = page.y, distance = Math.hypot(x - x0, y - y0);
    const ms = Math.min(950, 260 + distance * 0.75), began = Date.now();
    const bend = Math.min(40, distance * 0.08);
    for (;;) {
      const t = Math.min(1, (Date.now() - began) / ms), e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      await mouse('mouseMoved', x0 + (x - x0) * e, y0 + (y - y0) * e - Math.sin(Math.PI * e) * bend, held ? { button: 'left', buttons: 1 } : {});
      // The page hears no mouse moves over an embedded frame, so place the drawn cursor directly too.
      await evaluate(`window.__demo?.move(${x0 + (x - x0) * e}, ${y0 + (y - y0) * e - Math.sin(Math.PI * e) * bend})`).catch(() => {});
      if (t >= 1) break;
      await pause(12);
    }
    page.x = x; page.y = y;
  };
  const visible = r => ({ x: Math.max(4, Math.min(VIEW.width - 4, r.x + r.w / 2)), y: Math.max(4, Math.min(VIEW.height - 4, r.y + Math.min(r.h / 2, 300))) });
  page.hover = async (q, { nth = 0, ms = 700 } = {}) => { const r = await page.rect(q, nth); if (!r) throw new Error(`not found: ${q}`); const p = visible(r); await page.moveTo(p.x, p.y); await pause(ms); return r; };
  page.clickAt = async (x, y, count = 1) => { await page.moveTo(x, y); await pause(180); for (let c = 1; c <= count; c++) { await mouse('mousePressed', x, y, { button: 'left', clickCount: c, buttons: 1 }); await pause(70); await mouse('mouseReleased', x, y, { button: 'left', clickCount: c }); } };
  page.click = async (q, { nth = 0, after = 900 } = {}) => { const r = await page.hover(q, { nth, ms: 280 }); const again = await page.rect(q, nth, false) || r; const p = visible(again);
    const reach = await evaluate(`(() => { const e = ${FIND}(${JSON.stringify(q)})[${nth}], h = document.elementFromPoint(${p.x}, ${p.y}); return !e || !h || e.contains(h) || h.contains(e) ? '' : h.tagName + ' ' + (h.getAttribute('aria-label') || h.textContent || '').slice(0, 40); })()`);
    if (reach) throw new Error(`covered: ${q} by ${reach}`);
    await page.clickAt(p.x, p.y); await pause(after); };
  page.drag = async (x1, y1, x2, y2) => { await page.moveTo(x1, y1); await pause(200); await mouse('mousePressed', x1, y1, { button: 'left', clickCount: 1, buttons: 1 }); await page.moveTo(x2, y2, { held: true }); await pause(150); await mouse('mouseReleased', x2, y2, { button: 'left', clickCount: 1 }); };
  page.type = async (text, { delay = 55 } = {}) => { for (const ch of text) { await send('Input.insertText', { text: ch }); await pause(delay); } };
  // Real key presses reach an embedded editor frame; insertText goes to the main page only.
  page.keys = async (text, { delay = 45 } = {}) => { for (const ch of text) { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch }); await pause(delay); } };
  page.key = async (key, code = key, vk = 0, modifiers = 0) => { const base = { key, code, windowsVirtualKeyCode: vk, modifiers, ...(key === 'Enter' ? { text: '\r' } : {}) }; await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base }); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }); await pause(300); };
  page.escape = () => page.key('Escape', 'Escape', 27);
  page.scroll = async (dy, { q, ms = 900 } = {}) => { if (q) await page.hover(q, { ms: 100 }); const steps = Math.max(6, Math.round(ms / 40)); for (let i = 0; i < steps; i++) { await mouse('mouseWheel', page.x, page.y, { deltaX: 0, deltaY: dy / steps }); await pause(30); } await pause(350); };
  page.box = async (q, title = '', text = '', { nth = 0, pad = 6, ms = 0 } = {}) => {
    let rects = [];
    for (const one of [].concat(q)) { const r = typeof one === 'object' ? one : await page.rect(one, nth); if (r) rects.push(r); }
    if (!rects.length) throw new Error(`not found: ${q}`);
    const x = Math.max(3, Math.min(...rects.map(r => r.x)) - pad), y = Math.max(3, Math.min(...rects.map(r => r.y)) - pad);
    const w = Math.min(VIEW.width - 3, Math.max(...rects.map(r => r.x + r.w)) + pad) - x, h = Math.min(VIEW.height - 3, Math.max(...rects.map(r => r.y + r.h)) + pad) - y;
    await evaluate(`window.__demo.box(${JSON.stringify({ x, y, w, h })}, ${JSON.stringify(title)}, ${JSON.stringify(text)})`);
    if (ms) { await pause(ms); await page.unbox(); }
  };
  page.unbox = () => evaluate('window.__demo?.box(null)').catch(() => {});
  page.shot = async file => { const image = await send('Page.captureScreenshot', { format: 'jpeg', quality: 72 }); fs.writeFileSync(file, Buffer.from(image.result.data, 'base64')); };
  page.dump = () => evaluate(`(() => { const out = []; for (const e of document.querySelectorAll('button,a,[role=tab],[role=menuitem],[role=switch],input,select,textarea,h1,h2,h3')) { const r = e.getBoundingClientRect(); if (r.width < 2 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth || getComputedStyle(e).visibility === 'hidden') continue; const d = [...e.attributes].filter(a => a.name.startsWith('data-')).map(a => a.name + (a.value && a.value.length < 24 ? '=' + a.value : '')).slice(0, 2).join(' '); out.push(e.tagName.toLowerCase() + ' "' + (e.getAttribute('aria-label') || (e.textContent || '').trim() || e.placeholder || e.title || '').replace(/\\s+/g, ' ').slice(0, 50) + '" ' + d + ' @' + Math.round(r.x) + ',' + Math.round(r.y)); } return out.join('\\n'); })()`);
  return page;
}

// Saves the page's frames with their times. Pages can be swapped mid-recording (the Settings window is its own page).
export class Recorder {
  constructor(directory) { this.directory = directory; fs.rmSync(directory, { recursive: true, force: true }); fs.mkdirSync(directory, { recursive: true }); this.frames = []; this.captions = []; this.screens = []; this.page = null; this.failures = []; }
  now() { return Date.now(); }
  async attach(page) {
    if (this.page) { this.page.onFrame = null; await this.page.send('Page.stopScreencast').catch(() => {}); }
    this.page = page;
    page.onFrame = ({ data }) => { const name = `${String(this.frames.length).padStart(6, '0')}.jpg`; fs.writeFileSync(path.join(this.directory, name), Buffer.from(data, 'base64')); this.frames.push({ name, at: Date.now() }); };
    await page.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: Math.round(VIEW.width * VIEW.scale), maxHeight: Math.round(VIEW.height * VIEW.scale), everyNthFrame: 1 });
  }
  say(text) { this.captions.push({ text, at: Date.now() }); }
  screen(title, text) { this.screens.push({ title, text, at: Date.now() }); }
  async stop() { if (this.page) { this.page.onFrame = null; await this.page.send('Page.stopScreencast').catch(() => {}); } fs.writeFileSync(path.join(this.directory, 'frames.json'), JSON.stringify({ end: Date.now(), frames: this.frames, captions: this.captions, screens: this.screens, failures: this.failures })); }
}
