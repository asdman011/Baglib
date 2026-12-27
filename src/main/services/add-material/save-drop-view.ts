import { WebContentsView, type BrowserWindow } from 'electron';
import { DROP_COLORS, DROP_CSS, DROP_WIDTH, dropHtml, nextItem, type DropAct, type DropRequest } from '../../../shared/save-drop';

const SAID = '__BAGLIB_SAVE_DROP__:', ROOM = 34;
const ACTS: readonly DropAct[] = ['text', 'pdf', 'undo', 'open', 'cancel', 'close', 'retry'];
/** Only what a colour may be made of goes into the styles. */
const colour = (value: unknown) => typeof value === 'string' && /^[#\w(),.%\s/-]{1,80}$/u.test(value) ? value : 'currentColor';
const PAGE = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:"><style id="f"></style><style>html,body{margin:0;background:transparent;overflow:hidden}#d{position:absolute;top:8px;inset-inline-end:${ROOM / 2}px}${DROP_CSS}</style></head><body><div id="d"></div><script>
const say=a=>console.log(${JSON.stringify(SAID)}+a);
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b)say(b.dataset.act)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){say('close');return}if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;const a=[...document.querySelectorAll('[role=menuitem]')];if(!a.length)return;e.preventDefault();const n=${nextItem.toString()};a[n(a.indexOf(document.activeElement),a.length,e.key==='ArrowDown')].focus()});
</script></body></html>`;

/** KEY-858: the menu and the message of the Save button, over an open web page. The page is a view of its own, so nothing of BagLib's page can cover it. */
export class SaveDropView {
  private view: WebContentsView | null = null;
  private ready: Promise<void> = Promise.resolve();
  private host: BrowserWindow | null = null;
  private menu = false;
  private fonts = false;
  private turn = 0;
  constructor(private act: (act: DropAct, host: BrowserWindow) => void) {}

  private make(): WebContentsView {
    const view = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'baglib-save-drop' } });
    view.setBackgroundColor('#00000000');
    const contents = view.webContents;
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', event => event.preventDefault());
    contents.on('console-message', event => {
      if (!event.message.startsWith(SAID) || !this.host || this.host.isDestroyed()) return;
      const act = ACTS.find(item => item === event.message.slice(SAID.length));
      if (act) this.act(act, this.host);
    });
    // A menu closes when anything else is clicked.
    contents.on('blur', () => { if (this.menu && this.host && !this.host.isDestroyed()) this.act('close', this.host); });
    this.fonts = false;
    this.ready = contents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`);
    return this.view = view;
  }

  async show(host: BrowserWindow, request: DropRequest): Promise<void> {
    const turn = ++this.turn, { state } = request;
    if (!state) { this.hide(); return; }
    const view = this.view && !this.view.webContents.isDestroyed() ? this.view : this.make();
    await this.ready;
    if (turn !== this.turn || host.isDestroyed()) return;
    const colors = DROP_COLORS.map(name => `--sd-${name}:${colour(request.colors?.[name])}`).join(';');
    const rtl = request.dir === 'rtl', width = Math.min(DROP_WIDTH[state.kind], host.getContentBounds().width - 20) + ROOM;
    const fonts = !this.fonts && typeof request.fonts === 'string' && request.fonts.length < 3_000_000 ? request.fonts.replace(/</gu, '') : null;
    if (fonts) this.fonts = true;
    // Its width first, so that the height is measured with the lines it will have.
    view.setBounds({ x: -5000, y: 0, width, height: 400 });
    if (this.host !== host || !host.contentView.children.includes(view)) { if (this.host && !this.host.isDestroyed()) this.host.contentView.removeChildView(view); host.contentView.addChildView(view); this.host = host; }
    const height = await view.webContents.executeJavaScript(`(()=>{const r=document.documentElement;r.dir=${JSON.stringify(rtl ? 'rtl' : 'ltr')};r.style.cssText=${JSON.stringify(`${colors};--sd-font:'BagLib UI'`)};${fonts ? `document.getElementById('f').textContent=${JSON.stringify(fonts)};` : ''}const d=document.getElementById('d'),on=document.activeElement?.dataset?.act;d.innerHTML=${JSON.stringify(dropHtml(state))};${request.focus ? "d.querySelector('[role=menu]')?.focus();" : "if(on)d.querySelector('[data-act=\"'+on+'\"]')?.focus();"}return d.firstChild.getBoundingClientRect().height})()`) as number;
    if (turn !== this.turn || host.isDestroyed()) return;
    this.menu = state.kind === 'menu';
    const end = Math.round(request.end);
    // The last view that was added stands over the others.
    host.contentView.addChildView(view);
    view.setBounds({ x: rtl ? end - ROOM / 2 : end - width + ROOM / 2, y: Math.round(request.top) - 8, width, height: Math.ceil(height) + 44 });
    view.setVisible(true);
    if (request.focus || this.menu) view.webContents.focus();
  }

  hide(): void {
    this.menu = false;
    this.turn++;
    if (!this.view || this.view.webContents.isDestroyed()) return;
    this.view.setVisible(false);
    if (this.host && !this.host.isDestroyed() && this.view.webContents.isFocused()) this.host.webContents.focus();
  }

  close(): void {
    this.hide();
    if (this.view && !this.view.webContents.isDestroyed()) { if (this.host && !this.host.isDestroyed()) this.host.contentView.removeChildView(this.view); this.view.webContents.close(); }
    this.view = null; this.host = null;
  }
}
