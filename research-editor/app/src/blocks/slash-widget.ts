import { WidgetComponent, WidgetViewIdentifier, TextSelection } from '@blocksuite/affine/std';
import type { BlockModel, ExtensionType } from '@blocksuite/affine/store';
import { getInlineEditorByModel } from '@blocksuite/affine/rich-text';
import { SlashMenuExtension, type SlashMenuItem, type SlashMenuActionItem, type SlashMenuContext } from '@blocksuite/affine/widgets/slash-menu';
import { html, css, svg, LitElement } from 'lit';
import { unsafeStatic } from 'lit/static-html.js';
import { normalizeArabicText } from '../../../../src/shared/utils/text-normalizer';
import { parseSlashCommand } from '../../../../src/shared/slash-command';
import { arrangeSlashItems, findSlashItems, SLASH_GROUP_NAMES, type ArrangedSlashItem } from '../../../../src/shared/slash-menu';
import { isSlashItemAllowedInNote } from '../../../../src/shared/note-editor-commands';
import { sourceLabels } from './dictionary';

let pendingSlashQuery = '';
export function consumeSlashInitialQuery(): string {
  const q = pendingSlashQuery;
  pendingSlashQuery = '';
  return q;
}

type Inline = NonNullable<ReturnType<typeof getInlineEditorByModel>>;
/** KEY-481: a list item (bulleted, numbered, to-do) replaces the paragraph with a new block. The editable that held the
 * focus is removed with the old block, so the document's focus falls back to <body>: AFFINE still draws the caret in the
 * new block, but key presses reach nothing. Once the new block has rendered and holds the text selection, focus it
 * again. Nothing is done when the block was kept (headings, quotes, source pickers) or when something else, such as a
 * dialog, has taken the focus. */
async function keepFocusAfterReplace(std: SlashMenuContext['std'], oldId: string, previous: Element | null) {
  for (let frame = 0; frame < 20; frame++) {
    await new Promise(resolve => requestAnimationFrame(resolve));
    if (std.store.getBlock(oldId)) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const selection = std.host.selection.find(TextSelection);
    const model = selection && std.store.getBlock(selection.from.blockId)?.model;
    const inline = model && getInlineEditorByModel(std, model);
    const root = inline?.rootElement;
    if (!selection || !inline || !root?.isConnected) continue;
    const target = previous instanceof HTMLElement && previous.isConnected && previous.contains(root) ? previous : root;
    target.focus({ preventScroll: true });
    inline.setInlineRange({ index: selection.from.index, length: selection.from.length });
    return;
  }
}
const normalized = (value: string) => normalizeArabicText(value, { normalizeTaaMarbuta: false });
/** The upstream menu observes keydown rather than text input. This public widget reads the
 * updated InlineEditor after beforeInput/compositionEnd, including native Arabic insertText. */
