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
import type { WhisperAvailability, WhisperLanguage } from '../../../../src/shared/transcription';
import { clockTime } from '../../../../src/shared/lectures';
import { isRtlCue } from '../../../../src/shared/subtitles';
import { bridge } from '../bridge';

const isArabic = () => (bridge?.appearance?.().lang ?? document.documentElement.lang) === 'ar';
const labels = () => isArabic()
  ? {
      name: 'تسجيل صوتي',
      group: 'مصادر بغداد',
      retranscribe: 'إعادة التفريغ',
      delete: 'حذف التسجيل',
      confirmDelete: 'هل تريد حذف هذا التسجيل الصوتي وملفه نهائيًا؟',
      unavailable: 'مكوّن التفريغ الصوتي غير مثبّت — التفريغ الصوتي المحلي (Whisper) مكوّن اختياري في المثبّت.',
      empty: 'لا يوجد نص مفرّغ بعد.',
      auto: 'تلقائي',
      ar: 'العربية',
      en: 'الإنجليزية',
    }
  : {
      name: 'Voice recording',
      group: 'BagLib sources',
      retranscribe: 'Re-transcribe',
      delete: 'Delete recording',
      confirmDelete: 'Delete this voice recording and its audio file?',
      unavailable: 'Transcription component is not installed — Local speech-to-text (Whisper) is an optional installer component.',
      empty: 'No transcript text yet.',
      auto: 'Auto',
      ar: 'Arabic',
      en: 'English',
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
    .voice-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-block-end: 8px;
    }
    .voice-title {
      font-weight: 600;
      font-size: 0.9em;
    }
    .voice-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    select, button {
      font: inherit;
      font-size: 0.78em;
      padding: 2px 8px;
      border-radius: 6px;
      border: 1px solid rgba(128, 128, 128, 0.35);
      background: transparent;
      color: inherit;
      cursor: pointer;
    }
    button.danger {
      color: #e11d48;
    }
    audio {
      width: 100%;
      height: 36px;
      margin-block-end: 8px;
    }
    .cue-list {
      display: grid;
      gap: 4px;
      max-height: 220px;
      overflow-y: auto;
    }
    .cue-row {
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }
    .cue-time {
      font-family: ui-monospace, monospace;
      font-size: 0.78em;
      border: 0;
      padding: 2px 4px;
      color: #059669;
      flex-shrink: 0;
    }
    .cue-input {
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
    .cue-input:focus {
      border-bottom-color: rgba(128, 128, 128, 0.5);
    }
    .notice {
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
  private offAppearance?: () => void;
  private offVoice?: () => void;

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
    this.retranscribing = true;
    this.requestUpdate();
    try {
      const updated = await bridge.voiceNotes.retranscribe(this.record.id, {
        language: this.selectedLang,
        model: this.selectedModel || undefined,
      });
      if (updated) {
        this.record = updated;
        this.model.store.updateBlock(this.model, { transcriptText: updated.text });
      }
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

  override renderBlock() {
    const l = labels();
    const rec = this.record;
    return html`<figure class="voice-card" dir=${document.documentElement.dir || 'auto'} data-voice-block=${this.model.props.voiceId}>
      <div class="voice-header">
        <span class="voice-title">${this.model.props.title || l.name}${rec ? ` (${clockTime(Math.round(rec.durationSeconds))})` : ''}</span>
        <div class="voice-controls">
          <select data-voice-block-lang .value=${this.selectedLang} @change=${(e: Event) => { this.selectedLang = (e.target as HTMLSelectElement).value as WhisperLanguage; }}>
            <option value="auto">${l.auto}</option>
            <option value="ar">${l.ar}</option>
            <option value="en">${l.en}</option>
          </select>
          ${this.availability?.models?.length ? html`<select data-voice-block-model .value=${this.selectedModel} @change=${(e: Event) => { this.selectedModel = (e.target as HTMLSelectElement).value; }}>
            ${this.availability.models.map(m => html`<option value=${m.id}>${m.name}</option>`)}
          </select>` : ''}
          ${this.availability?.available ? html`<button type="button" data-voice-retranscribe ?disabled=${this.retranscribing} @click=${() => void this.retranscribe()}>${l.retranscribe}</button>` : ''}
          <button type="button" class="danger" data-voice-delete @click=${() => void this.removeBlock()}>${l.delete}</button>
        </div>
      </div>
      ${this.audioUrl ? html`<audio controls preload="metadata" dir="ltr" data-voice-audio src=${this.audioUrl}></audio>` : ''}
      ${this.availability && !this.availability.available ? html`<div class="notice" data-voice-block-unavailable>${l.unavailable}</div>` : ''}
      ${!rec || rec.cues.length === 0
        ? html`<div class="notice">${l.empty}</div>`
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
