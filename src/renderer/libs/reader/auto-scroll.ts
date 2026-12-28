// KEY-886: hands-free reading. The text moves slowly; a page with nothing left to scroll is held for its time before it turns.

/** At speed 1. */
export const AUTO_SCROLL_PIXELS_PER_SECOND = 45;
export const AUTO_SCROLL_PAGE_SECONDS = 20;
/** The end of a continuous text is waited for a little: a view that was only just opened has no height yet. */
const END_SECONDS = 2;
/** A window that was hidden gets no frames; the time it was away is not read all at once. */
const LONGEST_FRAME_SECONDS = 0.25;

export interface AutoScrollPlace {
  /** Seconds since the last frame. */
  seconds: number;
  speed: number;
  /** Pixels left to scroll in the view. */
  room: number;
  /** The whole book is one long view, so its end is the end of the book. */
  continuous: boolean;
  /** No page follows the one shown. */
  last: boolean;
}

export type AutoScrollMove = { scroll: number } | 'hold' | 'turn' | 'end';

/** Decides frame by frame what hands-free reading does. One is made for each page that is shown. */
export function autoScroller(): (place: AutoScrollPlace) => AutoScrollMove {
  let carried = 0;
  let held = 0;
  return ({ seconds, speed, room, continuous, last }) => {
    const passed = Math.min(Math.max(seconds, 0), LONGEST_FRAME_SECONDS);
    if (room > 4) {
      held = 0;
      carried += AUTO_SCROLL_PIXELS_PER_SECOND * speed * passed;
      const whole = Math.floor(carried);
      carried -= whole;
      return { scroll: Math.min(whole, Math.ceil(room)) };
    }
    held += passed;
    if (held < (continuous ? END_SECONDS : AUTO_SCROLL_PAGE_SECONDS / speed)) return 'hold';
    held = 0;
    return continuous || last ? 'end' : 'turn';
  };
}
