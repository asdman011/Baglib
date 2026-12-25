import { RangeSetBuilder, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { NOTE_PICTURE_SOURCE, readPicture, type NotePicture } from '../../../shared/note-pictures';
import { hidePicture, showPicture } from '../../libs/note-pictures';
import { localAssetUrl } from '../../utils/file-path-helper';

/**
 * KEY-821: in the note box a picture is seen as a picture and a recording can be played, instead of the text that names them.
 * Each is one piece for the cursor: Backspace takes it out whole.
 */
class PictureWidget extends WidgetType {
  constructor(readonly picture: NotePicture, readonly missing: string) { super(); }
  eq(other: PictureWidget) { return other.picture.id === this.picture.id && other.picture.width === this.picture.width && other.picture.height === this.picture.height && other.picture.caption === this.picture.caption; }
  toDOM(view: EditorView) {
    const place = document.createElement('span');
    place.className = 'cm-note-picture';
    place.dataset.notePicture = this.picture.id;
    void showPicture(this.picture.id).then(url => {
      if (url) {
        const image = document.createElement('img');
        image.alt = this.picture.caption;
        image.onload = () => view.requestMeasure();
        image.src = url;
        place.replaceChildren(image);
      } else place.textContent = this.missing;
    });
    return place;
  }
  destroy() { hidePicture(this.picture.id); }
}

class VoiceWidget extends WidgetType {
  constructor(readonly id: string, readonly name: string) { super(); }
  eq(other: VoiceWidget) { return other.id === this.id && other.name === this.name; }
  toDOM() {
    const place = document.createElement('span');
    place.className = 'cm-note-voice';
    place.dataset.noteVoicePlayer = this.id;
    const sound = document.createElement('audio');
    sound.controls = true;
    sound.preload = 'metadata';
    sound.setAttribute('controlsList', 'nodownload noplaybackrate');
    sound.setAttribute('aria-label', this.name);
    void window.electronAPI?.voiceNotes?.getAudioPath?.(this.id).then(path => { if (path) sound.src = localAssetUrl(path); }).catch(() => {});
    place.append(sound);
    return place;
  }
  destroy(place: HTMLElement) { place.querySelector('audio')?.pause(); }
  ignoreEvent() { return true; }
}

const VOICE = String.raw`!\[\[voice:([0-9a-f-]{36})(?:\|([^\]\n]*))?\]\]`;

export interface MediaPiece { from: number; to: number; picture?: NotePicture; voice?: { id: string; name: string } }
/** The pictures and recordings a line of a note names, in their order. */
export function mediaInLine(text: string): MediaPiece[] {
  return [...text.matchAll(new RegExp(`${NOTE_PICTURE_SOURCE}|${VOICE}`, 'giu'))].map(match => ({
    from: match.index, to: match.index + match[0].length,
    ...(match[2] !== undefined ? { picture: readPicture(match[1], match[2]) } : { voice: { id: match[3], name: match[4] ?? '' } }),
  }));
}

function build(view: EditorView, missing: string): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    for (let at = from; at <= to;) {
      const line = view.state.doc.lineAt(at);
      for (const piece of mediaInLine(line.text)) builder.add(line.from + piece.from, line.from + piece.to, Decoration.replace({ widget: piece.picture ? new PictureWidget(piece.picture, missing) : new VoiceWidget(piece.voice!.id, piece.voice!.name) }));
      at = line.to + 1;
    }
  }
  return builder.finish();
}

export function noteMediaPreview(missing: string): Extension {
  const plugin = ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = build(view, missing); }
    update(update: ViewUpdate) { if (update.docChanged || update.viewportChanged) this.decorations = build(update.view, missing); }
  }, { decorations: value => value.decorations, provide: value => EditorView.atomicRanges.of(view => view.plugin(value)?.decorations ?? Decoration.none) });
  return [plugin, EditorView.theme({
    '.cm-note-picture': { display: 'inline-block', maxWidth: '100%', verticalAlign: 'middle', color: 'var(--text-muted)', fontSize: '14px' },
    '.cm-note-picture img': { display: 'block', maxWidth: '100%', maxHeight: '180px', width: 'auto', height: 'auto', borderRadius: '8px', margin: '4px 0' },
    '.cm-note-voice': { display: 'inline-block', width: '100%', verticalAlign: 'middle' },
    '.cm-note-voice audio': { display: 'block', width: '100%', height: '36px', margin: '4px 0' },
  })];
}