class BaglibSlashWidget extends WidgetComponent {
  private menu?: BaglibSlashMenu;
  private generation = 0;
  private closed = false;
  private listen = (event: Event) => {
    if (!(event.target instanceof Node) || !this.host.contains(event.target)) return;
    const generation = ++this.generation;
    const selection = this.host.selection.find(TextSelection);
    if (this.host.store.readonly) return;
    const anchor = window.getSelection()?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const blockId = element?.closest('[data-block-id]')?.getAttribute('data-block-id') ?? selection?.blockId;
    const model = blockId ? this.host.store.getBlock(blockId)?.model : undefined;
    const inline = model && getInlineEditorByModel(this.std, model);
    if (!inline || !model) return;
    void new Promise<void>(resolve => requestAnimationFrame(() => resolve())).then(() => inline.waitForUpdate()).then(() => {
      if (this.closed || generation !== this.generation) return;
      const range = inline.getInlineRange();
      if (!range || range.length) { this.close(); return; }
      const before = inline.yText.toString().slice(0, range.index);
      const match = /\/([^/\n]*)$/u.exec(before);
      if (!match) { this.close(); return; }
      const start = before.length - match[1].length - 1;
      const config = this.std.get(SlashMenuExtension).config;
      const context = { model, std: this.std };
      if (config.disableWhen?.(context)) { this.close(); return; }
      const all = typeof config.items === 'function' ? config.items(context) : config.items;
      if (!this.menu || this.menu.model !== model) {
        this.close();
        this.menu = document.createElement('baglib-slash-menu') as BaglibSlashMenu;
        this.menu.model = model; this.menu.context = context; this.menu.inline = inline;
        this.menu.onClose = () => this.close();
        document.body.append(this.menu);
      }
      this.menu.start = start; this.menu.query = match[1]; this.menu.setItems(all);
    }).catch(error => { this.close(); console.error(error); });
  };
  private key = (event: KeyboardEvent) => {
    if (!this.menu) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); this.close(); return; }
    if (!this.menu.items.length && (event.key === 'Enter' || event.key === 'Tab')) { this.close(); return; }
    if (['Enter','ArrowDown','ArrowUp','Tab'].includes(event.key) && !event.isComposing) {
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.key === 'Enter' || event.key === 'Tab') this.menu.pick(this.menu.selected);
      else this.menu.select(event.key === 'ArrowDown' ? 1 : -1);
    }
  };
  private close() { this.menu?.remove(); this.menu = undefined; }
  private outside = (event: PointerEvent) => {
    if (this.menu && !event.composedPath().includes(this.menu)) this.close();
  };
  override connectedCallback() {
    super.connectedCallback(); this.closed = false;
    document.addEventListener('beforeinput', this.listen, true);
    document.addEventListener('compositionend', this.listen, true);
    document.addEventListener('keydown', this.key, true);
    document.addEventListener('pointerdown', this.outside, true);
  }
  override disconnectedCallback() {
    this.closed = true; this.generation++; this.close();
    document.removeEventListener('beforeinput', this.listen, true);
    document.removeEventListener('compositionend', this.listen, true);
    document.removeEventListener('keydown', this.key, true);
    document.removeEventListener('pointerdown', this.outside, true);
    super.disconnectedCallback();
  }
}
/** Pictures for BagLib's own commands, from Lucide (ISC), the ones the app shows for the same places. */
const OWN_ICONS: Record<string, ReturnType<typeof svg>> = {
  ayah: svg`<path d="M10 2v8l3-3 3 3V2"></path><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"></path>`,
  hadith: svg`<path d="M15 12h-5"></path><path d="M15 8h-5"></path><path d="M19 17V5a2 2 0 0 0-2-2H4"></path><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"></path>`,
  poetry: svg`<path d="M14.086 18.412A2 2 0 0112.67 19H5v-7.672a2 2 0 01.586-1.414L11.75 3.75a6 6 0 118.49 8.49z"></path><path d="M16 8 2 22"></path><path d="M17.488 15H9"></path>`,
  book: svg`<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"></path><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"></path>`,
  dictionary: svg`<path d="m6 16 6-12 6 12"></path><path d="M8 12h8"></path><path d="m16 20 2 2 4-4"></path>`,
  note: svg`<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"></path><path d="M14 2v5a1 1 0 0 0 1 1h5"></path><path d="M10 9H8"></path><path d="M16 13H8"></path><path d="M16 17H8"></path>`,
  people: svg`<circle cx="12" cy="8" r="5"></circle><path d="M20 21a8 8 0 0 0-16 0"></path>`,
  wikipedia: svg`<circle cx="12" cy="12" r="10"></circle><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"></path><path d="M2 12h20"></path>`,
  voice: svg`<path d="M12 19v3"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><rect x="9" y="2" width="6" height="13" rx="3"></rect>`,
};
class BaglibSlashMenu extends LitElement {
  static override styles = css`
    :host { position:fixed; z-index:9999; width:320px; max-width:90vw; color:var(--affine-text-primary-color); }
    ul { background:var(--affine-background-overlay-panel-color,#fff); border:1px solid var(--affine-border-color,#888); border-radius:12px; scrollbar-width:thin; scrollbar-color:var(--affine-border-color,#888) transparent; margin:0; padding:6px; box-sizing:border-box; max-block-size:var(--baglib-slash-room,560px); overflow:auto; list-style:none; box-shadow:0 8px 24px #0003; }
    li { display:flex; align-items:center; gap:10px; padding:4px 10px; text-align:start; line-height:1.8; border-radius:8px; cursor:pointer; }
    li svg { inline-size:18px; block-size:18px; flex:none; }
    li span { flex:1; min-inline-size:0; } li bdi { flex:none; font-size:12px; opacity:.65; }
    li.group { cursor:default; padding-block:8px 2px; font-size:12px; font-weight:600; opacity:.7; }
    li[aria-selected=true] { background:#2f9e6e33; }
    /* Quick notes run in a small frame: about three short rows, no descriptions, opened above the caret. */
    :host([compact]) { width:220px; }
    :host([compact]) ul { box-sizing:border-box; padding:4px; max-block-size:var(--baglib-slash-room,88px); }
    :host([compact]) li { display:flex; align-items:center; gap:6px; padding:3px 8px; line-height:1.5; font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    :host([compact]) li svg { inline-size:16px; block-size:16px; flex:none; }
    :host([compact]) li.group, :host([compact]) li bdi { display:none; }
  `;
  model!: BlockModel; context!: SlashMenuContext; inline!: Inline;
  start = 0; query = ''; selected = 0; items: ArrangedSlashItem<SlashMenuActionItem>[] = [];
  /** The names of the groups are only shown before a word is typed. */
  private grouped = false;
  /** The caret's box when the menu last opened or filtered, used to place the menu after it renders. */
  private caret: DOMRect | null = null;
  override connectedCallback() {
    super.connectedCallback();
    // KEY-479: the quick-note frame is small, so its menu is compact and opens above the caret.
    // NOT-03: the Notes page uses the same editor with plenty of room, so the size of the frame decides.
    this.toggleAttribute('compact', document.documentElement.dataset.quickNote === 'true' && innerHeight < 320);
  }
  onClose = () => {};
  setItems(items: SlashMenuItem[]) {
    const flat = (values: SlashMenuItem[], ancestors: string[] = []): SlashMenuActionItem[] => values.flatMap(item => item.when && !item.when(this.context) ? [] : 'subMenu' in item ? flat(item.subMenu, [...ancestors, item.name, ...(item.searchAlias ?? [])]) : [{ ...item, searchAlias: [...(item.searchAlias ?? []), ...ancestors] }]);
    const parsed = parseSlashCommand('/' + this.query);
    const scopeTerms: Record<string, string[]> = {
      quran: ['ayah', 'quran'],
      sunnah: ['hadith', 'sunnah'],
      albayan: ['poetry', 'verse'],
      books: ['book', 'book-quote'],
      dictionary: ['dictionary'],
      people: ['people'],
      wikipedia: ['wikipedia'],
    };
    const inQuickNote = document.documentElement.dataset.quickNote === 'true';
    const allFlat = inQuickNote ? flat(items).filter(isSlashItemAllowedInNote) : flat(items);
    const query = normalized(this.query);
    const arranged = arrangeSlashItems(allFlat, document.documentElement.lang === 'ar' ? 'ar' : 'en');
    this.grouped = !query;
    if (parsed?.scope) {
      const targetAliases = scopeTerms[parsed.scope] ?? [parsed.scope];
      this.items = arranged.filter(({ item }) => [item.name, ...(item.searchAlias ?? [])].some(alias => targetAliases.includes(normalized(alias).toLowerCase())));
    } else {
      this.items = findSlashItems(arranged, query, normalized);
    }
    this.selected = 0;
    this.dir = document.documentElement.dir;
    const range = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0).getBoundingClientRect() : null;
    this.caret = range;
    if (range && !this.hasAttribute('compact')) {
      const menuWidth = Math.min(320, innerWidth * 0.9);
      const x = Math.max(8, Math.min(innerWidth - menuWidth - 8, this.dir === 'rtl' ? range.right - menuWidth : range.left));
      this.style.insetInlineStart = (this.dir === 'rtl' ? innerWidth - x - menuWidth : x) + 'px';
    }
    this.dataset.baglibSlash = query; this.requestUpdate();
  }
  /** Compact menus are placed after rendering, when their real size is known: above the caret if they fit, otherwise
   * on the roomier side, always inside the frame. */
  override updated() {
    if (!this.caret) return;
    if (!this.hasAttribute('compact')) { this.placeFull(this.caret); return; }
    const caret = this.caret, gap = 4, edge = 4;
    const width = this.offsetWidth || 220;
    const x = Math.max(edge, Math.min(innerWidth - width - edge, this.dir === 'rtl' ? caret.right - width : caret.left));
    this.style.insetInlineStart = (this.dir === 'rtl' ? innerWidth - x - width : x) + 'px';
    const above = caret.top - gap - edge, below = innerHeight - caret.bottom - gap - edge;
    const list = this.renderRoot.querySelector('ul');
    // About three rows (25.5px each) plus padding and border fit in 88px.
    const natural = Math.min(88, list ? list.scrollHeight + 2 : 88);
    const up = above >= natural || above >= below;
    const room = Math.max(40, Math.min(88, up ? above : below));
    this.style.setProperty('--baglib-slash-room', room + 'px');
    const height = Math.min(natural, room);
    this.style.insetBlockStart = (up ? Math.max(edge, caret.top - gap - height) : Math.min(innerHeight - height - edge, caret.bottom + gap)) + 'px';
    this.dataset.placement = up ? 'top' : 'bottom';
  }
  /** Below the caret when enough of it fits there, otherwise on the roomier side. */
  private placeFull(caret: DOMRect) {
    const gap = 6, edge = 8, list = this.renderRoot.querySelector('ul');
    const natural = Math.min(560, list ? list.scrollHeight + 2 : 560);
    const above = caret.top - gap - edge, below = innerHeight - caret.bottom - gap - edge;
    const up = below < Math.min(natural, 240) && above > below;
    const height = Math.max(120, Math.min(natural, up ? above : below));
    this.style.setProperty('--baglib-slash-room', height + 'px');
    this.style.insetBlockStart = Math.max(edge, up ? caret.top - gap - height : Math.min(innerHeight - height - edge, caret.bottom + gap)) + 'px';
    this.dataset.placement = up ? 'top' : 'bottom';
  }
  select(delta: number) { this.selected = Math.max(0,Math.min(this.items.length - 1,this.selected + delta)); this.requestUpdate(); void this.updateComplete.then(() => this.renderRoot.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})); }
  pick(index: number) {
    const item = this.items[index]?.item;
    if (!item || this.model.store.readonly) return;
    const range = this.inline.getInlineRange();
    if (!range || range.index < this.start || this.inline.yText.toString().slice(this.start,range.index) !== '/' + this.query) { this.onClose(); return; }
    this.inline.yText.delete(this.start,range.index - this.start);
    this.inline.setInlineRange({index:this.start,length:0});
    const parsed = parseSlashCommand('/' + this.query);
    pendingSlashQuery = parsed?.scope ? parsed.query : '';
    const context = this.context, oldId = this.model.id, previous = document.activeElement;
    this.onClose();
    void this.inline.waitForUpdate().then(() => item.action(context)).then(() => keepFocusAfterReplace(context.std, oldId, previous)).catch(console.error);
  }
  override render() {
    return html`<ul role="listbox" aria-label=${sourceLabels().group} @mousedown=${(event: MouseEvent) => event.preventDefault()}>
      ${this.items.length ? this.items.map((entry, index) => html`${this.grouped && entry.group !== this.items[index - 1]?.group ? html`<li role="presentation" class="group">${SLASH_GROUP_NAMES[entry.group][document.documentElement.lang === 'ar' ? 1 : 0]}</li>` : ''}<li role="option" aria-selected=${index===this.selected} @pointermove=${() => { if (this.selected !== index) { this.selected=index; this.requestUpdate(); } }} @click=${() => this.pick(index)}>${OWN_ICONS[entry.key] ? html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${OWN_ICONS[entry.key]}</svg>` : entry.item.icon}<span>${entry.name}</span>${entry.hint ? html`<bdi>${entry.hint}</bdi>` : ''}</li>`) : html`<li role="status">${sourceLabels().empty}</li>`}
    </ul>`;
  }
}
export function sourceSlashWidgetExtension(): ExtensionType {
  if (!customElements.get('baglib-slash-widget')) {
    customElements.define('baglib-slash-widget', BaglibSlashWidget);
    customElements.define('baglib-slash-menu', BaglibSlashMenu);
  }
  return { setup: di => di.override(WidgetViewIdentifier('affine:page|affine-slash-menu-widget'), unsafeStatic('baglib-slash-widget')) };
}
