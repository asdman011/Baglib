import { currentEdition } from '../../hooks/useEdition';
import { Annotation, Prec, StateEffect, StateField, type Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, keymap, showTooltip, type Tooltip, type ViewUpdate } from '@codemirror/view';
import { closeCompletion } from '@codemirror/autocomplete';
import { SLASH_SCOPES, moveSelection, parseSlashCommand, suggestScopes, type SlashScope } from '../../../shared/slash-command';
import { matchSlashCommands } from '../../../shared/note-slash-commands';
import { searchSlashDatasets, slashResultInsert, slashResultLink, defaultWikipediaLang, type SlashResult, type SlashSearchInput } from '../../utils/slash-search';
import { quoteInline } from '../../libs/quote-insert-preference';

/** A "> " quote with its reference on the last line, as one run of text: `words (reference) `. */
export function inlineQuote(quote: string, before: string): string {
  const lines = quote.split(/\r?\n/u).map(line => line.replace(/^>\s?/u, '').trim()).filter(Boolean);
  const reference = lines.length > 1 ? lines.pop()! : '';
  const joined = lines.join(' ');
  // Arabic words in an English sentence: invisible right-to-left marks keep ﴿ ﴾ and « » on their own sides.
  const words = /\p{Script=Arabic}/u.test(joined) ? `\u200f${joined}\u200f` : joined;
  return `${before && !/\s/u.test(before) ? ' ' : ''}${words}${reference ? ` (${reference})` : ''} `;
}
import { cancelMaterialOcr, getMaterialOcrState, prepareSlashMaterial, runMaterialOcr, searchSlashMaterial, type SlashMaterial } from '../../utils/slash-material';
import { getSunnahIsnadScope, setSunnahIsnadScope } from '../../utils/corpus-lookup';
import { clockTime } from '../../../shared/lectures';
import { isRtlCue } from '../../../shared/subtitles';
import { DEFAULT_WHISPER_MODEL, type WhisperLanguage } from '../../../shared/transcription';
import { loadedTranslations as translations } from '../../locales/loader';
import { decodeAndTranscribeMedia } from '../../utils/audio-transcribe-decoder';
import { openLecture } from '../../utils/lecture-navigation';

export const slashInsertion = Annotation.define<boolean>();
/** The first things offered after a bare `/` in the note box (KEY-821): a search of one source, a sign, or something done to the note. */
export interface SlashQuick { id: string; label: string; example?: string; scope?: SlashScope; insert?: string; run?: () => void }
type MenuItem = { scope: SlashScope; quick?: SlashQuick; result?: SlashResult; action?: 'more' | 'link' | 'inside' | 'ocr' | 'ocr-cancel' | 'transcribe'; offset?: number; after?: number };
interface Menu { from: number; to: number; items: MenuItem[]; selected: number; busy: boolean; material?: SlashResult; noText?: boolean; noDictionaries?: boolean; offline?: boolean }
export interface SlashSearchLabels {
  scopes: Record<SlashScope, string>;
  loading: string;
  empty: string;
  label: string;
  more?: string;
  insertLink?: string;
  searchInside?: string;
  noText?: string;
  typeQuery?: string;
  runOcr?: string;
  ocrProgress?: string;
  ocrCancel?: string;
  ocrCancelled?: string;
  ocrSuccess?: string;
  ocrFailed?: string;
  autoTranscribe?: string;
  autoTranscribeSoon?: string;
  autoTranscribeTitle?: string;
  close?: string;
  sunnahScopeMatnOnly?: string;
  sunnahScopeIsnadAndMatn?: string;
  sunnahScopeToggleLabel?: string;
  sunnahUnsplitNotice?: string;
  personScholar?: string;
  personNarrator?: string;
  wikiLangAr?: string;
  wikiLangEn?: string;
  wikiLangToggle?: string;
  wikiOffline?: string;
  noDictionaries?: string;
}
interface Config extends Omit<SlashSearchInput, 'scope' | 'query' | 'stale'> { labels: SlashSearchLabels; dir: 'rtl' | 'ltr'; quick?: SlashQuick[] }

