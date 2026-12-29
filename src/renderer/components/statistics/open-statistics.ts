const PLACE_KEY = 'baglib.statistics.open-place';

/** The next opening of Statistics shows the books you read (STA-02), wherever it was left before. */
export function openStatisticsAtBooks(): void {
  try { window.sessionStorage.setItem(PLACE_KEY, 'books'); } catch { /* it opens as it was */ }
}

export function takeStatisticsAtBooks(): boolean {
  try {
    const place = window.sessionStorage.getItem(PLACE_KEY);
    window.sessionStorage.removeItem(PLACE_KEY);
    return place === 'books';
  } catch { return false; }
}
