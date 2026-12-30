import { CaptionedBlockComponent } from '@blocksuite/affine/components/caption';
import { BlockModel, BlockSchemaExtension, defineBlockSchema, type ExtensionType } from '@blocksuite/affine/store';
import { BlockViewExtension } from '@blocksuite/affine/std';
import { SlashMenuConfigExtension } from '@blocksuite/affine/widgets/slash-menu';
import { BlockMarkdownAdapterExtension, BlockHtmlAdapterExtension, type BlockMarkdownAdapterMatcher, type BlockHtmlAdapterMatcher } from '@blocksuite/affine/shared/adapters';
import { css, html } from 'lit';
import { unsafeStatic } from 'lit/static-html.js';
import {
  VOICE_NOTE_FLAVOUR,
  cuesToPlainText,
  type VoiceNoteBlockProps,
  type VoiceNoteRecord,
  type VoiceTranscriptCue,
} from '../../../../src/shared/voice-notes';
import {
  computeWordDiff,
  getSavedCleanupLevel,
  saveCleanupLevel,
  type TranscriptCleanupLevel,
  type VoiceCleanupProgress,
  type VoiceCleanupProposal,
  type VoiceCleanupProviderInfo,
} from '../../../../src/shared/voice-transcript-cleanup';
import type { WhisperAvailability, WhisperLanguage } from '../../../../src/shared/transcription';
import { clockTime } from '../../../../src/shared/lectures';
import { isRtlCue } from '../../../../src/shared/subtitles';
import { bridge } from '../bridge';

const isArabic = () => (bridge?.appearance?.().lang ?? document.documentElement.lang) === 'ar';
const labels = () => isArabic()
  ? {
      name: 'تسجيل صوتي',
      group: 'مصادر بغداد',
      transcribe: 'بدء التفريغ',
      retranscribe: 'إعادة التفريغ',
      stopTranscribing: 'إلغاء التفريغ',
      transcribing: 'جارٍ التفريغ الصوتي…',
      transcribeFailed: 'تعذّر إكمال التفريغ الصوتي.',
      silent: 'لم يُسمع كلام في هذا التسجيل.',
      delete: 'حذف التسجيل',
      confirmDelete: 'هل تريد حذف هذا التسجيل الصوتي وملفه نهائيًا؟',
      soon: 'قريبًا',
      unavailable: 'مكوّن التفريغ الصوتي غير مثبّت — التفريغ الصوتي المحلي (Whisper) مكوّن اختياري في المثبّت.',
      auto: 'تلقائي',
      ar: 'العربية',
      en: 'الإنجليزية',
      improveSuggest: 'هل تريد تحسين النص المفرّغ؟',
      improveBtn: 'تحسين التفريغ',
      levelLabel: 'مستوى التحسين',
      levelPunctuation: 'ترقيم فقط',
      levelSentences: 'جمل وفقرات',
      levelEssay: 'نص مقالي مترابط',
      run: 'تشغيل التحسين',
      cancel: 'إلغاء',
      dismiss: 'تجاهل',
      providerNotice: 'سيُرسَل النص إلى:',
      localTag: 'محلي',
      consentNote: 'سيتم حفظ موافقتك لهذا المزوّد عند التشغيل.',
      noProvider: 'لم يُعَدّ مزوّد ذكاء اصطناعي بعد. افتح إعدادات الذكاء الاصطناعي في بغداد لإضافة مفتاح API أو تفعيل Ollama المحلي.',
      progress: 'جاري التحسين...',
      before: 'النص الأصلي',
      after: 'النص المقترح',
      diffMode: 'إظهار الفروق',
      sideBySide: 'جنبًا إلى جنب',
      editThenAccept: 'تعديل ثم اعتماد',
      accept: 'اعتماد',
      reject: 'رفض',
      restore: 'استعادة الأصل',
      aiMarker: 'محسّن بالذكاء الاصطناعي',
      badOutput: 'تعذّر قراءة مخرجات المزوّد بشكل سليم، ولم يتغيّر النص الأصلي.',
      providerError: 'تعذّر إتمام التحسين عبر المزوّد.',
    }
  : {
      name: 'Voice recording',
      group: 'BagLib sources',
      transcribe: 'Transcribe',
      retranscribe: 'Re-transcribe',
      stopTranscribing: 'Cancel',
      transcribing: 'Transcribing audio…',
      transcribeFailed: 'Transcription failed.',
      silent: 'No speech was heard in this recording.',
      delete: 'Delete recording',
      confirmDelete: 'Delete this voice recording and its audio file?',
      soon: 'Coming soon',
      unavailable: 'Transcription component is not installed — Local speech-to-text (Whisper) is an optional installer component.',
      auto: 'Auto',
      ar: 'Arabic',
      en: 'English',
      improveSuggest: 'Improve this transcript?',
      improveBtn: 'Improve transcript',
      levelLabel: 'Cleanup level',
      levelPunctuation: 'Punctuation only',
      levelSentences: 'Sentences & paragraphs',
      levelEssay: 'Essay',
      run: 'Run improvement',
      cancel: 'Cancel',
      dismiss: 'Dismiss',
      providerNotice: 'Text will be sent to:',
      localTag: 'local',
      consentNote: 'Your consent for this remote provider will be saved when you run.',
      noProvider: 'No AI provider is configured yet. Open AI Settings in BagLib to add an API key or configure local Ollama.',
      progress: 'Improving...',
      before: 'Original',
      after: 'Proposed',
      diffMode: 'Show diff',
      sideBySide: 'Side by side',
      editThenAccept: 'Edit & accept',
      accept: 'Accept',
      reject: 'Reject',
      restore: 'Restore original',
      aiMarker: 'AI-improved',
      badOutput: 'The AI provider returned invalid output; the original transcript was left unchanged.',
      providerError: 'Could not complete improvement with the AI provider.',
    };