function showAutoTranscribeDialog(
  labels: SlashSearchLabels,
  dir: 'rtl' | 'ltr',
  material?: { id: string; title: string; filePath?: string },
  onSuccess?: () => void,
  onDismiss?: () => void
) {
  const existing = document.querySelector('[data-auto-transcribe-dialog]');
  if (existing) existing.remove();

  const langKey = dir === 'rtl' ? 'ar' : 'en';
  const tr = translations[langKey];

  const backdrop = document.createElement('div');
  backdrop.dataset.autoTranscribeDialog = '';
  backdrop.setAttribute('role', 'presentation');
  backdrop.className = 'cm-dialog-backdrop';
  backdrop.dir = dir;

  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.className = 'cm-auto-transcribe-modal';

  const title = document.createElement('h3');
  title.className = 'cm-dialog-title';
  title.textContent = labels.autoTranscribeTitle || tr.slashAutoTranscribeTitle;
  dialog.append(title);

  if (material?.title) {
    const sub = document.createElement('p');
    sub.dir = 'auto';
    sub.style.fontSize = '.75rem';
    sub.style.opacity = '.75';
    sub.style.margin = '0 0 .75rem';
    sub.textContent = material.title;
    dialog.append(sub);
  }

  const content = document.createElement('div');
  content.className = 'cm-dialog-body';
  dialog.append(content);

  const actions = document.createElement('div');
  actions.className = 'cm-dialog-actions';
  dialog.append(actions);

  let abortController: AbortController | null = null;
  let activeJobId: string | null = null;
  let elapsedTimer: ReturnType<typeof setInterval> | null = null;
  let running = false;

  const stopTimer = () => {
    if (elapsedTimer) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
  };

  const close = () => {
    stopTimer();
    if (running) {
      abortController?.abort();
      if (activeJobId) void window.electronAPI?.transcription?.cancel(activeJobId).catch(() => {});
    }
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
    onDismiss?.();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  backdrop.addEventListener('click', e => {
    if (e.target === backdrop && !running) close();
  });
  window.addEventListener('keydown', onKey);

  const api = window.electronAPI?.transcription;
  if (!api) {
    const unavail = document.createElement('div');
    unavail.dataset.transcribeUnavailable = '';
    unavail.textContent = `${tr.transcribeUnavailableTitle} — ${tr.transcribeUnavailableDesc}`;
    content.append(unavail);
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.dataset.transcribeClose = '';
    closeBtn.className = 'cm-dialog-button';
    closeBtn.textContent = labels.close || tr.slashModalClose;
    closeBtn.addEventListener('click', close);
    actions.append(closeBtn);
    backdrop.append(dialog);
    document.body.append(backdrop);
    closeBtn.focus();
    return;
  }

  content.textContent = labels.loading || tr.quranLoading;
  backdrop.append(dialog);
  document.body.append(backdrop);

  void Promise.all([api.status(), api.getSettings()])
    .then(([status, settings]) => {
      content.replaceChildren();
      actions.replaceChildren();

      if (!status.available) {
        const unavail = document.createElement('div');
        unavail.dataset.transcribeUnavailable = '';
        const h = document.createElement('p');
        h.style.fontWeight = '600';
        h.style.margin = '0 0 .35rem';
        h.textContent = tr.transcribeUnavailableTitle;
        const p = document.createElement('p');
        p.style.margin = '0';
        p.textContent = tr.transcribeUnavailableDesc;
        unavail.append(h, p);
        content.append(unavail);

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.dataset.transcribeClose = '';
        closeBtn.className = 'cm-dialog-button';
        closeBtn.textContent = labels.close || tr.slashModalClose;
        closeBtn.addEventListener('click', close);
        actions.append(closeBtn);
        closeBtn.focus();
        return;
      }

      let selectedLang: WhisperLanguage = settings.language || 'auto';
      let selectedModel: string = status.selectedModel || settings.model || DEFAULT_WHISPER_MODEL;

      const form = document.createElement('div');
      form.style.display = 'grid';
      form.style.gap = '.6rem';
      form.style.marginBottom = '.75rem';

      const langLabel = document.createElement('label');
      langLabel.style.display = 'grid';
      langLabel.style.gap = '.25rem';
      langLabel.style.fontSize = '.75rem';
      langLabel.textContent = tr.transcribeLanguageLabel;

      const langSelect = document.createElement('select');
      langSelect.dataset.transcribeLanguage = '';
      langSelect.style.padding = '.35rem .5rem';
      langSelect.style.borderRadius = '.375rem';
      langSelect.style.border = '1px solid rgb(128 128 128 / .35)';
      langSelect.style.background = 'var(--bg-canvas, transparent)';
      langSelect.style.color = 'inherit';
      for (const [val, text] of [
        ['auto', tr.transcribeLangAuto],
        ['ar', tr.transcribeLangAr],
        ['en', tr.transcribeLangEn],
      ] as const) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = text;
        if (val === selectedLang) opt.selected = true;
        langSelect.append(opt);
      }
      langSelect.addEventListener('change', () => {
        selectedLang = langSelect.value as WhisperLanguage;
        void api.saveSettings({ language: selectedLang }).catch(() => {});
      });
      langLabel.append(langSelect);

      const modelLabel = document.createElement('label');
      modelLabel.style.display = 'grid';
      modelLabel.style.gap = '.25rem';
      modelLabel.style.fontSize = '.75rem';
      modelLabel.textContent = tr.transcribeModelLabel;

      const modelSelect = document.createElement('select');
      modelSelect.dataset.transcribeModel = '';
      modelSelect.style.padding = '.35rem .5rem';
      modelSelect.style.borderRadius = '.375rem';
      modelSelect.style.border = '1px solid rgb(128 128 128 / .35)';
      modelSelect.style.background = 'var(--bg-canvas, transparent)';
      modelSelect.style.color = 'inherit';
      for (const m of status.models) {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = m.name;
        if (m.id === selectedModel) opt.selected = true;
        modelSelect.append(opt);
      }
      modelSelect.addEventListener('change', () => {
        selectedModel = modelSelect.value;
        void api.saveSettings({ model: selectedModel }).catch(() => {});
      });
      modelLabel.append(modelSelect);

      form.append(langLabel, modelLabel);
      content.append(form);

      const statusBox = document.createElement('div');
      content.append(statusBox);

      const renderIdleActions = (completed = false) => {
        actions.replaceChildren();
        if (completed) {
          const rerunBtn = document.createElement('button');
          rerunBtn.type = 'button';
          rerunBtn.dataset.transcribeRerun = '';
          rerunBtn.className = 'cm-dialog-action-button';
          rerunBtn.style.background = 'transparent';
          rerunBtn.style.color = 'inherit';
          rerunBtn.textContent = tr.transcribeRerun;
          rerunBtn.addEventListener('click', () => void runTranscribe());
          actions.append(rerunBtn);

          const openBtn = document.createElement('button');
          openBtn.type = 'button';
          openBtn.dataset.transcribeOpen = '';
          openBtn.className = 'cm-dialog-action-button';
          openBtn.textContent = tr.transcribeOpenTranscript;
          openBtn.addEventListener('click', () => {
            onSuccess?.();
            if (material?.id) {
              openLecture({ id: material.id, seconds: null });
            }
            close();
          });
          actions.append(openBtn);
        } else {
          const startBtn = document.createElement('button');
          startBtn.type = 'button';
          startBtn.dataset.transcribeStart = '';
          startBtn.className = 'cm-dialog-action-button';
          startBtn.textContent = tr.transcribeStart;
          startBtn.addEventListener('click', () => void runTranscribe());
          actions.append(startBtn);
        }

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.dataset.transcribeClose = '';
        closeBtn.className = 'cm-dialog-button';
        closeBtn.style.background = 'transparent';
        closeBtn.style.color = 'inherit';
        closeBtn.textContent = labels.close || tr.slashModalClose;
        closeBtn.addEventListener('click', close);
        actions.append(closeBtn);
      };

      const runTranscribe = async () => {
        if (running || !material?.filePath) return;
        running = true;
        langSelect.disabled = true;
        modelSelect.disabled = true;
        abortController = new AbortController();
        activeJobId = crypto.randomUUID();
        const startedAt = Date.now();

        statusBox.replaceChildren();
        const progWrap = document.createElement('div');
        progWrap.dataset.transcribeProgress = '';
        progWrap.setAttribute('role', 'status');
        const progText = document.createElement('div');
        progText.textContent = tr.transcribeDecoding.replace('{percent}', '0');
        const elapsedText = document.createElement('div');
        elapsedText.dataset.transcribeElapsed = '';
        elapsedText.style.fontSize = '.75rem';
        elapsedText.style.opacity = '.75';
        elapsedText.textContent = tr.transcribeElapsed.replace('{time}', '0:00');
        progWrap.append(progText, elapsedText);
        statusBox.append(progWrap);

        stopTimer();
        elapsedTimer = setInterval(() => {
          elapsedText.textContent = tr.transcribeElapsed.replace(
            '{time}',
            clockTime(Math.floor((Date.now() - startedAt) / 1000))
          );
        }, 250);

        actions.replaceChildren();
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.dataset.transcribeCancel = '';
        cancelBtn.className = 'cm-dialog-action-button';
        cancelBtn.style.background = 'transparent';
        cancelBtn.style.color = 'inherit';
        cancelBtn.textContent = tr.transcribeCancel;
        cancelBtn.addEventListener('click', () => {
          abortController?.abort();
          if (activeJobId) void api.cancel(activeJobId).catch(() => {});
        });
        actions.append(cancelBtn);

        try {
          const res = await decodeAndTranscribeMedia({
            jobId: activeJobId,
            lectureId: material.id,
            filePath: material.filePath,
            language: selectedLang,
            model: selectedModel,
            signal: abortController.signal,
            onProgress: prog => {
              const template = prog.stage === 'decoding' ? tr.transcribeDecoding : tr.transcribeRunning;
              progText.textContent = template.replace('{percent}', String(prog.percentage));
            },
          });
          stopTimer();
          running = false;
          langSelect.disabled = false;
          modelSelect.disabled = false;
          statusBox.replaceChildren();
          const doneDiv = document.createElement('div');
          doneDiv.dataset.transcribeDone = '';
          const summary = document.createElement('p');
          summary.style.fontWeight = '600';
          summary.style.margin = '0 0 .35rem';
          summary.textContent = tr.transcribeCompleted.replace('{count}', String(res.cues.length));
          doneDiv.append(summary);
          for (const cue of res.cues.slice(0, 3)) {
            const line = document.createElement('div');
            line.style.fontSize = '.75rem';
            line.dir = isRtlCue(cue.text) ? 'rtl' : 'ltr';
            line.textContent = `[${clockTime(cue.start)}] ${cue.text}`;
            doneDiv.append(line);
          }
          statusBox.append(doneDiv);
          onSuccess?.();
          renderIdleActions(true);
        } catch (err) {
          stopTimer();
          running = false;
          langSelect.disabled = false;
          modelSelect.disabled = false;
          statusBox.replaceChildren();
          const msg = err instanceof Error ? err.message : String(err);
          const notice = document.createElement('p');
          if (abortController.signal.aborted || msg.includes('transcription-cancelled')) {
            notice.dataset.transcribeCancelled = '';
            notice.textContent = tr.transcribeCancelled;
          } else {
            notice.dataset.transcribeError = '';
            notice.setAttribute('role', 'alert');
            notice.textContent = msg.includes('decode-failed') ? tr.transcribeDecodeError : tr.transcribeFailed;
          }
          statusBox.append(notice);
          renderIdleActions(false);
        }
      };

      renderIdleActions(false);
    })
    .catch(() => {
      content.textContent = tr.transcribeUnavailableDesc;
    });
}

