/**
 * Baglib — Audio & Multilingual TTS Playback Hook (KEY-145)
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import type {
  TTSPlaybackState,
  TTSVoice,
  TTSConfig,
  TTSUtteranceSegment,
  AudiobookPairingData,
  SmilMediaOverlay,
  SmilPar,
} from '../../shared/types/audio';
import { segmentMixedTextForTTS, detectDominantLanguage } from '../../shared/utils/tts-language-segmenter';
import type { PocketTTSLanguage, TTSProviderAudioChunk } from '../../shared/types/tts-provider';
import { POCKET_TTS_LANGUAGES } from '../../shared/types/tts-provider';
import { relocateSentence, segmentTextIntoSentences } from '../../shared/utils/tts-text';
import { rescheduleSounds, type ScheduledSound } from '../../shared/audio-schedule';
import { STUDY_PAUSE_EVENT } from '../../shared/study-rhythm';

export type TTSProviderNoticeKind = 'unavailable' | 'arabicUnsupported' | 'arabicVoiceMissing' | 'playbackFallback' | 'speechFailed';

/** With automatic switching off, a sentence is read whole, in the voice of its main language. */
export function segmentsFor(text: string, autoSwitch: boolean, bookLanguage = 'en'): TTSUtteranceSegment[] {
  // A sentence of digits or signs only is read in the book's own language.
  const base = bookLanguage.toLowerCase().startsWith('ar') ? 'ar' : 'en';
  if (autoSwitch) return segmentMixedTextForTTS(text, base);
  return [{ text, lang: detectDominantLanguage(text, base) === 'ar' ? 'ar' : 'en', startIndex: 0, endIndex: text.length }];
}

export interface UseTTSAudioOptions {
  bookId?: string;
  initialText?: string;
  /** The book's sentences, when the caller already has them; they win over `initialText`. */
  sentences?: string[];
  language?: string;
  onSentenceChange?: (sentenceIndex: number, text: string) => void;
  onOverlayParChange?: (par: SmilPar | null) => void;
  onProviderNotice?: (message: string, kind?: TTSProviderNoticeKind) => void;
}