class VoiceNoteModel extends BlockModel<VoiceNoteBlockProps> {}

export const voiceNoteSchema = defineBlockSchema({
  flavour: VOICE_NOTE_FLAVOUR,
  props: (): VoiceNoteBlockProps => ({ voiceId: '', title: '', transcriptText: '' }),
  metadata: { version: 1, role: 'content', parent: ['affine:note'], children: [] },
  toModel: () => new VoiceNoteModel(),
});

export function voiceNoteStoreExtensions(): ExtensionType[] {
  const markdown: BlockMarkdownAdapterMatcher = {
    flavour: VOICE_NOTE_FLAVOUR,
    toMatch: () => false,
    fromMatch: o => o.node.flavour === VOICE_NOTE_FLAVOUR,
    toBlockSnapshot: {},
    fromBlockSnapshot: {
      enter(o, context) {
        const p = o.node.props as unknown as VoiceNoteBlockProps;
        const body = [p.title || labels().name, p.transcriptText || ''].filter(Boolean).join('\n');
        const node = {
          type: 'blockquote',
          children: [{ type: 'paragraph', children: [{ type: 'text', value: body }] }],
        };
        context.walkerContext.openNode(node as Parameters<typeof context.walkerContext.openNode>[0], 'children').closeNode();
      },
    },
  };
  const htmlMatcher: BlockHtmlAdapterMatcher = {
    flavour: VOICE_NOTE_FLAVOUR,
    toMatch: () => false,
    fromMatch: o => o.node.flavour === VOICE_NOTE_FLAVOUR,
    toBlockSnapshot: {},
    fromBlockSnapshot: {
      enter(o, context) {
        const p = o.node.props as unknown as VoiceNoteBlockProps;
        const node = {
          type: 'element',
          tagName: 'blockquote',
          properties: { className: ['baglib-voice-note'], dir: 'auto' },
          children: [{ type: 'text', value: [p.title || labels().name, p.transcriptText || ''].filter(Boolean).join('\n') }],
        };
        context.walkerContext.openNode(node as Parameters<typeof context.walkerContext.openNode>[0], 'children').closeNode();
      },
    },
  };
  return [
    BlockSchemaExtension(voiceNoteSchema),
    BlockMarkdownAdapterExtension(markdown),
    BlockHtmlAdapterExtension(htmlMatcher),
  ];
}