export function slashSearchExtension(config: () => Config): Extension {
  const change = StateEffect.define<Menu | null>();
  const menu = StateField.define<Menu | null>({
    create: () => null,
    update(value, tr) {
      if (tr.docChanged || tr.selection) value = null;
      for (const effect of tr.effects) if (effect.is(change)) value = effect.value;
      return value;
    },
  });
  const createTooltip = (view: EditorView) => {
    const dom = document.createElement('div'); dom.className = 'cm-slash-search'; dom.dataset.slashSearch = '';
    const render = () => {
      const current = view.state.field(menu); if (!current) return;
      const { labels, dir } = config(); dom.dir = dir;
      dom.setAttribute('role', 'listbox'); dom.setAttribute('aria-label', labels.label); dom.setAttribute('aria-busy', String(current.busy)); dom.replaceChildren();
      if (current.material) {
        const title = document.createElement('bdi'); title.className = 'cm-slash-heading'; title.textContent = current.material.label; dom.append(title);
      }
      const activeScope = view.plugin(plugin)?.scope;
      const hasSunnah = activeScope === 'sunnah' || current.items.some(item => item.scope === 'sunnah' && !item.quick);
      if (hasSunnah) {
        const toggleBar = document.createElement('div');
        toggleBar.className = 'cm-slash-sunnah-scope-bar';
        toggleBar.setAttribute('role', 'group');
        toggleBar.setAttribute('aria-label', labels.sunnahScopeToggleLabel || 'Hadith Scope');
        const currentScope = getSunnahIsnadScope();

        const matnBtn = document.createElement('button');
        matnBtn.type = 'button';
        matnBtn.className = `cm-slash-scope-btn${currentScope === 'matn_only' ? ' active' : ''}`;
        matnBtn.textContent = labels.sunnahScopeMatnOnly || 'المتن فقط';
        matnBtn.addEventListener('mousedown', e => e.preventDefault());
        matnBtn.addEventListener('click', () => {
          setSunnahIsnadScope('matn_only');
          view.plugin(plugin)?.refresh();
        });

        const allBtn = document.createElement('button');
        allBtn.type = 'button';
        allBtn.className = `cm-slash-scope-btn${currentScope === 'all' ? ' active' : ''}`;
        allBtn.textContent = labels.sunnahScopeIsnadAndMatn || 'الإسناد والمتن';
        allBtn.addEventListener('mousedown', e => e.preventDefault());
        allBtn.addEventListener('click', () => {
          setSunnahIsnadScope('all');
          view.plugin(plugin)?.refresh();
        });

        toggleBar.append(matnBtn, allBtn);
        dom.append(toggleBar);
      }
      if (activeScope === 'wikipedia') {
        const activePlugin = view.plugin(plugin);
        const uiLang = dir === 'rtl' ? 'ar' : 'en';
        const currentWikiLang = activePlugin?.wikiLangOverride ?? defaultWikipediaLang(activePlugin?.query ?? '', uiLang);
        const wikiBar = document.createElement('div');
        wikiBar.className = 'cm-slash-sunnah-scope-bar cm-slash-wiki-lang-bar';
        wikiBar.setAttribute('role', 'group');
        wikiBar.setAttribute('aria-label', labels.wikiLangToggle || 'Wikipedia language');

        const arBtn = document.createElement('button');
        arBtn.type = 'button';
        arBtn.dataset.wikiLang = 'ar';
        arBtn.className = `cm-slash-scope-btn${currentWikiLang === 'ar' ? ' active' : ''}`;
        arBtn.textContent = labels.wikiLangAr || 'العربية';
        arBtn.addEventListener('mousedown', e => e.preventDefault());
        arBtn.addEventListener('click', () => {
          if (activePlugin) { activePlugin.wikiLangOverride = 'ar'; activePlugin.refresh(); }
        });

        const enBtn = document.createElement('button');
        enBtn.type = 'button';
        enBtn.dataset.wikiLang = 'en';
        enBtn.className = `cm-slash-scope-btn${currentWikiLang === 'en' ? ' active' : ''}`;
        enBtn.textContent = labels.wikiLangEn || 'English';
        enBtn.addEventListener('mousedown', e => e.preventDefault());
        enBtn.addEventListener('click', () => {
          if (activePlugin) { activePlugin.wikiLangOverride = 'en'; activePlugin.refresh(); }
        });

        wikiBar.append(arBtn, enBtn);
        dom.append(wikiBar);
      }
      if (current.noText && current.material?.material) {
        const status = document.createElement('div');
        status.setAttribute('role', 'status');
        status.className = 'cm-slash-heading cm-slash-no-text';
        const ocrState = getMaterialOcrState(current.material.material.id);
        if (ocrState?.status === 'running') {
          status.textContent = labels.ocrProgress ? labels.ocrProgress.replace('{percent}', String(ocrState.percentage)) : `Running OCR… ${ocrState.percentage}%`;
        } else if (ocrState?.status === 'cancelled') {
          status.textContent = labels.ocrCancelled || 'OCR was cancelled.';
        } else if (ocrState?.status === 'failed') {
          status.textContent = labels.ocrFailed || 'OCR failed.';
        } else {
          status.textContent = labels.noText || '';
        }
        dom.append(status);
      }
      let group: SlashScope | undefined;
      let subGroup: string | undefined;
      current.items.forEach((item, index) => {
        if (item.result && group !== item.scope && !item.action) {
          const heading = document.createElement('div'); heading.className = 'cm-slash-heading'; heading.textContent = labels.scopes[item.scope]; dom.append(heading); group = item.scope; subGroup = undefined;
        }
        if (item.result?.groupLabel && subGroup !== item.result.groupLabel && !item.action) {
          const sub = document.createElement('div'); sub.className = 'cm-slash-subheading'; sub.textContent = item.result.groupLabel; dom.append(sub); subGroup = item.result.groupLabel;
        }
        const option = document.createElement('div'); option.id = `slash-option-${index}`;
        option.setAttribute('role', 'option'); option.setAttribute('aria-selected', String(index === current.selected));
        option.dataset.slashScope = item.scope; if (item.action) option.dataset.slashAction = item.action;
        option.className = 'cm-slash-option';
        if (item.quick) option.dataset.slashQuick = item.quick.id;
        const label = document.createElement('bdi');
        label.textContent = item.quick ? item.quick.label : item.action === 'more' ? labels.more || ''
          : item.action === 'link' ? labels.insertLink || ''
          : item.action === 'inside' ? labels.searchInside || ''
          : item.action === 'ocr' ? labels.runOcr || 'Run OCR'
          : item.action === 'ocr-cancel' ? labels.ocrCancel || 'Cancel OCR'
          : item.action === 'transcribe' ? labels.autoTranscribe || 'Auto-transcribe'
          : item.result?.label || labels.scopes[item.scope];
        option.append(label);
        if (item.quick?.example) { const example = document.createElement('bdi'); example.className = 'cm-slash-example'; example.textContent = item.quick.example; option.append(example); }
        if (item.result?.role && !item.action) {
          const badge = document.createElement('span');
          badge.className = 'cm-slash-role-badge';
          badge.textContent = item.result.role === 'narrator' ? (labels.personNarrator || 'Narrator') : (labels.personScholar || 'Scholar');
          option.append(badge);
        }
        if (item.result?.snippet && !item.action) { const snippet = document.createElement('div'); snippet.className = 'cm-slash-snippet'; snippet.dir = 'auto'; snippet.textContent = item.result.snippet; option.append(snippet); }
        option.addEventListener('mouseenter', () => { const latest = view.state.field(menu); if (latest && latest.selected !== index) view.dispatch({ effects: change.of({ ...latest, selected: index }) }); });
        option.addEventListener('mousedown', event => event.preventDefault()); option.addEventListener('click', () => choose(view, index)); dom.append(option);
      });
      if (current.busy || current.offline || (!current.items.length && !current.noText)) {
        const status = document.createElement('div'); status.setAttribute('role', 'status'); status.className = 'cm-slash-heading';
        status.textContent = current.busy ? labels.loading : current.offline ? (labels.wikiOffline || 'No internet connection') : current.noDictionaries && labels.noDictionaries ? labels.noDictionaries : current.material && !view.plugin(plugin)?.query ? labels.typeQuery || '' : labels.empty; dom.append(status);
      }
      const selected = dom.querySelector('[aria-selected="true"]'); selected?.scrollIntoView({ block: 'nearest' });
      view.contentDOM.setAttribute('aria-controls', 'slash-search-results'); dom.id = 'slash-search-results';
      if (selected) view.contentDOM.setAttribute('aria-activedescendant', selected.id); else view.contentDOM.removeAttribute('aria-activedescendant');
    };
    render(); return { dom, update: render, destroy: () => { view.contentDOM.removeAttribute('aria-controls'); view.contentDOM.removeAttribute('aria-activedescendant'); } };
  };
  const tooltip = StateField.define<Tooltip | null>({ create: () => null, update(_value, tr) { const current = tr.state.field(menu); return current ? { pos: current.to, above: false, strictSide: false, create: createTooltip } : null; }, provide: field => showTooltip.from(field) });
  const choose = (view: EditorView, index: number) => {
    const current = view.state.field(menu), item = current?.items[index]; if (!current || !item || current.busy) return false;
    const active = view.plugin(plugin)!;
    if (item.quick && !item.quick.scope) {
      const { insert = '', run } = item.quick;
      view.dispatch({ changes: { from: current.from, to: current.to, insert }, selection: { anchor: current.from + insert.length }, userEvent: 'input.complete' });
      view.focus(); run?.(); return true;
    }
    if (item.action === 'more') { void active.more(current, item); return true; }
    if (item.action === 'inside' && item.result) {
      active.material = { result: item.result, ready: prepareSlashMaterial(item.result).catch(() => ({ result: item.result!, indexed: false, pages: [], cues: [], available: false })) };
      view.dispatch({ changes: { from: current.from, to: current.to, insert: '/' }, selection: { anchor: current.from + 1 } }); view.focus(); return true;
    }
    if (item.action === 'ocr' && item.result?.material) {
      const book = item.result.material;
      void runMaterialOcr(book, (state) => {
        const latest = view.state.field(menu);
        if (latest && latest.material?.material?.id === book.id) {
          if (state.status === 'running') {
            view.dispatch({
              effects: change.of({
                ...latest,
                busy: false,
                items: [{ scope: 'books', action: 'ocr-cancel', result: item.result }],
              }),
            });
          } else if (state.status === 'completed') {
            if (active.material?.result?.material?.id === book.id) {
              active.material = { result: item.result!, ready: prepareSlashMaterial(item.result!) };
              active.refresh();
            }
          } else if (state.status === 'cancelled' || state.status === 'failed') {
            view.dispatch({
              effects: change.of({
                ...latest,
                busy: false,
                items: [{ scope: 'books', action: 'ocr', result: item.result }],
              }),
            });
          }
        }
      });
      view.dispatch({
        effects: change.of({
          ...current,
          busy: false,
          items: [{ scope: 'books', action: 'ocr-cancel', result: item.result }],
          selected: 0,
        }),
      });
      return true;
    }
    if (item.action === 'ocr-cancel' && item.result?.material) {
      const book = item.result.material;
      void cancelMaterialOcr(book.id);
      view.dispatch({
        effects: change.of({
          ...current,
          busy: false,
          items: [{ scope: 'books', action: 'ocr', result: item.result }],
          selected: 0,
        }),
      });
      return true;
    }
    if (item.action === 'transcribe') {
      const { labels, dir } = config();
      const targetResult = item.result;
      showAutoTranscribeDialog(
        labels,
        dir,
        targetResult?.material,
        () => {
          if (targetResult && active.material?.result?.material?.id === targetResult.material?.id) {
            active.material = { result: targetResult, ready: prepareSlashMaterial(targetResult) };
            active.refresh();
          }
        },
        () => {
          view.focus();
        }
      );
      view.dispatch({ effects: change.of(null) });
      return true;
    }
    if (item.result?.material && !item.action && !item.result.quote) {
      view.dispatch({ effects: change.of({ ...current, material: item.result, selected: 0, items: [{ ...item, action: 'link' }, { ...item, action: 'inside' }] }) }); return true;
    }
    const result = item.result;
    const value = result ? item.action === 'link' ? slashResultLink(result) : slashResultInsert(result) : `/${item.scope} `;
    // KEY-758: the user may keep an ayah, hadith or poem in the sentence: its words, then its reference in brackets.
    const inline = !!result?.quote && item.action !== 'link' && (result.scope === 'quran' || result.scope === 'sunnah' || result.scope === 'albayan') && quoteInline();
    const insert = inline ? inlineQuote(value, view.state.sliceDoc(Math.max(0, current.from - 1), current.from)) : result?.quote ? `${current.from > view.state.doc.lineAt(current.from).from ? '\n' : ''}${value}\n` : value;
    active.material = undefined;
    view.dispatch({ changes: { from: current.from, to: current.to, insert }, selection: { anchor: current.from + insert.length }, userEvent: 'input.complete', annotations: slashInsertion.of(true) }); view.focus(); return true;
  };
  const plugin = ViewPlugin.fromClass(class {
    timer?: ReturnType<typeof setTimeout>; revision = 0; requestId?: string; query = ''; scope: SlashScope | null = null;
    wikiLangOverride?: 'ar' | 'en';
    material?: { result: SlashResult; ready: Promise<SlashMaterial> };
    constructor(readonly view: EditorView) { this.refresh(); }
    update(update: ViewUpdate) { if (update.docChanged || update.selectionSet || update.focusChanged) this.refresh(); }
    cancel() {
      clearTimeout(this.timer); ++this.revision;
      if (this.requestId) void window.electronAPI?.cancelSlashSearch?.(this.requestId).catch(() => {});
      this.requestId = undefined;
    }
    refresh() { this.cancel(); const revision = this.revision; this.timer = setTimeout(() => { void this.search(revision); }, 0); }
    items(results: SlashResult[], limit: number, offset = 0): MenuItem[] {
      return SLASH_SCOPES.flatMap(scope => {
        const rows = results.filter(result => result.scope === scope);
        return [...rows.map(result => ({ scope, result })), ...(rows.length === limit ? [{ scope, action: 'more' as const, offset: offset + rows.length, after: rows.at(-1)?.cursor }] : [])];
      });
    }
    async search(revision: number) {
      const { view } = this; if (revision !== this.revision) return;
      const selection = view.state.selection.main, line = view.state.doc.lineAt(selection.head);
      const before = line.text.slice(0, selection.head - line.from);
      const focused = view.hasFocus || (!!view.root.activeElement && view.contentDOM.contains(view.root.activeElement));
      const open = selection.empty && focused ? parseSlashCommand(before) : null;
      const legacy = !this.material && open && !open.scope && open.query && !suggestScopes(open.partialScope || open.query).length && matchSlashCommands(open.query).length;
      if (!open || legacy || open.query.length > 200) { this.material = undefined; this.scope = null; this.wikiLangOverride = undefined; view.dispatch({ effects: change.of(null) }); return; }
      if (open.scope !== 'wikipedia') this.wikiLangOverride = undefined;
      closeCompletion(view); this.query = open.query; this.scope = open.scope;
      const quick = !this.material && !open.scope && !open.query ? config().quick : undefined;
      const scopeItems: MenuItem[] = quick ? quick.map(item => ({ scope: item.scope ?? 'notes', quick: item })) : !this.material && !open.scope ? suggestScopes(open.partialScope || (open.query ? '\0' : '')).map(scope => ({ scope })) : [];
      const initial: Menu = { from: line.from + open.start, to: selection.head, items: scopeItems, selected: 0, busy: !!open.query || !!open.scope || !!this.material, material: this.material?.result };
      view.dispatch({ effects: change.of(initial) }); if (!initial.busy) return;
      await new Promise<void>(resolve => { setTimeout(resolve, 280); });
      if (revision !== this.revision) return;
      const stale = () => revision !== this.revision;
      this.requestId = crypto.randomUUID();
      const limit = open.scope || this.material ? 20 : 8;
      const selected = this.material ? await this.material.ready : undefined;
      if (stale()) return;
      const effectiveIsnadScope = open.modifier ?? getSunnahIsnadScope();
      const uiLang = config().dir === 'rtl' ? 'ar' : 'en';
      const results = selected ? await searchSlashMaterial(selected, open.query, limit, 0, stale) : await searchSlashDatasets({ ...config(), scope: open.scope, query: open.query, limit, requestId: this.requestId, isnadScope: effectiveIsnadScope, lang: uiLang, wikiLang: this.wikiLangOverride, unsplitNotice: config().labels.sunnahUnsplitNotice, stale });
      if (stale()) return;
      const offline = results.some(r => r.offline);
      // KEY-492: say when there is no dictionary to search, rather than "no results".
      const noDictionaries = open.scope === 'dictionary' && !results.length && !!window.electronAPI?.dictionaryList
        && (await Promise.resolve(window.electronAPI.dictionaryList(uiLang)).then(items => Array.isArray(items) && items.length === 0).catch(() => false));
      if (stale()) return;
      const visibleResults = results.filter(r => !r.offline);
      let materialActionItems: MenuItem[] = [];
      if (selected && !selected.available && selected.result.material) {
        if (selected.result.scope === 'books') {
          const ocr = getMaterialOcrState(selected.result.material.id);
          materialActionItems = [{ scope: 'books', action: ocr?.status === 'running' ? 'ocr-cancel' : 'ocr', result: selected.result }];
        } else if (selected.result.scope === 'lectures' && !currentEdition().featuresSoon.includes('transcription')) {
          materialActionItems = [{ scope: 'lectures', action: 'transcribe', result: selected.result }];
        }
      }
      view.dispatch({ effects: change.of({ ...initial, items: [...scopeItems, ...materialActionItems, ...this.items(visibleResults, limit)], busy: false, noText: selected && !selected.available, offline, noDictionaries }) });
    }
    async more(current: Menu, item: MenuItem) {
      const revision = this.revision, stale = () => revision !== this.revision;
      this.requestId = crypto.randomUUID();
      this.view.dispatch({ effects: change.of({ ...current, busy: true }) });
      const limit = this.material || parseSlashCommand(this.view.state.doc.lineAt(current.to).text.slice(0, current.to - this.view.state.doc.lineAt(current.to).from))?.scope ? 20 : 8;
      const selected = this.material ? await this.material.ready : undefined;
      const rows = selected ? await searchSlashMaterial(selected, this.query, limit, item.offset || 0, stale) : await searchSlashDatasets({ ...config(), scope: item.scope, query: this.query, offset: item.offset, after: item.after, limit, requestId: this.requestId, isnadScope: getSunnahIsnadScope(), unsplitNotice: config().labels.sunnahUnsplitNotice, stale });
      if (stale()) return;
      const items = current.items.flatMap(entry => entry === item ? this.items(rows, limit, item.offset) : [entry]);
      this.view.dispatch({ effects: change.of({ ...current, items, selected: Math.min(current.selected, items.length - 1), busy: false }) });
    }
    destroy() { this.cancel(); }
  });
  const navigate = (view: EditorView, delta: number) => { const current = view.state.field(menu); if (!current) return false; view.dispatch({ effects: change.of({ ...current, selected: moveSelection(current.selected, delta, current.items.length) }) }); return true; };
  return [menu, tooltip, plugin, Prec.highest(keymap.of([
    { key: 'ArrowDown', run: view => navigate(view, 1) }, { key: 'ArrowUp', run: view => navigate(view, -1) },
    { key: 'Enter', run: view => view.state.field(menu) ? (choose(view, view.state.field(menu)!.selected), true) : false },
    { key: 'Escape', run: view => { if (!view.state.field(menu)) return false; const active = view.plugin(plugin); active?.cancel(); if (active) active.material = undefined; view.dispatch({ effects: change.of(null) }); return true; } },
  ])), EditorView.theme({
    '.cm-tooltip.cm-slash-search': { background: 'var(--bg-surface)', color: 'var(--text-main)', border: '1px solid rgb(128 128 128 / .35)', borderRadius: '.6rem', boxShadow: '0 4px 16px rgb(0 0 0 / .2)', padding: '.25rem', width: 'min(26rem, calc(100vw - 2rem))', maxHeight: '24rem', overflowY: 'auto', textAlign: 'start', lineHeight: '1.9', fontFamily: 'inherit' },
    '.cm-slash-sunnah-scope-bar': { display: 'flex', gap: '.35rem', padding: '.3rem .6rem', borderBottom: '1px solid rgb(128 128 128 / .2)', marginBottom: '.25rem' },
    '.cm-slash-scope-btn': { padding: '.15rem .5rem', fontSize: '.75rem', borderRadius: '.25rem', border: '1px solid rgb(128 128 128 / .3)', background: 'transparent', color: 'inherit', cursor: 'pointer', transition: 'all 0.15s ease' },
    '.cm-slash-scope-btn.active': { background: 'var(--color-primary, #059669)', color: '#ffffff', borderColor: 'var(--color-primary, #059669)', fontWeight: '600' },
    '.cm-slash-option': { padding: '.3rem .6rem', borderRadius: '.35rem', cursor: 'pointer', overflowWrap: 'anywhere' },
    '.cm-slash-option[aria-selected="true"]': { background: 'rgb(16 185 129 / .18)' },
    '.cm-slash-option[data-slash-quick]': { display: 'flex', alignItems: 'baseline', gap: '.6rem' },
    '.cm-slash-option[data-slash-quick] > :first-child': { flex: '1' },
    // The short menu is as wide as the note box, and every name begins on the side of the interface.
    '.cm-tooltip.cm-slash-search:has([data-slash-quick])': { width: 'min(20rem, calc(100vw - 1rem))' },
    '.cm-tooltip.cm-slash-search[dir="ltr"] [data-slash-quick] > :first-child': { textAlign: 'left' },
    '.cm-tooltip.cm-slash-search[dir="rtl"] [data-slash-quick] > :first-child': { textAlign: 'right' },
    '.cm-slash-option[data-slash-quick="salla"] > :first-child': { fontFamily: 'var(--font-reading)', fontSize: '1.5em', lineHeight: '1.2' },
    '.cm-slash-example': { fontSize: '.85rem', opacity: '.75' },
    '.cm-slash-heading': { display: 'block', fontSize: '.75rem', opacity: '.75', padding: '.3rem .6rem', fontWeight: '600' },
    '.cm-slash-subheading': { display: 'block', fontSize: '.7rem', opacity: '.85', padding: '.2rem .6rem', fontWeight: '600', color: 'var(--color-primary, #059669)' },
    '.cm-slash-role-badge': { marginInlineStart: '.45rem', fontSize: '.7rem', padding: '.05rem .35rem', borderRadius: '.25rem', border: '1px solid rgb(128 128 128 / .35)', opacity: '.85' },
    '.cm-slash-snippet': { fontSize: '.75rem', opacity: '.75', maxHeight: '3.8em', overflow: 'hidden' },
    '.cm-dialog-backdrop': { position: 'fixed', inset: '0', zIndex: '9999', background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' },
    '.cm-auto-transcribe-modal': { background: 'var(--bg-surface, #ffffff)', color: 'var(--text-main, #111827)', border: '1px solid rgb(128 128 128 / .35)', borderRadius: '.75rem', boxShadow: '0 8px 30px rgba(0,0,0,0.25)', padding: '1.25rem', width: 'min(24rem, calc(100vw - 2rem))', textAlign: 'start', fontFamily: 'inherit' },
    '.cm-dialog-title': { margin: '0 0 .5rem', fontSize: '1rem', fontWeight: '700' },
    '.cm-dialog-body': { margin: '0 0 1rem', fontSize: '.875rem', lineHeight: '1.6', opacity: '.9' },
    '.cm-dialog-actions': { display: 'flex', justifyContent: 'flex-end', gap: '.5rem' },
    '.cm-dialog-button, .cm-dialog-action-button': { padding: '.35rem 1rem', borderRadius: '.375rem', border: '1px solid rgb(128 128 128 / .35)', background: 'var(--color-primary, #059669)', color: '#ffffff', cursor: 'pointer', fontWeight: '600', fontSize: '.875rem' },
  })];
}
