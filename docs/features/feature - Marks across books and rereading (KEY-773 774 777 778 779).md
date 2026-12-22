# Marks across books, the notes log as the hub, and rereading

KEY-773, KEY-774, KEY-777, KEY-778 and KEY-779, recorded from Ammar on 22 Dec 2026. The plan was written by Claude Code on 23 Dec 2026.

**Status: plan only.** Every ticket is labelled later, idea or needs-review, and version one ships on 30 Dec. Building any of them in the last week would add risk to the release, so nothing is built yet. The open questions below are Ammar's to answer.

**Research note:** Gemini in the built-in browser was signed out on 23 Dec, so Claude researched with web search instead. Findings marked "unverified idea" have no source; they are kept as design input only.

## 1. What BagLib already has (checked in the code)

- **Marks per book:** the reader's Marks list (`PdfMarksList`) already jumps to each mark's page. That is half of KEY-777's "go to the page", but only inside the open book.
- **Knowledge items across books:** `knowledge:get-all` and `knowledge:get-by-work` already return a user's saved knowledge across books. This is the data source for a view that spans books (KEY-777) and for the notes log (KEY-778).
- **Notes log:** the notes log (KEY-776) holds written notes, voice notes, quoted ayahs and hadith. Highlights and comments are not shown there.
- **Cards from highlights:** KEY-651 lets a card wait without a question, and the reader's Cards list shows the highlights that are not cards yet. KEY-774 builds on that list.
- **Finished books:** a finished book is `reading_status = 'completed'`, and only the first finish date is kept. The spec in KEY-773 maps this in detail.

## 2. What others do

| App | What it does | Lesson for BagLib |
|---|---|---|
| LiquidText | Collapses a document to show only annotated parts or search hits side by side. Its scrollbar marks where highlights, comments and search hits are. Projects with several documents need its premium plan. ([App Store](https://apps.apple.com/gb/app/liquidtext/id922765270)) | This is KEY-779. The scrollbar markers are a cheap first step that helps even without collapsing. |
| Readwise | "Themed Reviews" builds a review set from a tag or a source, apart from the daily review. ([changelog](https://readwise.io/changelog/themed-reviews)) Links back to a highlight's place in the source come mainly through plug-ins, such as an Obsidian template. ([plugin](https://community.obsidian.md/plugins/readwise-reading-tracker)) | A tag view across books (KEY-777) is a known, liked pattern. Its weak spot is linking back to the exact place, which BagLib can do natively because the books are local. |
| Premade vs. self-made cards | In five of six experiments, undergraduates who wrote their own flashcards learned more than those given premade cards, by up to 25%. ([report](https://www.yahoo.com/tech/tech-tools-premade-flashcards-students-100004163.html)) No head-to-head study of AI-written vs. self-written cards was found. One small study (6 students) found that learners want AI output they can edit, to keep ownership. ([arXiv](https://arxiv.org/pdf/2602.14431)) | KEY-774 should keep writing your own question as the first choice. Questions written by AI should arrive as editable drafts, marked as such. Using them is likely to give less learning than writing your own, and the screen should say so honestly. |

## 3. Recommended path, after version one

### Phase A: go to the exact page from anywhere (KEY-777, part 1)
Give every mark and note that came from a book, in the notes log, the Marks list and search results, an "Open at page" button. It reuses the reader's existing jump.
- Small, and needs no database change.
- This is the first thing to build.

### Phase B: the notes log shows marks too (KEY-778)
Show highlights and comments in the notes log as the same items, not copies, so editing in either place edits both.
- Grouped by book by default, with tag and date as other choices.
- The data comes from `knowledge:get-all`.
- **Unverified idea:** an "Only my notes" toggle, so the log doesn't drown in highlights.

### Phase C: preview by tag, grouped by book (KEY-777, part 2)
Filtering by a tag shows each book's cover next to its first matching page, then its other matching pages, and the next book's cover marks where that book starts.
- Pages are drawn by the reader and load only as they scroll into view, which is Ammar's default approach 2.
- If that runs slowly with many pages, fall back to page pictures (approach 1).
- The same view later covers the Quran and Sunnah.

### Phase D: collapse to my marks inside one book (KEY-779)
- First, marks on the scrollbar.
- Then a "Show only my marks" fold, with 0, 1, 2 or 5 lines of context around each mark, for PDF and EPUB, right-to-left and left-to-right.

### Phase E: rereading a finished book (KEY-773)
Follow the spec already written in the ticket:
- a new `book_reading` table, which is a database change, made the safe way;
- the second-reading pop-up;
- the "Keep / Hide earlier marks / Just looking" choice;
- an extra item in the reader's menu and in Settings.

### Phase F: AI drafts card questions at the end of a book (KEY-774)
This needs the research question settled first.
- When a book is finished, offer: "You have N highlights that are not cards yet."
- The first choice is to write the questions yourself. The second is to let AI draft them as editable questions that are clearly marked as drafts.
- Never for Quran, hadith or scholars' exact words (KEY-648).
- AI-made cards were kept out of version one (the KEY-651 decision, 13 Dec).

## 4. Risks and known failures to avoid

- **Duplicates:** copies of marks in the log drifting apart from the book. Avoid this by showing the same item, never a copy.
- **Speed:** many pages drawn at once (Phase C) slowing the app. Load pages only as they scroll into view, and keep the page-picture fallback.
- **Learning:** AI questions that replace the reader's own effort (Phase F). Keep "write your own" first, and keep AI output as editable drafts.
- **Data:** mark-to-reading links by date breaking when a mark is edited later (Phase E). See open question 3.

## 5. Decisions for Ammar

1. **Timing:** confirm that all five wait until after the 30 Dec release. Phase A is small and could be the first update after it.
2. **KEY-778:** should marks show in the notes log automatically, or only the ones you add? Should they be grouped by book, tag or date by default?
3. **KEY-773:** link marks to a reading by date (no change to marks), or add a reading link to each mark (a database change)? Should bookmarks and drawings hide too? Should "Just looking" exist?
4. **KEY-774:** go ahead with AI drafts as described, or wait for a direct study?