class VoiceNoteBlock extends CaptionedBlockComponent<VoiceNoteModel> {
  static override styles = css`
    .voice-card {
      margin-block: 12px;
      padding: 12px 16px;
      border-inline-start: 4px solid #e11d48;
      border-radius: 10px;
      background: rgba(225, 29, 72, 0.06);
      text-align: start;
      font-family: 'Noto Naskh Arabic', Inter, sans-serif;
    }
    .voice-card .voice-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-block-end: 8px;
    }
    .voice-card .voice-title-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .voice-card .voice-title {
      font-weight: 600;
      font-size: 0.9em;
    }
    .voice-card .ai-badge {
      font-size: 0.72em;
      padding: 1px 8px;
      border-radius: 999px;
      border: 1px solid rgba(217, 119, 6, 0.45);
      background: rgba(245, 158, 11, 0.14);
      color: #b45309;
    }
    .voice-card .voice-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .voice-card select, .voice-card button {
      font: inherit;
      font-size: 0.78em;
      padding: 2px 8px;
      border-radius: 6px;
      border: 1px solid rgba(128, 128, 128, 0.35);
      background: transparent;
      color: inherit;
      cursor: pointer;
    }
    .voice-card button.primary {
      background: #059669;
      border-color: #059669;
      color: #fff;
      font-weight: 600;
    }
    .voice-card button.active-tab {
      border-color: #059669;
      background: rgba(5, 150, 105, 0.12);
      font-weight: 600;
    }
    .voice-card button.danger {
      color: #e11d48;
    }
    .voice-card audio {
      width: 100%;
      height: 36px;
      margin-block-end: 8px;
    }
    .voice-card .panel {
      margin-block: 8px;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid rgba(128, 128, 128, 0.3);
      background: rgba(128, 128, 128, 0.06);
      font-size: 0.82em;
      display: grid;
      gap: 8px;
    }
    .voice-card .suggest-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .voice-card .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .voice-card .diff-box {
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid rgba(128, 128, 128, 0.25);
      line-height: 1.75;
      white-space: pre-wrap;
      max-height: 220px;
      overflow-y: auto;
      text-align: start;
    }
    .voice-card .side-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 8px;
    }
    .voice-card ins.diff-add {
      background: rgba(16, 185, 129, 0.22);
      text-decoration: none;
      padding-inline: 2px;
      border-radius: 3px;
    }
    .voice-card del.diff-del {
      background: rgba(225, 29, 72, 0.2);
      padding-inline: 2px;
      border-radius: 3px;
    }
    .voice-card textarea.edit-area {
      width: 100%;
      font: inherit;
      line-height: 1.7;
      padding: 4px 6px;
      border-radius: 6px;
      border: 1px solid rgba(128, 128, 128, 0.35);
      background: transparent;
      color: inherit;
      resize: vertical;
    }
    .voice-card .progress-bar {
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: rgba(128, 128, 128, 0.2);
      overflow: hidden;
    }
    .voice-card .progress-fill {
      height: 100%;
      background: #059669;
      transition: width 150ms ease;
    }
    .voice-card .error-msg {
      color: #e11d48;
      font-size: 0.95em;
    }
    .voice-card .cue-list {
      display: grid;
      gap: 4px;
      max-height: 220px;
      overflow-y: auto;
    }
    .voice-card .cue-row {
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }
    .voice-card .cue-time {
      font-family: ui-monospace, monospace;
      font-size: 0.78em;
      border: 0;
      padding: 2px 4px;
      color: #059669;
      flex-shrink: 0;
    }
    .voice-card .cue-input {
      flex: 1;
      min-width: 0;
      font: inherit;
      font-size: 0.92em;
      line-height: 1.7;
      background: transparent;
      color: inherit;
      border: 0;
      border-bottom: 1px solid transparent;
      outline: none;
    }
    .voice-card .cue-input:focus {
      border-bottom-color: rgba(128, 128, 128, 0.5);
    }
    .voice-card .notice {
      font-size: 0.8em;
      opacity: 0.75;
      margin-block: 4px;
    }
  `;

