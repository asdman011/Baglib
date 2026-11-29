// KEY-155: voices per language, keeping the place when the text changes, and the reading order of Arabic PDF lines.
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { segmentsFor, useTTSAudio } from '../../src/renderer/hooks/useTTSAudio';
import { relocateSentence, sentenceOfSelection } from '../../src/shared/utils/tts-text';
import { pdfLineText } from '../../src/shared/utils/rtl-line-order';

it('the language switch is obeyed, and digits alone are read in the language of the book', () => {
  const mixed = 'The verse الحمد لله is recited.';
  assert.deepEqual(segmentsFor(mixed, true).map(segment => segment.lang), ['en', 'ar', 'en']);
  assert.deepEqual(segmentsFor(mixed, false).map(segment => [segment.lang, segment.text]), [['en', mixed]]);
  assert.equal(segmentsFor('12.', true, 'en')[0].lang, 'en');
  assert.equal(segmentsFor('12.', true, 'ar')[0].lang, 'ar');
});

it('keeps the sentence being read when the text is split differently', () => {
  const before = ['Title.', 'Same.', 'One here.', 'Same.', 'Two here.', 'A long sentence that goes over two pages.'];
  assert.equal(relocateSentence(before, 3, ['New first page.', ...before]), 4, 'with its neighbours, not the first of the same words');
  assert.equal(relocateSentence(before, 5, ['Title.', 'A long sentence that goes', 'over two pages.']), 1);
  assert.equal(relocateSentence(before, 5, ['Nothing.', 'Alike.']), 1);
  assert.equal(relocateSentence([], 0, before), 0);
});

it('a selection is read from the sentence it begins in', () => {
  const sentences = ['First one.', 'The second, broken over lines, ends here.', 'قالَ رسولُ الله.', 'Last.'];
  assert.equal(sentenceOfSelection(sentences, 'broken\nover  lines'), 1);
  assert.equal(sentenceOfSelection(sentences, 'ends here. قالَ رسول'.replace('رسول', 'رسولُ')), 1);
  assert.equal(sentenceOfSelection(sentences, 'رسولُ'), 2);
  assert.equal(sentenceOfSelection(sentences, 'The second, broken over lines, then something else'), 1);
  assert.equal(sentenceOfSelection(sentences, 'nowhere'), -1);
  assert.equal(sentenceOfSelection(sentences, ' … '), -1);
});

it('puts the pieces of an Arabic PDF line in reading order and leaves other lines alone', () => {
  const piece = (str: string, x: number, width = str.length * 5) => ({ str, x, width });
  // Drawn left to right: the page shows "الحمد لله، 15 مرة (Surah One)" from the right.
  assert.equal(pdfLineText([piece('(', 60, 4), piece('Surah', 65), piece(' ', 90, 3), piece('One', 94, 15), piece(')', 110, 4), piece(' ', 115, 3), piece('مرة', 120, 15), piece(' ', 136, 3), piece('15', 140, 10), piece(' ', 151, 3), piece('،', 155, 3), piece('لله', 160, 15), piece(' ', 176, 3), piece('مد', 180, 10), piece('الح', 190, 15)]).replace(/[()]/g, ''), 'الحمد لله، 15 مرة Surah One');
  assert.equal(pdfLineText([piece('سُورَة', 0)]), 'سُورَة');
  const english = [piece('See ', 0, 20), piece('الله', 20, 20), piece(' in the index', 40, 60)];
  assert.equal(pdfLineText(english), 'See الله in the index');
  // A mark drawn on its own stays with its letters.
  assert.equal(pdfLineText([piece('قال', 10, 15), piece('َ', 12, 1), piece(' ', 26, 3), piece('زيد', 30, 15)]), 'زيد قالَ');
});

it('an English sentence after an Arabic one gets its own voice back, and a missing Arabic voice is said once', async () => {
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  const saved = ['window', 'document', 'SpeechSynthesisUtterance'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  Object.defineProperty(globalThis, 'window', { value: window, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: window.document, configurable: true });
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', { value: function (this: { text: string }, text: string) { this.text = text; }, configurable: true });
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  const spoken: { text: string; lang?: string; onend?: () => void }[] = [];
  const requests: { text: string }[] = [];
  const context = { state: 'running', currentTime: 0, destination: {}, resume: async () => {}, suspend: async () => {}, close: async () => {}, createGain: () => ({ connect() {}, gain: { value: 1 } }) };
  Object.assign(window, {
    AudioContext: function () { return context; },
    speechSynthesis: { getVoices: () => [{ lang: 'en-US', name: 'Zira', voiceURI: 'zira' }], speak: (utterance: { text: string }) => spoken.push(utterance), cancel() {} },
    electronAPI: { audio: { tts: {
      getVoices: async () => [], getStatus: async () => ({ available: true }), stop: async () => {},
      synthesize: async (request: { text: string; jobId: string }) => { requests.push(request); return { jobId: request.jobId }; },
      onChunk: () => () => {}, onComplete: () => () => {}, onError: () => () => {},
    } } },
  });
  const notices: (string | undefined)[] = [];
  let audio!: ReturnType<typeof useTTSAudio>;
  let sentences = ['قال رسول الله.', 'The English line.', 'وقال أيضا.'];
  function Harness() { audio = useTTSAudio({ sentences, language: 'en', onProviderNotice: (_message, kind) => { notices.push(kind); } }); return null; }
  const root = createRoot(window.document.getElementById('root')!);
  try {
    await act(async () => { root.render(createElement(Harness)); });
    await act(async () => { audio.playSentence(0); });
    assert.deepEqual([spoken.length, spoken[0].lang, notices.join()], [1, 'ar-SA', 'arabicVoiceMissing']);
    await act(async () => { spoken[0].onend!(); });
    assert.deepEqual([spoken.length, requests.map(request => request.text).join()], [1, 'The English line.'], 'Pocket TTS, not the system voice');
    // The text changes while reading: the place moves with the sentence.
    sentences = ['Recognised later.', ...sentences];
    await act(async () => { root.render(createElement(Harness)); });
    assert.deepEqual([audio.currentSentenceIndex, audio.sentences.length], [2, 4]);
    await act(async () => { audio.playSentence(3); });
    assert.equal(notices.length, 1, 'said once');
  } finally {
    await act(async () => { root.unmount(); });
    for (const [name, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globals[name]; }
    delete globals.IS_REACT_ACT_ENVIRONMENT;
  }
});
