/**
 * KEY-749: Full view puts the whole window in true full screen, the way a video
 * player does, not only BagLib's own bars hidden. The document element goes full
 * screen, so menus and popovers that open in a layer outside the reader still show.
 * Esc (handled by the browser) leaves it; callers listen with `onFullScreenExit`.
 */
type FullScreenDocument = Pick<Document, 'fullscreenElement' | 'exitFullscreen' | 'addEventListener' | 'removeEventListener'> & {
  documentElement: Pick<HTMLElement, 'requestFullscreen'>;
};

export function isWindowFullScreen(doc: FullScreenDocument = document): boolean {
  return !!doc.fullscreenElement;
}

/** Enters or leaves true full screen. Failures (no user gesture, a refused request) leave the page as it is. */
export async function setWindowFullScreen(on: boolean, doc: FullScreenDocument = document): Promise<boolean> {
  try {
    if (on && !doc.fullscreenElement) await doc.documentElement.requestFullscreen({ navigationUI: 'hide' });
    else if (!on && doc.fullscreenElement) await doc.exitFullscreen();
  } catch {
    return isWindowFullScreen(doc);
  }
  return isWindowFullScreen(doc);
}

/** Calls `onExit` whenever the window leaves full screen by any means (Esc, the OS, our own call). */
export function onFullScreenExit(onExit: () => void, doc: FullScreenDocument = document): () => void {
  const listener = () => { if (!doc.fullscreenElement) onExit(); };
  doc.addEventListener('fullscreenchange', listener);
  return () => doc.removeEventListener('fullscreenchange', listener);
}