  private record: VoiceNoteRecord | null = null;
  private audioUrl: string | null = null;
  private availability: WhisperAvailability | null = null;
  private selectedLang: WhisperLanguage = 'auto';
  private selectedModel = '';
  private retranscribing = false;
  /** KEY-839: how far the writing down is, how it ended, and the way to stop it. */
  private percent = 0;
  private transcribeNote: 'unavailable' | 'failed' | 'silent' | null = null;
  private stopper: AbortController | null = null;
  private offAppearance?: () => void;
  private offVoice?: () => void;

  // KEY-452 cleanup state
  private cleanupStep: 'idle' | 'setup' | 'running' | 'review' = 'idle';
  private suggestionDismissed = false;
  private cleanupLevel: TranscriptCleanupLevel = getSavedCleanupLevel();
  private providerInfo: VoiceCleanupProviderInfo | null = null;
  private cleanupProgress: VoiceCleanupProgress | null = null;
  private cleanupError: string | null = null;
  private proposal: VoiceCleanupProposal | null = null;
  private editedCues: VoiceTranscriptCue[] = [];
  private reviewEditMode = false;
  private reviewDiffMode: 'diff' | 'side-by-side' = 'diff';
  private activeJobId: string | null = null;
  private offCleanupProgress?: () => void;

  override connectedCallback() {
    super.connectedCallback();
    this.contentEditable = 'false';
    this.offAppearance = bridge?.subscribeAppearance(() => this.requestUpdate());
    this.offVoice = bridge?.voiceNotes?.subscribe(id => {
      if (id === this.model.props.voiceId) void this.load();
    });
    void this.load();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.offAppearance?.();
    this.offVoice?.();
    this.offCleanupProgress?.();
  }

  private async load() {
    const id = this.model.props.voiceId;
    if (!id || !bridge?.voiceNotes) return;
    try {
      const [rec, url, avail] = await Promise.all([
        bridge.voiceNotes.get(id),
        bridge.voiceNotes.getAudioUrl(id),
        bridge.voiceNotes.transcriptionStatus(),
      ]);
      this.record = rec;
      this.audioUrl = url;
      this.availability = avail;
      if (rec) {
        this.selectedLang = rec.language;
        this.selectedModel = rec.model;
      }
    } catch {
      this.record = null;
    }
    this.requestUpdate();
  }

  private seek(seconds: number) {
    const audio = this.renderRoot.querySelector('audio') as HTMLAudioElement | null;
    if (!audio) return;
    audio.currentTime = Math.max(0, seconds);
    void audio.play().catch(() => {});
  }

  private async editCue(index: number, text: string) {
    if (!this.record || !bridge?.voiceNotes) return;
    const nextCues: VoiceTranscriptCue[] = this.record.cues.map((c, idx) =>
      idx === index ? { ...c, text, provisional: false } : c
    );
    this.record = { ...this.record, cues: nextCues, text: cuesToPlainText(nextCues) };
    this.model.store.updateBlock(this.model, { transcriptText: this.record.text });
    const saved = await bridge.voiceNotes.updateTranscript(this.record.id, nextCues);
    if (saved) {
      this.record = saved;
      this.requestUpdate();
    }
  }

  private async retranscribe() {
    if (!this.record || !bridge?.voiceNotes || this.retranscribing) return;
    if (!this.availability?.available) { this.transcribeNote = 'unavailable'; this.requestUpdate(); return; }
    const stop = this.stopper = new AbortController();
    this.transcribeNote = null;
    this.percent = 0;
    this.retranscribing = true;
    this.requestUpdate();
    try {
      const updated = await bridge.voiceNotes.retranscribe(this.record.id, {
        language: this.selectedLang,
        model: this.selectedModel || undefined,
        signal: stop.signal,
        onProgress: progress => { if (progress.stage === 'transcribing') { this.percent = progress.percentage; this.requestUpdate(); } },
      });
      if (updated) {
        this.record = updated;
        this.model.store.updateBlock(this.model, { transcriptText: updated.text });
        if (!updated.cues.length) this.transcribeNote = 'silent';
      }
    } catch {
      if (!stop.signal.aborted) this.transcribeNote = 'failed';
    } finally {
      this.retranscribing = false;
      this.requestUpdate();
    }
  }

