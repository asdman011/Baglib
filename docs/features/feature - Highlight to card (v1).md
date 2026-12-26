# Highlight to card: version one plan (KEY-651)

Written 14 Dec 2026 by Claude Code, from Gemini research (Neon, High) and BagLib's own code.
Builder: Antigravity, Neon medium. It starts after the reader fixes (KEY-684, KEY-685, KEY-652), because those edit the same reader files.

## 1. What was found

**How other apps do it**
- Source for this table: Gemini's answer. Its web search did not run in that turn, so the flows and click counts are unverified. The official doc links are listed.

| App | Highlight → card | Cloze | Link back to the page |
|---|---|---|---|
| Readwise / Reader | 2–4 actions: highlight, then convert it in Review/Mastery | typed tags like `.c1` in the highlight note | deep link to the document |
| RemNote | 2–3 actions in a split view; the highlight becomes a quote in the note | wrap words in `{{…}}` or use a toolbar button | the quote scrolls the PDF to the passage |
| MarginNote 3/4 | 1–3 actions; the excerpt can auto-add to a deck | tap text spans to mask them | the source icon jumps to the page |
| Anki clippers (AnkiConnect, KOReader, Polar) | 3–5 actions plus picking a deck and note type | manual `{{c1::…}}` | a plain citation, often broken when files move |

- Links: https://docs.readwise.io/readwise/docs · https://help.remnote.com/en/ · https://www.marginnote.com/ · https://docs.ankiweb.net/editing.html#cloze-deletion · https://github.com/FooSoft/anki-connect

**Common complaints.** Unverified ideas: Gemini found no links for these. They match well-known patterns, so they are kept on their merits.
- Reviewing raw highlights is passive re-reading, not recall.
- Jumping between the page, a map and a card editor breaks reading.
- Auto-making a card from every highlight leads to hundreds of vague cards, "review bankruptcy", and the tool being dropped.
- Clipper chains break, and they lose the page link.

**Expert advice (sourced)**
- From Wozniak's "20 rules" (https://www.supermemo.com/en/blog/twenty-rules-of-formulating-knowledge):
  - understand first;
  - keep the minimum information principle;
  - use cloze as a bridge, one concept per deletion;
  - avoid lists and sets;
  - add a context cue such as the book or topic.
- From Matuschak, "How to write good prompts" (https://andymatuschak.org/prompts/): good prompts are focused, precise, consistent, tractable and effortful. A question in your own words beats blanking a random word in copied text.

**Arabic and right-to-left**
- Split words with `Intl.Segmenter('ar', {granularity:'word'})`, never by spaces or code units, so tashkeel stays on its letter. (https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Segmenter)
- Use `dir="auto"` on fields and `<bdi>` around blanks and Latin words. (MDN dir and bdi pages; UAX #9)
- Store the highlighted text exactly, tashkeel included. Ignore diacritics only when searching.

## 2. What BagLib already has

- **Highlights save quietly** in the PDF and EPUB readers (PdfMarkPopover, ZenSelectionMenu, highlight-manager).
- **The "knowledge card" button in the reader's selection menu** is a *lookup* card (dictionary, narrator). It is not a review card, so it stays as it is.
- **Review cards are saved with `knowledgeCards.save({..., sourceKind, sourceRef, sourceLabel, workId})`, then `setMemorizing(id, true)`.**
  - The notes editor's "make cards" (NoteEditorPane.makeCards) already does this.
  - Basic and cloze note types exist.
  - The new popup reuses this path. There is no database change: the source is a book page ref (bookStudyTarget), the same as the reader already uses.

## 3. Version-one design (decision for KEY-651)

**Highlights never become cards on their own.**
- A highlight stays a highlight.
- A card is made only when the user asks, from the highlight's ⋯ menu ("Make a card") or a small card button on the highlight's popover.
- The ⋯ menu is the existing highlight menu. Do not add a second ⋯.

**One small popup (about 400 px) beside the highlight. The page doesn't move.**
- **Header:**
  - a Basic / Cloze toggle, Basic by default;
  - a quiet source pill: book · page.
- **Basic:**
  - Front (question) has the focus, with the placeholder "Ask one specific question…".
  - Back is prefilled with the highlighted text and can be shortened.
  - Past about 200 characters, a quiet hint appears: "Shorter answers stick better; the full passage stays linked." It never blocks saving.
- **Cloze:**
  - the passage is shown as clickable words (Intl.Segmenter);
  - click a word to hide it, or drag across neighbouring words to hide a phrase as one blank;
  - an optional one-line context cue is prefilled with the book title;
  - past 3 blanks, a quiet hint appears.
- **Footer:** a deck picker (the book's deck, else the default), Preview, Cancel (Esc), and Save (Ctrl+Enter).
- **After saving:**
  - a small toast says the card was created;
  - the highlight gets a small card mark;
  - the card links back to the exact page.
- **Batch:** in the book's highlights list (PdfMarksList / AnnotationsDrawer), each highlight without a card gets the same "Make a card" action, for people who make cards at the end of a session.
- **Arabic:** `dir="auto"` on fields, `<bdi>` for blanks, tashkeel kept exactly, logical CSS throughout, and the popup mirrors in RTL.

## 4. Later, not in version one

- Several numbered cloze groups (c1, c2) from one highlight.
- AI-suggested questions (they also clash with the AI-for-learning principles, KEY-434).
- Image occlusion on PDF pages.
- Rich text in the popup.
- AnkiConnect export.

## 5. Risks and the failures this avoids

- **Card overload:** avoided by never auto-making cards, plus the soft length and blank-count hints.
- **Broken reading:** avoided because it's a popover, not a panel, and nothing opens on its own.
- **Lost source:** the card keeps the book page ref through the existing source fields.
- **Arabic word splitting:** handled by Intl.Segmenter, with tests on text that has tashkeel.

## 6. Decisions

- No new dependency, and no database change.
- KEY-651 is settled as section 3 (decided 14 Dec 2026, from the v1 plan the user approved): highlights stay quiet, and cards come from an explicit action. Since KEY-827 (2026-12-26, by the user) the small bar has only comment, colour and delete, and opens only when a highlight is pressed; "Make a card" is in the right-click menu of the highlight and in the menu of selected words.
