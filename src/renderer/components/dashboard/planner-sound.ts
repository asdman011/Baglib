/**
 * Plays a gentle two-tone completion chime using Web Audio API when enabled in Planner preferences.
 * No external audio asset or download is required; fails silently if AudioContext is unavailable.
 */
export function playPlannerCompletionSound(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const playNote = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };
    playNote(587.33, now, 0.14);
    playNote(880, now + 0.09, 0.2);
    setTimeout(() => { void ctx.close().catch(() => undefined); }, 400);
  } catch {
    // Ignore audio errors in headless/restricted environments.
  }
}