  private async removeBlock() {
    if (!window.confirm(labels().confirmDelete)) return;
    const id = this.model.props.voiceId;
    if (id && bridge?.voiceNotes) {
      await bridge.voiceNotes.remove(id).catch(() => {});
    }
    this.model.store.deleteBlock(this.model);
  }

  private async openCleanupSetup() {
    if (!bridge?.voiceNotes) return;
    this.cleanupError = null;
    this.proposal = null;
    this.reviewEditMode = false;
    this.cleanupStep = 'setup';
    this.requestUpdate();
    try {
      this.providerInfo = await bridge.voiceNotes.getCleanupProviderInfo();
    } catch {
      this.providerInfo = null;
    }
    this.requestUpdate();
  }

  private async runCleanup() {
    if (!this.record || !bridge?.voiceNotes) return;
    const jobId = `cleanup-${this.record.id}-${Date.now()}`;
    this.activeJobId = jobId;
    this.cleanupError = null;
    this.cleanupProgress = { jobId, voiceId: this.record.id, chunkIndex: 0, totalChunks: 1, percent: 0 };
    this.cleanupStep = 'running';
    this.requestUpdate();

    this.offCleanupProgress?.();
    this.offCleanupProgress = bridge.voiceNotes.onCleanupProgress(prog => {
      if (prog.jobId === jobId) {
        this.cleanupProgress = prog;
        this.requestUpdate();
      }
    });

    try {
      const res = await bridge.voiceNotes.runCleanup({
        voiceId: this.record.id,
        level: this.cleanupLevel,
        cues: this.record.cues,
        language: this.record.language,
        allowRemoteConsent: this.providerInfo?.needsConsent ? true : undefined,
        jobId,
      });

      if (!res.ok) {
        if (res.error === 'cancelled') {
          this.cleanupStep = 'idle';
        } else if (res.error === 'bad-ai-output' || res.error === 'empty-transcript') {
          this.cleanupError = labels().badOutput;
          this.cleanupStep = 'setup';
        } else {
          this.cleanupError = labels().providerError;
          this.cleanupStep = 'setup';
        }
        return;
      }

      this.proposal = res.proposal;
      this.editedCues = res.proposal.cues.map(c => ({ ...c }));
      this.reviewEditMode = false;
      this.cleanupStep = 'review';
    } catch {
      this.cleanupError = labels().badOutput;
      this.cleanupStep = 'setup';
    } finally {
      this.offCleanupProgress?.();
      this.offCleanupProgress = undefined;
      this.activeJobId = null;
      this.cleanupProgress = null;
      this.requestUpdate();
    }
  }

  private async cancelCleanup() {
    if (this.activeJobId && bridge?.voiceNotes) {
      await bridge.voiceNotes.cancelCleanup(this.activeJobId).catch(() => {});
    }
    this.activeJobId = null;
    this.cleanupProgress = null;
    this.cleanupStep = 'idle';
    this.requestUpdate();
  }

  private async acceptCleanup() {
    if (!this.record || !this.proposal || !bridge?.voiceNotes) return;
    const finalText =
      this.proposal.level === 'essay'
        ? this.editedCues.map(c => c.text.trim()).filter(Boolean).join('\n\n')
        : cuesToPlainText(this.editedCues);
    const saved = await bridge.voiceNotes.applyCleaned(this.record.id, {
      cues: this.editedCues,
      text: finalText,
      level: this.proposal.level,
      provider: this.proposal.provider,
      model: this.proposal.model,
    });
    if (saved) {
      this.record = saved;
      this.model.store.updateBlock(this.model, { transcriptText: saved.text });
    }
    this.proposal = null;
    this.cleanupStep = 'idle';
    this.requestUpdate();
  }

