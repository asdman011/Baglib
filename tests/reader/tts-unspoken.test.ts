// KEY-889: a book no voice can speak stops at the sentence being read, instead of running to its last page.
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { useTTSAudio } from '../../src/renderer/hooks/useTTSAudio';
import { SPEECH_SETTINGS_URL } from '../../src/shared/utils/tts-text';
import { allowedExternalUrl } from '../../src/main/ipc/external-url';

type Outcome = 'spoken' | 'fails' | 'silent' | 'ends at once' | 'cut';
interface Reader { audio: ReturnType<typeof useTTSAudio>; said: string[]; shown: number[]; notices: (string | undefined)[]; play: (index: number) => Promise<void> }

/** A reader whose system voices do with each text what `outcome` says. */
async function reading(sentences: string[], voices: { lang: string; name: string; voiceURI: string }[], outcome: (text: string, turn: number) => Outcome, check: (reader: Reader) => Promise<void>) {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const saved = ['window', 'document', 'SpeechSynthesisUtterance'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  Object.defineProperty(globalThis, 'window', { value: window, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: window.document, configurable: true });
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', { value: function (this: { text: string }, text: string) { this.text = text; }, configurable: true });
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  const reader = { said: [], shown: [], notices: [] } as unknown as Reader;
  type Spoken = { text: string; onstart?: () => void; onend?: () => void; onerror?: (event: { error: string }) => void };
  Object.assign(window, { speechSynthesis: {
    getVoices: () => voices, cancel() {},
    speak: (utterance: Spoken) => {
      reader.said.push(utterance.text.trim());
      const how = outcome(utterance.text, reader.said.length);
      queueMicrotask(() => {
        if (how === 'fails') { utterance.onerror?.({ error: 'synthesis-failed' }); return; }
        if (how === 'cut') { utterance.onerror?.({ error: 'canceled' }); return; }
        if (how !== 'ends at once') utterance.onstart?.();
        utterance.onend?.();
      });
    },
  } });
  const warn = console.warn;
  console.warn = () => {};
  function Harness() {
    reader.audio = useTTSAudio({ sentences, language: 'ar', onSentenceChange: index => { reader.shown.push(index); }, onProviderNotice: (_message, kind) => { reader.notices.push(kind); } });
    return null;
  }
  const root = createRoot(window.document.getElementById('root')!);
  reader.play = async index => { await act(async () => { reader.audio.playSentence(index); await new Promise(resolve => setTimeout(resolve, 20)); }); };
  try {
    await act(async () => { root.render(createElement(Harness)); });
    await check(reader);
  } finally {
    await act(async () => { root.unmount(); });
    console.warn = warn;
    for (const [name, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globals[name]; }
    delete globals.IS_REACT_ACT_ENVIRONMENT;
  }
}

const arabicVoice = { lang: 'ar-SA', name: 'Naayf', voiceURI: 'naayf' };
const englishVoice = { lang: 'en-US', name: 'Zira', voiceURI: 'zira' };
const book = Array.from({ length: 40 }, (_, index) => `هذه الجملة من الكتاب ${index}.`);

it('two sentences in a row that cannot be spoken stop the reading at the first of them, with the reason', async () => {
  await reading(book, [arabicVoice], () => 'fails', async reader => {
    await reader.play(10);
    assert.deepEqual([reader.said.length, reader.audio.currentSentenceIndex, reader.shown.at(-1), reader.audio.playbackState], [2, 10, 10, 'paused']);
    assert.equal(reader.notices.at(-1), 'speechFailed');
    // Asked again, it tries again, stops there again and says so again.
    await reader.play(10);
    assert.deepEqual([reader.said.length, reader.audio.currentSentenceIndex, reader.notices.filter(kind => kind === 'speechFailed').length], [4, 10, 2]);
  });
});

it('one sentence that cannot be spoken is left out, and the reading goes on', async () => {
  await reading(book, [arabicVoice], (_text, turn) => turn === 3 || turn === 5 ? 'fails' : 'spoken', async reader => {
    await reader.play(0);
    assert.deepEqual([reader.said.length, reader.audio.currentSentenceIndex, reader.audio.playbackState], [40, 39, 'idle']);
    assert.ok(!reader.notices.includes('speechFailed'));
  });
});

it('without an Arabic voice an Arabic book stops where it was opened, also when another voice passes over it in silence', async () => {
  for (const how of ['fails', 'silent', 'ends at once'] as const) {
    await reading(book, [englishVoice], () => how, async reader => {
      await reader.play(7);
      assert.deepEqual([reader.said.length, reader.audio.currentSentenceIndex, reader.shown.at(-1), reader.audio.playbackState], [2, 7, 7, 'paused'], how);
      assert.deepEqual(reader.notices, ['arabicVoiceMissing'], 'said once, not twice in a moment');
    });
  }
  await reading(book, [], () => 'ends at once', async reader => {
    await reader.play(7);
    assert.deepEqual([reader.said.length, reader.audio.currentSentenceIndex], [2, 7], 'no voice at all');
  });
});

it('a last sentence that cannot be spoken says so, and speech that was cut short is not a failure', async () => {
  await reading(['جملة واحدة فقط.'], [arabicVoice], () => 'fails', async reader => {
    await reader.play(0);
    assert.deepEqual([reader.said.length, reader.audio.playbackState, reader.notices.at(-1)], [1, 'paused', 'speechFailed']);
  });
  await reading(book, [arabicVoice], () => 'cut', async reader => {
    await reader.play(0);
    assert.equal(reader.said.length, 40);
  });
});

it('a sentence counts as read when most of its letters were heard', async () => {
  const mixed = ['The narrator said قال and went on with the story.', 'Then he said نعم and that was the end of it.', 'It ends here.'];
  await reading(mixed, [englishVoice], text => /\p{Script=Arabic}/u.test(text) ? 'fails' : 'spoken', async reader => {
    await reader.play(0);
    assert.equal(reader.audio.currentSentenceIndex, 2);
  });
});

it('the button opens the speech settings of Windows and nothing else of the system', () => {
  assert.equal(SPEECH_SETTINGS_URL, 'ms-settings:speech');
  assert.equal(allowedExternalUrl(SPEECH_SETTINGS_URL), null, 'web pages still cannot ask for it');
});