export function useTTSAudio(options: UseTTSAudioOptions = {}) {
  const { bookId, initialText = '', sentences: givenSentences, language = 'en' } = options;
  const callbacksRef = useRef({
    onSentenceChange: options.onSentenceChange,
    onOverlayParChange: options.onOverlayParChange,
    onProviderNotice: options.onProviderNotice,
  });
  useEffect(() => {
    callbacksRef.current = {
      onSentenceChange: options.onSentenceChange,
      onOverlayParChange: options.onOverlayParChange,
      onProviderNotice: options.onProviderNotice,
    };
  }, [options.onSentenceChange, options.onOverlayParChange, options.onProviderNotice]);
  const onSentenceChange = useCallback((sentenceIndex: number, text: string) => {
    callbacksRef.current.onSentenceChange?.(sentenceIndex, text);
  }, []);
  const onOverlayParChange = useCallback((par: SmilPar | null) => {
    callbacksRef.current.onOverlayParChange?.(par);
  }, []);
  const onProviderNotice = useCallback((message: string, kind?: TTSProviderNoticeKind) => {
    callbacksRef.current.onProviderNotice?.(message, kind);
  }, []);

  // Playback state
  const [playbackState, setPlaybackState] = useState<TTSPlaybackState>('idle');
  const [playbackMode, setPlaybackMode] = useState<'tts' | 'audiobook' | 'smil'>('tts');

  // Text & Sentences
  const [sentences, setSentences] = useState<string[]>([]);
  const [currentSentenceIndex, setCurrentSentenceIndex] = useState<number>(0);
  const [currentSegmentIndex, setCurrentSegmentIndex] = useState<number>(0);
  const [activeWord, setActiveWord] = useState<string>('');

  // Audio / Audiobook state
  const [audiobookPairing, setAudiobookPairing] = useState<AudiobookPairingData | null>(null);
  const [currentAudioFileIndex, setCurrentAudioFileIndex] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);

  // EPUB 3 Media Overlay SMIL state
  const [activeSmilOverlay, setActiveSmilOverlay] = useState<SmilMediaOverlay | null>(null);
  const [activeSmilPar, setActiveSmilPar] = useState<SmilPar | null>(null);

  // TTS Config & Voices
  const [voices, setVoices] = useState<TTSVoice[]>([]);
  const [config, setConfig] = useState<TTSConfig>({
    rate: 1.0,
    pitch: 1.0,
    volume: 1.0,
    autoLanguageSwitch: true,
  });

  // Sleep Timer
  const [sleepRemainingSeconds, setSleepRemainingSeconds] = useState<number | null>(null);

  // Refs
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const synthRef = useRef<SpeechSynthesis | null>(null);
  const isPlayingRef = useRef<boolean>(false);
  const sleepTimerRef = useRef<NodeJS.Timeout | null>(null);
  const utteranceQueueRef = useRef<SpeechSynthesisUtterance[]>([]);
  const sentencesRef = useRef<string[]>([]);
  const currentSentenceRef = useRef(0);
  const configRef = useRef(config);
  const pocketContextRef = useRef<AudioContext | null>(null);
  const pocketGainRef = useRef<GainNode | null>(null);
  const pocketSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const pocketSoundsRef = useRef<Map<AudioBufferSourceNode, ScheduledSound>>(new Map());
  /** What a system voice says now; `done` is how much of the segment it has reached. An older number is no longer heard. */
  const speechRef = useRef<{ number: number; segments: TTSUtteranceSegment[]; index: number; sentence: number; done: number } | null>(null);
  const speechNumberRef = useRef(0);
  const pocketJobRef = useRef<string | null>(null);
  const pocketJobCompleteRef = useRef(false);
  const pocketNextPlayTimeRef = useRef(0);
  const pocketUnavailableRef = useRef(false);
  const pocketPlayRef = useRef<(sentenceIdx: number) => void>(() => undefined);
  const playTTSRef = useRef<(sentenceIdx: number) => void>(() => undefined);
  const arabicNoticeRef = useRef(false);
  /** KEY-889: how many letters of this sentence a system voice said, and how many it could not. */
  const saidRef = useRef({ heard: 0, unheard: 0, failed: false, noArabicVoice: false });
  /** The sentence that could not be spoken just before this one. */
  const unheardRef = useRef<{ index: number; text: string } | null>(null);
  const voiceNoticeAtRef = useRef(-Infinity);
  const pocketPrefetchRef = useRef<{ index: number; text: string; jobId: string; chunks: TTSProviderAudioChunk[]; complete: boolean } | null>(null);
  const pocketChunkRef = useRef<(chunk: TTSProviderAudioChunk) => void>(() => undefined);
  const pocketSessionRef = useRef(0);

  const cancelPocketQueue = useCallback(() => {
    pocketSessionRef.current++;
    const ttsApi = window.electronAPI?.audio?.tts;
    const prefetched = pocketPrefetchRef.current;
    pocketPrefetchRef.current = null;
    if (prefetched) ttsApi?.stop(prefetched.jobId).catch(() => undefined);
    if (pocketJobRef.current) ttsApi?.stop(pocketJobRef.current).catch(() => undefined);
    pocketJobRef.current = null;
    pocketJobCompleteRef.current = false;
    for (const source of pocketSourcesRef.current) {
      source.onended = null;
      try { source.stop(); } catch {}
    }
    pocketSourcesRef.current.clear();
    pocketSoundsRef.current.clear();
    pocketNextPlayTimeRef.current = 0;
  }, []);

  const prefetchPocketSentence = useCallback((index: number) => {
    const ttsApi = window.electronAPI?.audio?.tts;
    const text = sentencesRef.current[index];
    if (!ttsApi || !text || pocketPrefetchRef.current) return;
    if (segmentsFor(text, configRef.current.autoLanguageSwitch, language).some((segment) => segment.lang === 'ar')) return;
    const jobId = crypto.randomUUID();
    const entry = { index, text, jobId, chunks: [] as TTSProviderAudioChunk[], complete: false };
    pocketPrefetchRef.current = entry;
    void ttsApi.synthesize({
      jobId,
      text,
      language: (detectDominantLanguage(text, language) || language) as PocketTTSLanguage,
      voiceId: configRef.current.voiceEn?.startsWith('pocket:') ? configRef.current.voiceEn : undefined,
    }).catch(() => {
      if (pocketPrefetchRef.current === entry) pocketPrefetchRef.current = null;
    });
  }, [language]);

  useEffect(() => {
    sentencesRef.current = sentences;
  }, [sentences]);

  useEffect(() => {
    currentSentenceRef.current = currentSentenceIndex;
  }, [currentSentenceIndex]);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  // Split text into readable sentences
  const splitSentences = useCallback((raw: string): string[] => {
    return segmentTextIntoSentences(raw).map((sentence) => sentence.text);
  }, []);

  // Initialize sentences when initialText changes
  const [previousNarrationText, setPreviousNarrationText] = useState<readonly unknown[] | null>(null);
  const inputsNarrationText = [initialText, givenSentences, splitSentences];
  if (previousNarrationText === null || inputsNarrationText.some((value, index) => !Object.is(value, previousNarrationText[index]))) {
    setPreviousNarrationText(inputsNarrationText);
    const next = givenSentences ?? (initialText ? splitSentences(initialText) : []);
    if (next.length) {
      // The text can change while it is being read (a resized EPUB, pages just recognised): keep the place.
      const reading = playbackState === 'playing' || playbackState === 'buffering' || playbackState === 'paused';
      setSentences(next);
      setCurrentSentenceIndex(reading ? relocateSentence(sentences, currentSentenceIndex, next) : 0);
    }
  }
  useEffect(() => { sentencesRef.current = sentences; }, [sentences]);

  // Load available speech synthesis voices
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      synthRef.current = window.speechSynthesis;

      const updateVoices = () => {
        const rawVoices = window.speechSynthesis.getVoices();
        const mapped: TTSVoice[] = rawVoices.map((v) => ({
          id: v.voiceURI || v.name,
          name: v.name,
          lang: v.lang,
          isDefault: v.default,
          localService: v.localService,
          provider: 'browser',
        }));
        setVoices((previous) => [...previous.filter((voice) => voice.provider === 'pocket-tts'), ...mapped]);

        // Auto-select preferred Arabic & English voices if not yet configured
        const arVoice = mapped.find((v) => v.lang.toLowerCase().startsWith('ar'));

        setConfig((prev) => ({
          ...prev,
          voiceAr: prev.voiceAr || arVoice?.id,
          voiceEn: prev.voiceEn || 'pocket:alba',
        }));
      };

      updateVoices();
      if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = updateVoices;
      }
    }
  }, []);

  useEffect(() => {
    const ttsApi = typeof window !== 'undefined' ? window.electronAPI?.audio?.tts : undefined;
    if (!ttsApi) return;

    let mounted = true;
    Promise.all([ttsApi.getVoices(), ttsApi.getStatus()])
      .then(([pocketVoices, status]) => {
        if (!mounted) return;
        const mapped = (pocketVoices || []).map((voice: TTSVoice) => ({ ...voice, provider: 'pocket-tts' as const }));
        setVoices((previous) => [...mapped, ...previous.filter((voice) => voice.provider !== 'pocket-tts')]);
        if (!status?.available && status?.message && status.message !== 'Pocket TTS has not been initialized.') {
          onProviderNotice?.(status.message);
        }
      })
      .catch((error) => onProviderNotice?.(error instanceof Error ? error.message : String(error)));

    return () => {
      mounted = false;
    };
  }, [onProviderNotice]);

  // Two sentences in a row that no voice could speak: wait at the first of them, instead of running to the end of the book.
  const stopUnheard = useCallback((index: number, noArabicVoice: boolean) => {
    speechNumberRef.current++;
    speechRef.current = null;
    unheardRef.current = null;
    isPlayingRef.current = false;
    setPlaybackState('paused');
    setActiveWord('');
    currentSentenceRef.current = index;
    setCurrentSentenceIndex(index);
    onSentenceChange(index, sentencesRef.current[index]);
    // Said a moment ago, when the reading began.
    if (noArabicVoice && performance.now() - voiceNoticeAtRef.current < 4000) return;
    if (noArabicVoice) onProviderNotice('No Arabic system voice is installed.', 'arabicVoiceMissing');
    else onProviderNotice('No system voice could speak the text.', 'speechFailed');
  }, [onSentenceChange, onProviderNotice]);

  // Handle SpeechSynthesis segment execution
  const speakSegment = useCallback(
    function speakSegment(segments: TTSUtteranceSegment[], segIdx: number, sentenceIdx: number, from = 0) {
      if (!synthRef.current || !isPlayingRef.current) return;
      const config = configRef.current;
      // A sentence that was cut short must not go on in the background beside the one asked for.
      const number = ++speechNumberRef.current;
      if (segIdx >= segments.length) {
        const said = saidRef.current, before = unheardRef.current;
        const ends = currentSentenceRef.current + 1 >= sentencesRef.current.length;
        if (!said.failed || said.heard > said.unheard) unheardRef.current = null;
        else if (before || ends) {
          stopUnheard(before && sentencesRef.current[before.index] === before.text ? before.index : sentenceIdx, said.noArabicVoice);
          return;
        } else unheardRef.current = { index: sentenceIdx, text: sentencesRef.current[sentenceIdx] };
        // Move to next sentence
        // Through playTTS, so an English sentence after an Arabic one gets its own voice back.
        const nextSentenceIdx = currentSentenceRef.current + 1;
        if (nextSentenceIdx < sentencesRef.current.length) {
          playTTSRef.current(nextSentenceIdx);
        } else {
          setPlaybackState('idle');
          isPlayingRef.current = false;
        }
        return;
      }

      setCurrentSegmentIndex(segIdx);
      const seg = segments[segIdx];
      const text = seg.text.slice(from);
      const utterance = new SpeechSynthesisUtterance(text);
      speechRef.current = { number, segments, index: segIdx, sentence: sentenceIdx, done: from };
      if (segIdx === 0 && from === 0) saidRef.current = { heard: 0, unheard: 0, failed: false, noArabicVoice: false };
      let started = from > 0, noArabicVoice = false;
      const goOn = (heard: boolean) => {
        if (!isPlayingRef.current || speechNumberRef.current !== number) return;
        const letters = seg.text.match(/\p{L}/gu)?.length ?? 0, said = saidRef.current;
        if (heard) said.heard += letters;
        else { said.unheard += letters; said.failed = true; said.noArabicVoice ||= noArabicVoice; }
        speakSegment(segments, segIdx + 1, sentenceIdx);
      };

      utterance.rate = config.rate;
      utterance.pitch = config.pitch;
      utterance.volume = config.volume;

      // Select voice based on segment language
      const allVoices = window.speechSynthesis.getVoices();
      if (seg.lang === 'ar') {
        const arV = allVoices.find((v) => v.voiceURI === config.voiceAr) ?? allVoices.find((v) => v.lang.toLowerCase().startsWith('ar'));
        if (arV) utterance.voice = arV;
        utterance.lang = arV?.lang || 'ar-SA';
        noArabicVoice = !arV;
      } else {
        const enV = allVoices.find((v) => (config.voiceEn ? v.voiceURI === config.voiceEn : v.lang.startsWith('en')));
        if (enV) utterance.voice = enV;
        utterance.lang = enV?.lang || 'en-US';
      }

      utterance.onstart = () => { started = true; };
      utterance.onboundary = (e) => {
        started = true;
        if (e.name === 'word') {
          if (speechRef.current?.number === number) speechRef.current.done = from + e.charIndex;
          const word = text.substring(e.charIndex, e.charIndex + (e.charLength || 6));
          setActiveWord(word.trim());
        }
      };

      // A voice of another language ends an Arabic text without a sound, and a sentence no voice took ends before it starts.
      utterance.onend = () => goOn(started && !(noArabicVoice && allVoices.length > 0));

      utterance.onerror = (e) => {
        const cut = e.error === 'canceled' || e.error === 'interrupted';
        if (!cut) console.warn('[useTTSAudio] SpeechSynthesis error:', e);
        goOn(cut);
      };

      synthRef.current.speak(utterance);
    },
    [stopUnheard]
  );

  // Play TTS
  const playTTS = useCallback(
    (sentenceIdx = currentSentenceIndex) => {
      const sentenceList = sentencesRef.current;
      if (sentenceIdx < 0 || sentenceIdx >= sentenceList.length) return;
      speechNumberRef.current++;
      speechRef.current = null;
      const sentenceSegments = segmentsFor(sentenceList[sentenceIdx], configRef.current.autoLanguageSwitch, language);
      const hasArabic = sentenceSegments.some((segment) => segment.lang === 'ar');
      if (!hasArabic && window.electronAPI?.audio?.tts && !pocketUnavailableRef.current) {
        if (synthRef.current?.speaking) synthRef.current.cancel();
        pocketPlayRef.current(sentenceIdx);
        return;
      }
      if (!synthRef.current) return;
      synthRef.current.cancel();
      if (hasArabic && !arabicNoticeRef.current) {
        arabicNoticeRef.current = true;
        const arabicVoice = window.speechSynthesis.getVoices().some((voice) => voice.lang.toLowerCase().startsWith('ar') || voice.voiceURI === configRef.current.voiceAr);
        if (!arabicVoice) voiceNoticeAtRef.current = performance.now();
        onProviderNotice?.(arabicVoice ? 'Arabic is read with a system voice.' : 'No Arabic system voice is installed.', arabicVoice ? 'arabicUnsupported' : 'arabicVoiceMissing');
      }

      isPlayingRef.current = true;
      setPlaybackState('playing');
      setPlaybackMode('tts');
      setCurrentSentenceIndex(sentenceIdx);
      currentSentenceRef.current = sentenceIdx;

      onSentenceChange?.(sentenceIdx, sentenceList[sentenceIdx]);
      speakSegment(sentenceSegments, 0, sentenceIdx);
    },
    [currentSentenceIndex, speakSegment, onSentenceChange, onProviderNotice]
  );
  useEffect(() => { playTTSRef.current = playTTS; }, [playTTS]);

  const getPocketAudioContext = useCallback(() => {
    if (typeof window === 'undefined') return null;
    if (!pocketContextRef.current) {
      const AudioContextConstructor = (window).AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextConstructor) return null;
      pocketContextRef.current = new AudioContextConstructor();
    }
    const context = pocketContextRef.current;
    if (!context) return null;
    if (!pocketGainRef.current) {
      pocketGainRef.current = context.createGain();
      pocketGainRef.current.connect(context.destination);
      pocketGainRef.current.gain.value = configRef.current.volume;
    }
    return context;
  }, []);

  const finishPocketSentence = useCallback(() => {
    if (!isPlayingRef.current || !pocketJobCompleteRef.current) return;
    pocketJobRef.current = null;
    pocketJobCompleteRef.current = false;
    unheardRef.current = null;
    const nextIndex = currentSentenceRef.current + 1;
    if (nextIndex < sentencesRef.current.length) {
      currentSentenceRef.current = nextIndex;
      setCurrentSentenceIndex(nextIndex);
      onSentenceChange?.(nextIndex, sentencesRef.current[nextIndex]);
      playTTSRef.current(nextIndex);
      return;
    }
    setPlaybackState('idle');
    isPlayingRef.current = false;
  }, [onSentenceChange]);

  const startSoundRef = useRef<(context: AudioContext, buffer: AudioBuffer, sound: ScheduledSound) => void>(() => undefined);
  useEffect(() => {
    startSoundRef.current = (context, buffer, sound) => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = sound.rate;
      source.connect(pocketGainRef.current || context.destination);
      source.start(sound.startAt, sound.offset);
      pocketSourcesRef.current.add(source);
      pocketSoundsRef.current.set(source, sound);
      source.onended = () => {
        pocketSourcesRef.current.delete(source);
        pocketSoundsRef.current.delete(source);
        if (pocketJobCompleteRef.current && pocketSourcesRef.current.size === 0) finishPocketSentence();
      };
    };
  }, [finishPocketSentence]);

  const playPocketSentence = useCallback(
    async (sentenceIdx: number) => {
      const ttsApi = window.electronAPI?.audio?.tts;
      const sentenceList = sentencesRef.current;
      if (!ttsApi || !sentenceList[sentenceIdx]) return;
      const detected = detectDominantLanguage(sentenceList[sentenceIdx], language);
      const pocketLanguage = (POCKET_TTS_LANGUAGES.includes(detected as PocketTTSLanguage)
        ? detected
        : language) as PocketTTSLanguage;
      const context = getPocketAudioContext();
      if (!context) {
        pocketUnavailableRef.current = true;
        onProviderNotice?.('Pocket TTS audio playback is unavailable in this environment. Using browser speech instead.', 'playbackFallback');
        isPlayingRef.current = true;
        setPlaybackState('playing');
        setPlaybackMode('tts');
        setCurrentSentenceIndex(sentenceIdx);
        onSentenceChange?.(sentenceIdx, sentenceList[sentenceIdx]);
        speakSegment(segmentsFor(sentenceList[sentenceIdx], configRef.current.autoLanguageSwitch, language), 0, sentenceIdx);
        return;
      }
      const session = pocketSessionRef.current;
      if (context.state === 'suspended') await context.resume();
      if (session !== pocketSessionRef.current) return;
      if (pocketJobRef.current) await ttsApi.stop(pocketJobRef.current);

      isPlayingRef.current = true;
      setPlaybackState('buffering');
      setPlaybackMode('tts');
      setCurrentSentenceIndex(sentenceIdx);
      currentSentenceRef.current = sentenceIdx;
      setCurrentTime(0);
      setDuration(0);
      onSentenceChange?.(sentenceIdx, sentenceList[sentenceIdx]);
      pocketNextPlayTimeRef.current = Math.max(context.currentTime + 0.03, pocketNextPlayTimeRef.current);
      pocketJobCompleteRef.current = false;

      const prefetched = pocketPrefetchRef.current;
      if (prefetched && (prefetched.index !== sentenceIdx || prefetched.text !== sentenceList[sentenceIdx])) {
        // Prepared for a sentence that is no longer next.
        pocketPrefetchRef.current = null;
        ttsApi.stop(prefetched.jobId).catch(() => undefined);
      } else if (prefetched) {
        pocketPrefetchRef.current = null;
        pocketJobRef.current = prefetched.jobId;
        for (const chunk of prefetched.chunks) pocketChunkRef.current(chunk);
        pocketJobCompleteRef.current = prefetched.complete;
        if (prefetched.complete) {
          prefetchPocketSentence(sentenceIdx + 1);
          if (pocketSourcesRef.current.size === 0) finishPocketSentence();
        }
        return;
      }

      try {
        const jobId = crypto.randomUUID();
        pocketJobRef.current = jobId;
        await ttsApi.synthesize({
          jobId,
          text: sentenceList[sentenceIdx],
          language: pocketLanguage,
          voiceId: configRef.current.voiceEn?.startsWith('pocket:') ? configRef.current.voiceEn : undefined,
        });
        if (session !== pocketSessionRef.current) await ttsApi.stop(jobId);
      } catch (error) {
        if (session !== pocketSessionRef.current) return;
        setPlaybackState('idle');
        isPlayingRef.current = false;
        onProviderNotice?.(error instanceof Error ? error.message : String(error));
      }
    },
    [getPocketAudioContext, language, onProviderNotice, onSentenceChange, speakSegment, prefetchPocketSentence, finishPocketSentence]
  );

  useEffect(() => {
    pocketPlayRef.current = playPocketSentence;
  }, [playPocketSentence]);

  useEffect(() => {
    const ttsApi = typeof window !== 'undefined' ? window.electronAPI?.audio?.tts : undefined;
    if (!ttsApi) return;

    const decodeChunk = (chunk: TTSProviderAudioChunk) => {
      const prefetched = pocketPrefetchRef.current;
      if (prefetched?.jobId === chunk.jobId) {
        if (chunk.pcmBase64) prefetched.chunks.push(chunk);
        return;
      }
      if (chunk.jobId !== pocketJobRef.current || !chunk.pcmBase64) return;
      const context = getPocketAudioContext();
      if (!context) return;
      const bytes = Uint8Array.from(atob(chunk.pcmBase64), (value) => value.charCodeAt(0));
      const samples = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
      const frameCount = Math.floor(samples.length / chunk.channels);
      const buffer = context.createBuffer(chunk.channels, frameCount, chunk.sampleRate);
      for (let channel = 0; channel < chunk.channels; channel++) {
        const output = buffer.getChannelData(channel);
        for (let frame = 0; frame < frameCount; frame++) {
          output[frame] = samples[frame * chunk.channels + channel] / 32768;
        }
      }
      const startAt = Math.max(context.currentTime + 0.02, pocketNextPlayTimeRef.current);
      const rate = configRef.current.rate;
      startSoundRef.current(context, buffer, { startAt, offset: 0, duration: buffer.duration, rate });
      pocketNextPlayTimeRef.current = startAt + buffer.duration / rate;
      if (isPlayingRef.current) setPlaybackState('playing');
      setDuration((value) => value + buffer.duration / rate);
    };
    pocketChunkRef.current = decodeChunk;

    const onComplete = ({ jobId }: { jobId: string }) => {
      if (pocketPrefetchRef.current?.jobId === jobId) {
        pocketPrefetchRef.current.complete = true;
        return;
      }
      if (jobId !== pocketJobRef.current) return;
      pocketJobCompleteRef.current = true;
      prefetchPocketSentence(currentSentenceRef.current + 1);
      const context = getPocketAudioContext();
      if (!context || pocketSourcesRef.current.size === 0) {
        finishPocketSentence();
        return;
      }
    };

    const onError = ({ jobId, message }: { jobId: string; message: string }) => {
      if (pocketPrefetchRef.current?.jobId === jobId) {
        pocketPrefetchRef.current = null;
        return;
      }
      if (jobId !== pocketJobRef.current) return;
      const failedSentenceIndex = currentSentenceRef.current;
      cancelPocketQueue();
      pocketJobRef.current = null;
      pocketJobCompleteRef.current = false;
      pocketUnavailableRef.current = true;
      setPlaybackState('idle');
      isPlayingRef.current = false;
      onProviderNotice?.(message, 'playbackFallback');
      if (synthRef.current && sentencesRef.current[failedSentenceIndex]) {
        isPlayingRef.current = true;
        setPlaybackState('playing');
        setPlaybackMode('tts');
        setCurrentSentenceIndex(failedSentenceIndex);
        onSentenceChange?.(failedSentenceIndex, sentencesRef.current[failedSentenceIndex]);
        speakSegment(segmentsFor(sentencesRef.current[failedSentenceIndex], configRef.current.autoLanguageSwitch, language), 0, failedSentenceIndex);
      }
    };

    const removeChunk = ttsApi.onChunk(decodeChunk);
    const removeComplete = ttsApi.onComplete(onComplete);
    const removeError = ttsApi.onError(onError);
    return () => {
      removeChunk();
      removeComplete();
      removeError();
    };
  }, [finishPocketSentence, getPocketAudioContext, onProviderNotice, onSentenceChange, speakSegment, prefetchPocketSentence, cancelPocketQueue]);

  // Audio element setup for Audiobook & SMIL
  const getOrCreateAudioElement = useCallback(() => {
    if (!audioRef.current && typeof window !== 'undefined' && typeof Audio !== 'undefined') {
      const audio = new Audio();
      audioRef.current = audio;


    }
    return audioRef.current;
  }, []);

  // Play specific audio file by index
  const playAudioFile = useCallback(
    (fileIndex: number, startSeconds = 0) => {
      if (!audiobookPairing || fileIndex >= audiobookPairing.audioFiles.length) return;
      const audio = getOrCreateAudioElement();
      if (!audio) return;

      const file = audiobookPairing.audioFiles[fileIndex];
      setCurrentAudioFileIndex(fileIndex);

      // Handle custom streaming scheme for local files or web URL
      let src = file.path;
      if (!src.startsWith('http') && !src.startsWith('baglib-asset://')) {
        src = `baglib-asset://${encodeURIComponent(file.path.replace(/\\/g, '/'))}`;
      }

      audio.src = src;
      audio.playbackRate = config.rate;
      audio.currentTime = startSeconds;

      isPlayingRef.current = true;
      setPlaybackState('buffering');
      setPlaybackMode('audiobook');

      audio
        .play()
        .then(() => {
          setPlaybackState('playing');
        })
        .catch((err) => {
          console.warn('[useTTSAudio] Failed to play audio:', err);
          setPlaybackState('idle');
          isPlayingRef.current = false;
        });
    },
    [audiobookPairing, config.rate, getOrCreateAudioElement]
  );

  useEffect(() => {
    if (!audiobookPairing) return;
    const audio = getOrCreateAudioElement();
    if (!audio) return;
      audio.ontimeupdate = () => {
        setCurrentTime(audio.currentTime);
        setDuration(audio.duration || 0);

        // SMIL Media Overlay synchronization
        if (activeSmilOverlay && activeSmilOverlay.pars.length > 0) {
          const t = audio.currentTime;
          const matchingPar = activeSmilOverlay.pars.find(
            (p) => t >= p.clipBegin && t < p.clipEnd
          );
          if (matchingPar) {
            setActiveSmilPar(matchingPar);
            onOverlayParChange?.(matchingPar);
          }
        }
      };

      audio.onended = () => {
        // Advance to next audio track if available
        if (audiobookPairing && currentAudioFileIndex + 1 < audiobookPairing.audioFiles.length) {
          playAudioFile(currentAudioFileIndex + 1);
        } else {
          setPlaybackState('idle');
          isPlayingRef.current = false;
        }
      };

      audio.onwaiting = () => setPlaybackState('buffering');
      audio.onplaying = () => setPlaybackState('playing');
      audio.onerror = (e) => {
        console.warn('[useTTSAudio] Audio playback error:', e);
        setPlaybackState('idle');
        isPlayingRef.current = false;
      };
    return () => {
      audio.ontimeupdate = null; audio.onended = null; audio.onwaiting = null;
      audio.onplaying = null; audio.onerror = null;
    };
  }, [getOrCreateAudioElement, activeSmilOverlay, audiobookPairing, currentAudioFileIndex, onOverlayParChange, playAudioFile]);

  // Play / Resume
  const play = useCallback(() => {
    if (playbackMode === 'audiobook' && audiobookPairing) {
      if (audioRef.current && audioRef.current.paused && audioRef.current.src) {
        isPlayingRef.current = true;
        setPlaybackState('playing');
        audioRef.current.play().catch(console.warn);
      } else {
        playAudioFile(currentAudioFileIndex, currentTime);
      }
    } else if (pocketContextRef.current?.state === 'suspended' && pocketJobRef.current) {
      pocketContextRef.current.resume().catch(() => undefined);
      isPlayingRef.current = true;
      setPlaybackState('playing');
      if (pocketJobCompleteRef.current && pocketSourcesRef.current.size === 0) finishPocketSentence();
    } else {
      unheardRef.current = null;
      playTTS(currentSentenceIndex);
    }
  }, [playbackMode, audiobookPairing, currentAudioFileIndex, currentTime, playAudioFile, playTTS, currentSentenceIndex, finishPocketSentence]);

  // Pause
  const pause = useCallback(() => {
    isPlayingRef.current = false;
    setPlaybackState('paused');

    if (playbackMode === 'audiobook' && audioRef.current) {
      audioRef.current.pause();
    } else if (pocketContextRef.current && pocketJobRef.current) {
      pocketContextRef.current.suspend().catch(() => undefined);
    } else if (synthRef.current) {
      synthRef.current.cancel();
    }
  }, [playbackMode]);

  // Toggle play/pause
  useEffect(() => {
    const onStudyPause = () => { if (isPlayingRef.current) pause(); };
    window.addEventListener(STUDY_PAUSE_EVENT, onStudyPause);
    return () => window.removeEventListener(STUDY_PAUSE_EVENT, onStudyPause);
  }, [pause]);

  const togglePlay = useCallback(() => {
    if (playbackState === 'playing' || playbackState === 'buffering') {
      pause();
    } else {
      play();
    }
  }, [playbackState, pause, play]);

  // Stop
  const stop = useCallback(() => {
    cancelPocketQueue();
    isPlayingRef.current = false;
    setPlaybackState('stopped');
    setActiveWord('');

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    for (const source of pocketSourcesRef.current) {
      try {
        source.stop();
      } catch {
        // A source can already be ended when stop is pressed.
      }
    }
    pocketSourcesRef.current.clear();
    pocketJobCompleteRef.current = false;
    if (pocketJobRef.current) {
      window.electronAPI?.audio?.tts?.stop(pocketJobRef.current).catch(() => undefined);
      pocketJobRef.current = null;
    }
    pocketContextRef.current?.suspend().catch(() => undefined);
    if (synthRef.current) {
      synthRef.current.cancel();
    }
    setCurrentTime(0);
  }, [cancelPocketQueue]);

  const sleepTimerRunning = playbackState === 'playing' || playbackState === 'buffering';
  useEffect(() => {
    if (sleepRemainingSeconds !== null && sleepTimerRunning) {
      sleepTimerRef.current = setTimeout(() => {
        if (sleepRemainingSeconds <= 1) {
          stop();
          setSleepRemainingSeconds(null);
        } else setSleepRemainingSeconds(sleepRemainingSeconds - 1);
      }, sleepRemainingSeconds === 0 ? 0 : 1000);
    }
    return () => {
      if (sleepTimerRef.current) clearTimeout(sleepTimerRef.current);
    };
  }, [sleepRemainingSeconds, sleepTimerRunning, stop]);

  // Jump to specific sentence
  const playSentence = useCallback(
    (index: number) => {
      if (index >= 0 && index < sentencesRef.current.length) {
        cancelPocketQueue();
        unheardRef.current = null;
        playTTS(index);
      }
    },
    [playTTS, cancelPocketQueue]
  );

  const [previousNarrationVoice, setPreviousNarrationVoice] = useState<readonly unknown[] | null>(null);
  const inputsNarrationVoice = [bookId, config.voiceEn, config.voiceAr];
  if (previousNarrationVoice === null || inputsNarrationVoice.some((value, index) => !Object.is(value, previousNarrationVoice[index]))) {
    setPreviousNarrationVoice(inputsNarrationVoice);
    setPlaybackState('stopped');
  }
  useEffect(() => {
    cancelPocketQueue();
    isPlayingRef.current = false;
    synthRef.current?.cancel();
  }, [bookId, config.voiceEn, config.voiceAr, cancelPocketQueue]);

  // Skip forward (seconds for audio, next sentence for TTS)
  const skipForward = useCallback(
    (seconds = 30) => {
      if (playbackMode === 'audiobook' && audioRef.current) {
        audioRef.current.currentTime = Math.min(
          audioRef.current.duration || Infinity,
          audioRef.current.currentTime + seconds
        );
      } else {
        const nextIdx = Math.min(sentences.length - 1, currentSentenceIndex + 1);
        playSentence(nextIdx);
      }
    },
    [playbackMode, sentences.length, currentSentenceIndex, playSentence]
  );

  // Skip backward (seconds for audio, previous sentence for TTS)
  const skipBackward = useCallback(
    (seconds = 15) => {
      if (playbackMode === 'audiobook' && audioRef.current) {
        audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - seconds);
      } else {
        const prevIdx = Math.max(0, currentSentenceIndex - 1);
        playSentence(prevIdx);
      }
    },
    [playbackMode, currentSentenceIndex, playSentence]
  );

  // Change speed rate
  const setPlaybackRate = useCallback(
    (rate: number) => {
      const clamped = Math.max(0.5, Math.min(3.0, rate));
      setConfig((prev) => ({ ...prev, rate: clamped }));
      configRef.current = { ...configRef.current, rate: clamped };
      // The sentence being read goes on at the new speed from where it is (KEY-501).
      const context = pocketContextRef.current;
      if (context && pocketSoundsRef.current.size > 0) {
        const held = [...pocketSoundsRef.current].flatMap(([source, sound]) => source.buffer ? [{ ...sound, buffer: source.buffer }] : []);
        for (const source of pocketSourcesRef.current) {
          source.onended = null;
          try { source.stop(); } catch { /* already ended */ }
        }
        pocketSourcesRef.current.clear();
        pocketSoundsRef.current.clear();
        const next = rescheduleSounds(held, context.currentTime, clamped);
        for (const { buffer, ...sound } of next.sounds) startSoundRef.current(context, buffer, sound);
        pocketNextPlayTimeRef.current = next.end;
        if (next.sounds.length === 0 && pocketJobCompleteRef.current) finishPocketSentence();
      }
      const speech = speechRef.current;
      if (isPlayingRef.current && speech && speech.number === speechNumberRef.current && synthRef.current?.speaking) {
        speechNumberRef.current++;
        synthRef.current.cancel();
        speakSegment(speech.segments, speech.index, speech.sentence, speech.done);
      }
      if (audioRef.current) {
        audioRef.current.playbackRate = clamped;
      }
      if (pocketGainRef.current) pocketGainRef.current.gain.value = configRef.current.volume;
    },
    [finishPocketSentence, speakSegment]
  );

  // Set sleep timer
  const setSleepTimer = useCallback((minutes: number | null) => {
    if (minutes === null || minutes <= 0) {
      setSleepRemainingSeconds(null);
    } else {
      setSleepRemainingSeconds(minutes * 60);
    }
  }, []);

  const setSentenceList = useCallback((value: string[] | ((previous: string[]) => string[])) => {
    const next = typeof value === 'function' ? value(sentencesRef.current) : value;
    sentencesRef.current = next;
    setSentences(next);
  }, []);

  // Seek audio position
  const seek = useCallback((timeSec: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = Math.max(0, Math.min(audioRef.current.duration || 0, timeSec));
      setCurrentTime(audioRef.current.currentTime);
    }
  }, []);

  // Load paired audiobook
  const loadAudiobook = useCallback(
    (pairing: AudiobookPairingData) => {
      setAudiobookPairing(pairing);
      setPlaybackMode('audiobook');
      if (pairing.audioFiles.length > 0) {
        setCurrentAudioFileIndex(0);
      }
    },
    []
  );

  // Load EPUB 3 SMIL overlay
  const loadSmilOverlay = useCallback(
    (overlay: SmilMediaOverlay, audioSrc: string) => {
      setActiveSmilOverlay(overlay);
      setPlaybackMode('smil');
      const audio = getOrCreateAudioElement();
      if (audio) {
        audio.src = audioSrc;
      }
    },
    [getOrCreateAudioElement]
  );

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      isPlayingRef.current = false;
      cancelPocketQueue();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (synthRef.current) {
        synthRef.current.cancel();
      }
      for (const source of pocketSourcesRef.current) {
        try {
          source.stop();
        } catch {
          // Ignore already-ended sources during reader teardown.
        }
      }
      if (pocketJobRef.current) {
        window.electronAPI?.audio?.tts?.stop(pocketJobRef.current).catch(() => undefined);
      }
      pocketContextRef.current?.close().catch(() => undefined);
      if (sleepTimerRef.current) {
        clearTimeout(sleepTimerRef.current);
      }
    };
  }, []);

  return {
    playbackState,
    playbackMode,
    isPlaying: playbackState === 'playing' || playbackState === 'buffering',
    buffering: playbackState === 'buffering',
    sentences,
    currentSentenceIndex,
    currentSegmentIndex,
    activeWord,
    currentTime,
    duration,
    voices,
    config,
    sleepRemainingSeconds,
    audiobookPairing,
    activeSmilPar,
    play,
    pause,
    togglePlay,
    stop,
    playSentence,
    skipForward,
    skipBackward,
    seek,
    setPlaybackRate,
    setSleepTimer,
    loadAudiobook,
    loadSmilOverlay,
    setSentences: setSentenceList,
    setConfig,
  };
}
