# Calm book reading (idea, recorded 2026-12-01)

Status: **idea from the user; nothing is built or approved for building yet.** The user will send reference screenshots. Recorded by Claude Code.

Goal, in the user's words: make reading in BagLib feel like "a calm book: paginated, zero notifications, distraction free", with a page turn and flip animation.

## The idea

1. **Scrolling is available, but not the default, and warns.** When the reader is put in scrolled mode, a message says that scrolling can hurt comprehension and offers pages instead.
2. **A whole page, with a side.** The Aya Quran app shows one page at a time, but its edges tell the reader whether it is a right or a left page: the binding (the middle of the book) is drawn on one side and the outer edge of the pages on the other. The reader remembers "this ayah is on the right page". The same should work for any book, with the page tilted slightly at its edges.
3. **A real book.** The cover stands alone. It opens to two facing pages. Turning takes one leaf over to the other side with a tilt/flip animation, as in a paper book.
4. **Direction follows the book, not the interface language.** English (LTR): the cover is a right-hand page, the binding is on its left, and turning forward takes the leaf from right to left. Arabic (RTL): everything is mirrored.
5. **Calm.** No notifications or distractions while reading.

## Research (searched 2026-12-01; search summaries, full papers not read)

| Finding | How firm |
|---|---|
| Paper beats screens for comprehension: Hedges' g = -0.21 over 54 studies (Delgado, Vargas, Ackerman and Salmerón 2018) | Meta-analysis; a small effect |
| The paper advantage is larger under time pressure, and exists for expository texts (g = -0.27) but not for narrative ones (g = 0.01) | Same meta-analysis, partly through later papers that cite it |
| Students who paged understood an informational text in a more integrated way, and went back more strategically, than those who scrolled (Norwegian study, [Reading and Writing 2022](https://link.springer.com/doi/10.1007/s11145-022-10328-9)) | One study |
| Scrolling harms the memory of where a text stood on the page | The authors' explanation, not a tested result |
| Other studies found no difference between scrolling and paging in comprehension tests ([ICLS 2018 review](https://kbrady.github.io/publications/ICLS_2018.pdf)) | Mixed evidence |
| Drawn page edges and sides improve memory | **Hypothesis; no study found.** Reasonable from the position explanation |
| A flip animation improves comprehension | **No evidence found.** It is for feeling and orientation; keep it short so it does not delay reading |

So the message should be true: "Reading by pages tends to help you understand and remember more than scrolling, especially in study texts", not "scrolling harms comprehension" as a fact.
Sources: [Delgado 2018](https://cris.haifa.ac.il/en/publications/dont-throw-away-your-printed-books-a-meta-analysis-on-the-effects/), [paper PDF](https://www.uv.es/lasalgon/papers/Delgado%202018%20dont%20throw%20away%20your%20printed%20books.pdf), the two above.

## What BagLib has (verified in the code)

- Three reader modes: one page, two columns, scrolled. One page is the starting value in `FullPageBookReader.tsx` and `PdfWorkstationPanel.tsx`, so scrolling is already not the default.
- Two columns for PDFs: two plain sheets side by side with a gap and the book's direction. No binding, page edges or leaf-turn animation were found.
- Zen mode (F11) and "Pure page (zero distraction)".
- **To check:** whether a two-page view leaves the cover alone (so that the same pages always face each other); starting the hands-free auto-scroll changes the mode to scrolled; whether notifications are held back in Zen mode.

## What the back of the turning leaf shows (user, 2026-12-01)

| | One page view | Two page view |
|---|---|---|
| Back of the leaf | The **same page seen through the paper**: its text mirrored and faded, with its highlights, mirrored and paler | A **real page**: the next page, readable, not mirrored |
| English (LTR), turning forward from the right-hand page n | The back is the reflection of page n; page n+1 shows underneath | The back is page n+1 and comes to rest on the left; page n+2 shows underneath on the right |
| Arabic (RTL) | The same, mirrored | The leaf is the left-hand page; its back comes to rest on the right |
| Turning backward | The previous page comes back over the present one, with its own reflection on its back | The left-hand page (LTR) turns right; its back is the page before it, which comes to rest on the right |
| Cover | One page | The cover's back is the first inside page (blank when the book has none) |

Highlights are part of the leaf's picture on both faces, at the same places as on the page. Changing the view changes the back of the leaf at once, also with the window made narrow enough to fall back to one page.

## Proposed shape (for approval)

- **A (KEY-537).** A quiet message the first time scrolled mode is chosen in a reading session: one line, "Read by pages" and "Keep scrolling", with "do not show again". No modal. Not for web pages, notes or comics.
- **B (KEY-538).** Book view: true facing pages (cover alone; the second page is a verso), one page with its side shown, a binding shadow, and page edges whose thickness follows how much is read and how much is left. The side of a page never changes with the window, zoom or panel. PDFs, EPUBs and the mushaf.
- **C (KEY-539).** Turning: the leaf tilts over the binding; it follows the pointer when dragged from the edge and can be let go; keys and wheel play a short version (about 250-350 ms). Fast turning skips it. `prefers-reduced-motion` and a setting (flip, slide, none) are respected. CSS 3D on the rendered pages, no new dependency.
- **D (KEY-540).** Calm reading: with the book view or Zen mode open, hold back toasts, reminders and review badges until reading ends, except errors about the open book.

## Open questions

1. EPUB pages change with font size and window, so their side changes too. Fix the sides per layout, or use the book's own page list where it has one?
2. The mushaf has right and left pages of its own (odd pages are right-hand in the Madinah print); the edges should follow the print.
3. Highlights, notes, selection and OCR layers must work on a page at rest; the animation needs a picture of the page only.
4. Edge ornaments: BagLib's own drawing, never the artwork of another app.
5. Performance on long scanned PDFs: the next leaf must be drawn before the turn starts.

## References

1. **Single page curl (user, 2026-12-01; screenshot not kept in the repository).** A phone reader, one page, English. The leaf is lifted from the right edge and rolls as a slim, slightly slanted cylinder, wider at the top than at the bottom; it follows a finger, not a fixed hinge. The back is near white with the page's own text mirrored in light grey; the yellow highlights are there too, mirrored and paler. A soft shadow falls on both sides of the roll; the fold has a faint grey gradient. The next page is already fully drawn underneath, with its highlights. No frame, buttons or bars. The user points out the captured highlights, and that the back must differ in two page view (table above).