  private rejectCleanup() {
    this.proposal = null;
    this.editedCues = [];
    this.cleanupError = null;
    this.cleanupStep = 'idle';
    this.requestUpdate();
  }

  private async restoreOriginal() {
    if (!this.record || !bridge?.voiceNotes) return;
    const restored = await bridge.voiceNotes.restoreOriginal(this.record.id);
    if (restored) {
      this.record = restored;
      this.model.store.updateBlock(this.model, { transcriptText: restored.text });
      this.requestUpdate();
    }
  }

  override renderBlock() {
    const l = labels();
    const rec = this.record;
    const isCleaned = Boolean(rec?.cleanedState?.isCleaned);
    const hasCues = Boolean(rec && rec.cues.length > 0);
    const originalText = rec ? (rec.text || cuesToPlainText(rec.cues)) : '';
    const proposedText = this.proposal
      ? (this.proposal.level === 'essay'
          ? this.editedCues.map(c => c.text.trim()).filter(Boolean).join('\n\n')
          : cuesToPlainText(this.editedCues))
      : '';

    return html`<figure class="voice-card" dir=${isArabic() ? 'rtl' : 'ltr'} data-voice-block=${this.model.props.voiceId}>
      <div class="voice-header">
        <div class="voice-title-row">
          <span class="voice-title">${this.model.props.title || l.name}${rec ? ` (${clockTime(Math.round(rec.durationSeconds))})` : ''}</span>
          ${isCleaned ? html`<span class="ai-badge" data-voice-ai-improved>${l.aiMarker}</span>` : ''}
        </div>
        <div class="voice-controls">
          ${hasCues ? html`<button type="button" data-voice-improve-btn @click=${() => void this.openCleanupSetup()}>${l.improveBtn}</button>` : ''}
          ${isCleaned ? html`<button type="button" data-voice-restore-original @click=${() => void this.restoreOriginal()}>${l.restore}</button>` : ''}
          ${this.availability?.soon ? '' : html`<select data-voice-block-lang .value=${this.selectedLang} @change=${(e: Event) => { this.selectedLang = (e.target as HTMLSelectElement).value as WhisperLanguage; }}>
            <option value="auto">${l.auto}</option>
            <option value="ar">${l.ar}</option>
            <option value="en">${l.en}</option>
          </select>`}
          ${hasCues && this.availability?.models?.length ? html`<select data-voice-block-model .value=${this.selectedModel} @change=${(e: Event) => { this.selectedModel = (e.target as HTMLSelectElement).value; }}>
            ${this.availability.models.map(m => html`<option value=${m.id}>${m.name}</option>`)}
          </select>` : ''}
          ${rec ? html`<button type="button" data-voice-retranscribe ?disabled=${Boolean(this.availability?.soon)} aria-busy=${this.retranscribing} @click=${() => { if (this.retranscribing) this.stopper?.abort(); else void this.retranscribe(); }}>${this.retranscribing ? l.stopTranscribing : hasCues ? l.retranscribe : l.transcribe}${this.availability?.soon ? ` · ${l.soon}` : ''}</button>` : ''}
          <button type="button" class="danger" data-voice-delete @click=${() => void this.removeBlock()}>${l.delete}</button>
        </div>
      </div>

      ${this.audioUrl ? html`<audio controls preload="metadata" dir="ltr" data-voice-audio src=${this.audioUrl}></audio>` : ''}

      ${hasCues && !isCleaned && !this.suggestionDismissed && this.cleanupStep === 'idle' ? html`
        <div class="panel suggest-bar" data-voice-improve-suggestion>
          <span>${l.improveSuggest}</span>
          <div class="row">
            <button type="button" class="primary" data-voice-improve-suggest-btn @click=${() => void this.openCleanupSetup()}>${l.improveBtn}</button>
            <button type="button" data-voice-improve-dismiss @click=${() => { this.suggestionDismissed = true; this.requestUpdate(); }}>${l.dismiss}</button>
          </div>
        </div>
      ` : ''}

      ${this.cleanupStep === 'setup' ? html`
        <div class="panel" data-voice-improve-setup>
          ${this.providerInfo && (!this.providerInfo.configured || !this.providerInfo.enabled) ? html`
            <div data-voice-improve-no-provider>${l.noProvider}</div>
            <div class="row">
              <button type="button" @click=${() => { this.cleanupStep = 'idle'; this.requestUpdate(); }}>${l.cancel}</button>
            </div>
          ` : html`
            <div class="row">
              <label>${l.levelLabel}:</label>
              <select data-voice-improve-level .value=${this.cleanupLevel} @change=${(e: Event) => {
                const next = (e.target as HTMLSelectElement).value as TranscriptCleanupLevel;
                this.cleanupLevel = next;
                saveCleanupLevel(next);
              }}>
                <option value="punctuation">${l.levelPunctuation}</option>
                <option value="sentences">${l.levelSentences}</option>
                <option value="essay">${l.levelEssay}</option>
              </select>
            </div>
            ${this.providerInfo ? html`
              <div class="notice" data-voice-improve-provider-notice>
                ${l.providerNotice} <strong dir="ltr">${this.providerInfo.provider} · ${this.providerInfo.model}</strong>
                ${this.providerInfo.isLocal ? ` (${l.localTag})` : ''}
                ${this.providerInfo.needsConsent ? ` — ${l.consentNote}` : ''}
              </div>
            ` : ''}
            ${this.cleanupError ? html`<div class="error-msg" role="alert" data-voice-improve-error>${this.cleanupError}</div>` : ''}
            <div class="row">
              <button type="button" class="primary" data-voice-improve-run @click=${() => void this.runCleanup()}>${l.run}</button>
              <button type="button" @click=${() => { this.cleanupStep = 'idle'; this.requestUpdate(); }}>${l.cancel}</button>
            </div>
          `}
        </div>
      ` : ''}

      ${this.cleanupStep === 'running' ? html`
        <div class="panel" data-voice-improve-running>
          <div class="suggest-bar">
            <span>${l.progress}${this.cleanupProgress && this.cleanupProgress.totalChunks > 1 ? ` (${this.cleanupProgress.chunkIndex}/${this.cleanupProgress.totalChunks} — ${this.cleanupProgress.percent}%)` : ''}</span>
            <button type="button" data-voice-improve-cancel @click=${() => void this.cancelCleanup()}>${l.cancel}</button>
          </div>
          <div class="progress-bar">
            <div class="progress-fill" style=${`width: ${this.cleanupProgress?.percent ?? 15}%`}></div>
          </div>
        </div>
      ` : ''}

      ${this.cleanupStep === 'review' && this.proposal ? html`
        <div class="panel" data-voice-improve-review>
          <div class="suggest-bar">
            <div class="row">
              <button type="button" class=${this.reviewDiffMode === 'diff' ? 'active-tab' : ''} data-voice-improve-view-diff @click=${() => { this.reviewDiffMode = 'diff'; this.requestUpdate(); }}>${l.diffMode}</button>
              <button type="button" class=${this.reviewDiffMode === 'side-by-side' ? 'active-tab' : ''} data-voice-improve-view-side @click=${() => { this.reviewDiffMode = 'side-by-side'; this.requestUpdate(); }}>${l.sideBySide}</button>
              <button type="button" class=${this.reviewEditMode ? 'active-tab' : ''} data-voice-improve-edit-toggle @click=${() => { this.reviewEditMode = !this.reviewEditMode; this.requestUpdate(); }}>${l.editThenAccept}</button>
            </div>
            <span class="notice" dir="ltr">${this.proposal.provider} · ${this.proposal.model}</span>
          </div>

          ${this.reviewEditMode ? html`
            <div class="cue-list" data-voice-improve-edit-list>
              ${this.editedCues.map((cue, idx) => html`
                <div class="cue-row">
                  <span class="cue-time">${clockTime(cue.start)}</span>
                  <textarea class="edit-area" rows=${this.proposal?.level === 'essay' ? 3 : 2} dir=${isRtlCue(cue.text) ? 'rtl' : 'ltr'} data-voice-improve-edit-input=${idx} .value=${cue.text} @input=${(e: Event) => {
                    const val = (e.target as HTMLTextAreaElement).value;
                    this.editedCues = this.editedCues.map((c, i) => (i === idx ? { ...c, text: val } : c));
                  }}></textarea>
                </div>
              `)}
            </div>
          ` : this.reviewDiffMode === 'diff' ? html`
            <div class="diff-box" data-voice-improve-diff dir=${isRtlCue(proposedText || originalText) ? 'rtl' : 'ltr'}>
              ${computeWordDiff(originalText, proposedText).map(tok =>
                tok.type === 'same'
                  ? html`<span>${tok.text} </span>`
                  : tok.type === 'add'
                    ? html`<ins class="diff-add">${tok.text} </ins>`
                    : html`<del class="diff-del">${tok.text} </del>`
              )}
            </div>
          ` : html`
            <div class="side-grid" data-voice-improve-side-by-side>
              <div class="diff-box" dir=${isRtlCue(originalText) ? 'rtl' : 'ltr'}>
                <div class="notice">${l.before}</div>
                <div>${originalText}</div>
              </div>
              <div class="diff-box" dir=${isRtlCue(proposedText) ? 'rtl' : 'ltr'}>
                <div class="notice">${l.after}</div>
                <div>${proposedText}</div>
              </div>
            </div>
          `}

          <div class="row">
            <button type="button" class="primary" data-voice-improve-accept @click=${() => void this.acceptCleanup()}>${l.accept}</button>
            <button type="button" data-voice-improve-reject @click=${() => this.rejectCleanup()}>${l.reject}</button>
          </div>
        </div>
      ` : ''}

      ${this.retranscribing ? html`<div class="notice" role="status" data-voice-transcribing>${l.transcribing} ${this.percent}${isArabic() ? '٪' : '%'}</div>` : ''}
      ${this.transcribeNote === 'unavailable' ? html`<div class="notice" role="status" data-voice-block-unavailable>${l.unavailable}</div>` : ''}
      ${this.transcribeNote === 'failed' ? html`<div class="error-msg" role="alert" data-voice-transcribe-note>${l.transcribeFailed}</div>` : ''}
      ${this.transcribeNote === 'silent' ? html`<div class="notice" role="status" data-voice-transcribe-note>${l.silent}</div>` : ''}
      ${!rec || rec.cues.length === 0
        ? ''
        : html`<div class="cue-list" data-voice-cue-list>
            ${rec.cues.map((cue, idx) => html`<div class="cue-row" data-voice-cue=${idx}>
              <button type="button" class="cue-time" data-voice-cue-seek=${cue.start} @click=${() => this.seek(cue.start)}>${clockTime(cue.start)}</button>
              <input class="cue-input" type="text" dir=${isRtlCue(cue.text) ? 'rtl' : 'ltr'} .value=${cue.text} data-voice-cue-input=${idx} @change=${(e: Event) => void this.editCue(idx, (e.target as HTMLInputElement).value)} />
            </div>`)}
          </div>`}
    </figure>`;
  }
}

let defined = false;
export function voiceNoteViewExtensions(): ExtensionType[] {
  if (!defined) {
    customElements.define('baglib-voice-note', VoiceNoteBlock);
    defined = true;
  }
  return [
    BlockViewExtension(VOICE_NOTE_FLAVOUR, unsafeStatic('baglib-voice-note')),
    SlashMenuConfigExtension('baglib:voice-note', {
      items: () => [{
        name: labels().name,
        searchAlias: ['voice', 'audio', 'record', 'صوت', 'تسجيل', 'تسجيل صوتي'],
        group: `0_${labels().group}@10` as `0_${string}@${number}`,
        when: () => Boolean(bridge?.voiceNotes?.requestRecord),
        action: () => {
          bridge?.voiceNotes?.requestRecord?.();
        },
      }],
    }),
  ];
}
