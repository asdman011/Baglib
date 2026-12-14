import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_OCR_ENGINE } from '../../../shared/types/ocr';
import type { OcrEngineId, OcrEngineInfo } from '../../../shared/types/ocr';

let cachedEngines: OcrEngineInfo[] | null = null;
let cachedPreferred: OcrEngineId | null = null;

/** Loads the selectable engines and the reader's saved choice, which lives in the app settings. */
export function useOcrEngines() {
  const [engines, setEngines] = useState<OcrEngineInfo[]>(() => cachedEngines ?? []);
  const [selectedEngine, setSelectedEngine] = useState<OcrEngineId>(() => cachedPreferred ?? DEFAULT_OCR_ENGINE);

  const refreshEngines = useCallback(() => {
    window.electronAPI?.ocrGetEngines?.().then((list) => {
      cachedEngines = list;
      setEngines(list);
    }).catch(console.warn);
  }, []);

  useEffect(() => {
    let alive = true;
    if (cachedPreferred === null) {
      window.electronAPI?.ocrGetPreferredEngine?.().then((pref) => {
        cachedPreferred = pref;
        if (alive) setSelectedEngine(pref);
      }).catch(console.warn);
    }
    // KEY-684: defer probing Python OCR engines until after the first page has painted.
    const timer = cachedEngines
      ? null
      : setTimeout(() => {
          if (alive) refreshEngines();
        }, 1500);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [refreshEngines]);

  const selectEngine = useCallback((engine: OcrEngineId) => {
    cachedPreferred = engine;
    setSelectedEngine(engine);
    window.electronAPI?.ocrSetPreferredEngine?.(engine).catch(console.warn);
  }, []);

  return { engines, selectedEngine, selectEngine, refreshEngines };
}
