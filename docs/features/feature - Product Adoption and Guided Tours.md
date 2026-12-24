# Product adoption and guided tours

Epic KEY-792. Written 2026-12-24 by Claude Code. The user asked for guided tours with step-by-step tooltips, built with React Joyride, in place of the two guides of KEY-669 and KEY-670.

- **Tool:** React Joyride 3.2.0, MIT. Dependency approved by the user (2026-12-24). Rights: cleared by the user (2026-12-24).
- **Research:** web search and Joyride's own documentation; then an answer from Gemini that the user pasted, weighed in section 8.
- **Full research, code analysis, layout ideas and phases:** [Brief 173 in Confluence](https://baglib.atlassian.net/wiki/spaces/SD/pages/6324287) (2026-12-24). This file keeps what an implementer needs.
- **Status:** list A and the first book are built and tested in Arabic and English (2026-12-24). Phases B to D are open.
- Labels: **[docs]** the tool's own documentation; **[vendor]** a company that sells tours, measured on its own customers; **[study]** a usability study; **[unverified idea]** no source.

## 1. What was found

| Finding | Source |
|---|---|
| Shorter tours are finished more often. Median completion: 73% for 1–2 steps, 38% for 3–5, 25% for 6–8, 8% for 9 or more. | [vendor] [Produktly 2026](https://produktly.com/research/saas-onboarding-benchmarks-2026) |
| A second vendor sees the same direction with a smaller gap: 28% for 2–3 steps, 22.5% for 4–6, 13.7% for 7 or more. | [vendor] [UserGuiding](https://userguiding.com/our-data) |
| Tours that people open themselves are finished far more often than tours that open alone: 69% against 23% (Produktly), 49.3% against 16.7% (UserGuiding). Part of this gap is that people who open a tour are already interested. | [vendor] same pages |
| In a test with 70 people on four mobile apps, people who read the tutorial first did not succeed more often or faster, and they rated the tasks as harder. Help at the moment of need is advised instead. | [study] [Nielsen Norman Group](https://www.nngroup.com/articles/mobile-tutorials/) |
| Joyride 3 works with React 16.8 to 19. It has a focus trap, Escape, a custom tooltip, targets given by a function, and waits for a target, then reports it missing. | [docs] [react-joyride.com](https://react-joyride.com/docs/getting-started) |
| Joyride's documentation does not mention right-to-left or arrow keys. BagLib adds both. | [docs], checked by reading |

The percentages are vendors' own numbers. They are used for direction, not as targets. Earlier research on RevisionDojo, Duolingo and Coursera is in `feature - Onboarding and Motivation.md`.

### What a new user met before this work (measured on commit 3ff263d4, clean profile, English and Arabic)

- Eight setup screens come before anything can be read.
- Home shows "Start your library" while the Library shows four starter books. They are records without a file or cover (`src/main/database/seed/books.json`); Read opens an empty reader page with "Checking text layer…". The two real PDFs in `samples/books` are seeded in development runs only (`src/main/database/index.ts:58`), so developers never see this.
- All 20 places are behind the nine-dot button. The Library has no add button outside "More". Seven screens show no name at the top.
- One place or action often has several names (Dashboard / الرئيسية; Notes log / Notes Log / Notes; at least eight labels for making a card; BagLib 113 strings, Baglib 23).
- The command palette can't open Statistics, Editor, Boards, Islamic Studies or Support.

## 2. What this means for BagLib

- **Teach by doing.** The first experience is a real book, "Your first book", that the person reads, marks and searches. Each step ends when the person has really done the thing, not when they press Next.
- **Offer, don't force.** Other screens show one small card, once, that offers three short steps. It does not cover the screen, dim it or take the focus. Leaving the screen or saying no is an answer.
- **Only the welcome opens by itself**, for a brand-new user, and it is one screen: language, light or dark, and "Read the first book" or "Skip it".
- **Always there.** Settings, the command search and Support open the book and every guide again. Home shows the first steps until they are done or closed.
- **Setup is not lost.** Folder and pack status are in Settings, as before.

## 3. What was built

### Your first book (KEY-798)

Six pages, in Arabic and in English, under 1 MB together. The words are ours: `scripts/first-book/text.cjs`. `scripts/first-book/build.cjs` writes the PDFs and the place of every framed line, so a word that is changed there is right everywhere after one run.

| Page | What the person really does | Ticked when |
|---|---|---|
| 1 Cover | turns the page | |
| 2 Mark what matters | drags over a line, chooses a colour | the line has a colour |
| 3 Keep it in your memory | drags over a line, makes a card, saves it, opens Review from the nine dots, answers it | the card has been rated |
| 4 Write beside the text | presses the comment button, writes, posts | the comment is posted |
| 5 Find it again | opens search, types a word, opens the result | a result is opened |
| 6 Your own books | is sent to the Library to add their own | the first own book is added |

Everything made on the way is real: the mark is in the file, the card is in the Default deck, the comment is in Notes. The book can be deleted like any other, and comes back when it is asked for.

### The demo books (KEY-803)

The user, 2026-12-24: the books that come with the installer "should be demo books made specially for the demo, so its text are going to be of context". Before, a review build packed four of the user's own test books in a folder nothing opens. Now there are two short books in each language, and each one is about what the reader is trying at that moment. "Your first book" already covers a normal PDF.

| Book | Kind | What the person really does |
|---|---|---|
| A page that fits you / صفحة على راحتك | EPUB | makes the letters larger, opens Aa, tries the reading themes, looks up a word, opens a footnote |
| From paper to words / من الورق إلى الكلمات | a scan without a single letter | tries to mark a line and can't, gives the pages words, finds the lantern, marks the line |

One press in Add books, or "Add the demo books" in the command search, puts both in the library. They don't count as the user's own books. The words are in `scripts/first-book/demo-text.cjs`; `demo.cjs` builds the files, and `photograph.py` makes the printed pages look photographed. Every printed instruction was followed in the real app, which found the reader faults of KEY-804.

### Three short steps on other screens (KEY-794)

| Screen | Steps |
|---|---|
| Library | add your books; find a book; your books are here |
| Notes | write a note; find it again; your marks are here too |
| Quran | go to any surah; choose how to read; press a verse |

Quran memorisation is not mentioned (KEY-775).

### Guides that follow real actions (KEY-809, KEY-810)

The user, 2026-12-24: "the same experience for Sunnah, feed, planner, poetry and pathways", and for Review "a tour guide with an example deck and cards", with "the most used features not all". Each is offered once, and opens again from the search.

| Screen | What the person really does |
|---|---|
| Sunnah | chooses all the books, looks for a word, opens a hadith, opens its commentary, stars it |
| Feed | chooses subjects, opens an article, keeps one for later; then marking a sentence and following a site are shown |
| Planner | writes a task the way they say it, adds it, opens it, puts it in My Day, ticks it; then the calendar |
| Al-Bayan | sets up the poems, looks for a poet, opens a poem, keeps a verse; then the poem's panel |
| Pathways | starts one, names it, creates it, finishes a step, goes back; then Coursera beside it |
| Review | opens the example deck, starts, recalls, shows the answer, rates it, opens a new card, opens the list of cards; then keeps or deletes the deck |

- **The example deck** (`example-deck.ts`) is made when someone starts the guide: four cards in the language of the app. It is an ordinary deck, and the review system is unchanged. "Delete it" removes only the example cards; a deck that also holds a card of the person's own is kept.
- **New kinds of steps:** something is pressed, chosen in a list, or one more of it appears. A step with `waiting` says so while articles arrive or poems are unpacked.
- **Fixed on the way:** the Feed stayed empty after its first question until Refresh was found; the study panel of the Sunnah covered the hadith; the button that sets up the poems could not be read.

### The menu, Add books and the library (KEY-806 to KEY-808)

- Home, Planner, Pathways, Statistics stand together. Coursera is inside Pathways, with the same two buttons at the top of both.
- Finding books online is the second half of Add books.
- Pinned places (KEY-801, the user's yes on 2026-12-24) stand at the top, where the path "Home › Home" was. Five to begin with, seven at most; pinned from the menu, moved or let go with a right-click. The open one is marked. In narrower windows only the icons stay.
- Al-Bayan opens with the ten Mu'allaqat, and the filters have them as a collection (KEY-811). `src/shared/muallaqat.ts` names each by its poet and source page.
- The library is "All material". Resting on the number shows how many books, magazines, articles and lectures there are.

### First-day fixes (KEY-797)

- A new library starts empty and says so, with one button. The four records without a file are gone.
- A paper book without a file asks for the file, instead of opening an empty reader. Adding it keeps the shelf.
- "Add books" is visible in the Library.
- One name per place: Home, Notes, Review, Find books. The product is "Baglib" and "بغلب" in every sentence of the screens; the vowelled "بَغْلِب" stays as the logo on the start screen.
- The command search opens every place, and the guides.

## 4. How it is built

- `src/renderer/components/tours/tour-model.ts`: every guide and step: what it points at, and how it ends (`next`, `page`, `shown`, `gone`, `written`, `event`, `view`).
- `TourPlayer.tsx`: chooses the step from what happens in the app. React Joyride draws one step at a time; the card and the ring are BagLib's own, because Joyride's do not cover right-to-left. Loaded only when a guide starts.
- `TourHost.tsx`: the welcome, the offers, opening the book at the right page.
- `src/shared/onboarding.ts`: what is remembered, in the existing setting `onboarding.v1` (field `tours`). No database change.
- Steps point at `data-*` marks. Hidden tabs stay mounted, so the same button can exist twice; the guide picks the one that can be seen.
- `react-joyride` is a development dependency: the built screens already contain it, so the installer does not carry a second copy.
- When a thing cannot be found, the card says so and offers to go back a step or skip. It never leaves a dark screen without a way out.

## 5. Risks

- **Guides age.** `tests/ui/tours.test.ts` checks that every mark a guide uses still exists in the source.
- **The book's words are Baglib's voice.** They need the user's own reading, above all the verse on page 2: it is widely attributed to Imam al-Shafi'i, and the book says "attributed".
- **A small window** has no room beside the search window, so there the card stands under what it points at.

## 6. Phases

| Phase | What | Jira |
|---|---|---|
| A. Before 30 December | the old guides out, with a restorable copy | KEY-793 |
| A | your first book, and first steps on Home (moved forward by the user, 2026-12-24) | KEY-798 |
| A | two demo books in each language, in place of the four test books in the installer | KEY-803 |
| A | what the demo books showed: EPUB pages without any style, footnotes that did nothing, a drag that selected nothing | KEY-804 |
| A | the guided tours | KEY-794 |
| A | the menu, Add books and the library | KEY-806, KEY-807, KEY-808 |
| A | guides that follow real actions for Sunnah, Feed, Planner, Al-Bayan, Pathways and Review | KEY-809, KEY-810 |
| A | first-day fixes | KEY-797 |
| B. After the release | empty screens that teach | KEY-799 |
| C. Then | the same first row on every screen, "?" in one corner, "Show me" in search | KEY-800 |
| A | pinned places in the top bar | KEY-801 |
| A | the ten Mu'allaqat in Al-Bayan | KEY-811 |
| C | Home opens on where you stopped | KEY-812 |
| D. Later | guides for the remaining screens; "What's new"; three starting desks | KEY-795, KEY-796, KEY-706 |

[unverified idea] A local, private count of which guides are finished, shown only to the user.

## 7. The old guides

An exact copy of the code of KEY-669 and KEY-670, and how to bring it back: [archive/onboarding-guides-2026-12](archive/onboarding-guides-2026-12/README.md). It is not built, tested or shipped.

## 8. Gemini's answer, weighed (2026-12-24)

The user ran the research question in Gemini and pasted the answer. It ends with "Unsourced items: 4". Its links were not opened one by one, so its facts are **unverified** here; its ideas were judged on their merits.

| Gemini said | Taken? | Why |
|---|---|---|
| Finishing a tour is not learning; a book that teaches by being used beats tooltips | Yes, it is the centre | It matches the study in section 1, and the user asked for it |
| Eight setup screens are too many | Yes | One screen now |
| Records without a file break trust on the first click | Yes | The new library is empty and honest, or holds one real book |
| Six tours before release are too many, and none may open alone | Mostly | One guided book and three small offers. Only the one-screen welcome opens alone |
| Joyride: right-to-left step text, the focus trap, ARIA names, steps that appear late | Yes, as warnings | Each is handled: own card, no focus trap, own labels, a step is drawn only when its target is there. The issue numbers it named were not checked |
| Ready-made sample review cards | No | The person makes a real one, which teaches more |
| A scanned Arabic starter book for OCR | Yes, as a demo book | Not as the first book, which must not fail when the OCR pack is missing |
| Pinned places before release | Yes | The user chose it on 2026-12-24 |
| A margin where a mark leads to its note and card | Later | Good idea; it belongs with KEY-800 |

Of its four unsourced items, two are gaps: nobody has published how often Arabic tours are finished, and Joyride 3 does not promise right-to-left. Two are ideas, kept as **[unverified idea]**: a button that copies a short, anonymous summary of the first days, for a tester who wants to send it; and "the living margin", where a line in a book leads to its note, its card and the Quran or Hadith it touches.

It also advises watching three to five people install the app from nothing before the release. That is worth doing, and no code replaces it.
