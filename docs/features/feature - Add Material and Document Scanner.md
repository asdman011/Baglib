# Feature: one "Add material" window, the document scanner and the paper-book scanner fixes

- **Status:** the whole design was approved by the user on 2026-12-27, and all of it is built: §3 (the window, folders, articles, playlists), §4 (online search), §4b (the one Save button), §5 (the document scanner), §6 (physical books) and §6b (pathways, steps, the circle, "Add to pathway"). See §7b.
- **Pathway sources, the user's choice (2026-12-27):** a mix of the choices. In a full window the sources are a column beside the plan, with a small button that folds it to a narrow strip at the edge. While it is folded, each stage shows its own sources in the margin beside it, without the part "For the whole pathway". In a smaller window the column folds by itself.
- **The design is now in four canvases (2026-12-28):** `BagLib 03 · Add material` https://claude.ai/artifact/7R6yMCY9A6jiXSdYfHAJUC, `BagLib 03b · Scan and paper books` https://claude.ai/artifact/3jCgBB1BaKUtfwuWspK2R8, `BagLib 14 · Pathways` https://claude.ai/artifact/35JVCrjHrZYZhsCQUwDa4R, `BagLib 14b · Pathway steps` https://claude.ai/artifact/TFQ3j3UPNtZiqyknZGA5HH. The screens changed after the user's own try are shown there as real pictures, "as built after your try on 28 December".
- **The design as approved, with the mix drawn (2026-12-27):** 122 linked screens, first in one canvas, now split as above (`PathMixOpen` and `PathMixFolded` are the pathway to build). The user confirmed: build all of it, with the mix as drawn and with the scanner extras of §7b. `BookAll` only shows every field in its order; in the app a book opens inside the list, as in `BookOpen`.
- **Design, second version (2026-12-27, after the user's feedback):** 86 linked screens (43 English in the light theme, 43 Arabic in the dark theme): https://claude.ai/artifact/TX865sCW1tFv518qH1kHEE
- **Jira:** the tasks are listed in §10. The scanner itself is KEY-787, under the epic KEY-625.
- **Inputs:** three answers from Gemini (Neon, high, web search on), then checked by Claude: pages opened, services called live on 2026-12-27. "Checked" below means Claude opened or called it itself. "Unverified idea" means no source, kept only as an idea.
- **Not part of version one** (30 December 2026) unless the user says so.

---

## 1. What the user asked for

1. **One window, "Add material", the same everywhere.** It replaces "Add books". One click for each: files, a folder that keeps itself up to date, search online, a web article by its link, a YouTube playlist or video, a document scanned with the phone, paper books by their covers. Labels of one or two words, with a short hint where the difference is not clear.
2. **Only in pathways** (a new one or an existing one) there are two choices: **From library** (covers to pick from) and **Add new** (the same window). New material is saved in the library as usual, tagged with the pathway's name and linked to the pathway.
3. **Playlists.** Added in Add material: also in Lectures. Added in Lectures: also in the library. Added in a pathway: in both.
4. **The "Find a reference" card goes** from pathways, the quick note and similar places.
5. **Online search** loses the label "Quran, Sunnah and poetry" and becomes several searches in one.
6. **Document scanner:** say "document", not "a whole book". A very small line about permission, never a dialog, a click or an extra step. QR to the phone, photos one after another, trimmed and cleaned, numbered, one readable document.
7. **Paper-book scanner fixes:** photos one after another with no "OK" after each; automatic trim and improvement; a small "i" that explains the title page; better online covers, also by picture; choose before starting "my photo or online cover" and whether to look for digital copies in the background, with a small legal line (automatic downloads only from free and open sources).

**Feedback on the first design (2026-12-27)**

8. **The library's layout does not change.** The design now shows pictures of the real library. The existing "Add books" button opens the new window; nothing else there changes.
9. **Trim or tilt a scanned page by hand:** tap a page after it arrives.
10. **Pathways:** the sources must not sit at the bottom. Use the empty sides of the full screen, with three or four choices to pick from; covers fixed in place, grey, coloured when pointed at.
11. **A step covers certain pages, not the whole book,** and opens at the exact page, or the exact moment of a lecture.

**Comments on the second design (2026-12-27)**

12. **The folder message** is "Files stay in your folder. Anything added there is added here."
13. **"Paper books" is now "Physical books"**, in Arabic «كتبك الورقية».
14. **One Save button** in place of "Save the text" and "Download the file", at the top beside the extensions, with a small menu for the format. Messages, downloads too, drop down under it.
15. **The same Save button in the Feed**, in the reader and in the integrated browser (section 4b).
16. **Physical books open in place.** A click on a book in the list opens its details under it, about two books high, scrolling inside. No other screen, and no screen for choosing a cover: the cover follows the choice made at the start (section 6).
17. **The place of a book is a shelf and a number**, not four fields, here and in the book details card. A room only for those who need one (section 6).
18. **A small circle, not a strip.** The progress of a step is a small circle with a percentage in the material's own bar; a click shows what is left and the next step. Several steps can be under way at once (section 6b).
19. **"Add to pathway"** in the three-dot menus of the reader, lectures, Coursera courses and review decks (section 6b).

## 2. What BagLib already has (reuse, do not rebuild)

| Need | Already there |
| :--- | :--- |
| Files, folder, web article, online library | `AddBooksTabs.tsx`, `ImportWizardModal.tsx`, the digital import pipeline, folder watching, the web clipper |
| Playlists and videos with no key | the online playlists of KEY-835 (migration 044) |
| QR code, phone page, receiving photos | `src/main/services/book-scanner` (KEY-630, 631, 632, 745) |
| Text recognition of Arabic scans | the OCR add-on (OCRmyPDF, PaddleOCR-VL, Windows OCR), Python with PIL, OpenCV, numpy and img2pdf |
| Online sources | Open Library, Internet Archive, LibGen, Anna's Archive, Shamela, Gutenberg, OpenAlex, arXiv |
| Pathways, tags, links from pathway to work | `dashboard/pathways`, the tag tables, planner links |

The exact parts of section 6b need a small addition (a source, a start and an end for a step). Otherwise no database change is expected: a scan is a normal file source, the pathway's name is a normal tag, and a playlist is already a lecture series that can also be listed in the library.

## 3. The Add material window

**Findings**

- Tabs hide what is behind them, and people miss it: [GOV.UK on tabs](https://design-system.service.gov.uk/components/tabs/), [NN/g on tabs](https://www.nngroup.com/articles/tabs-used-right/). Today's Add books window is built of tabs.
- Show the few common choices and keep the rest one step away: [NN/g, progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/).
- Undo is better than "are you sure": [NN/g, confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/).
- What people need in order to decide must be visible, never only in a tooltip: [NN/g, tooltips](https://www.nngroup.com/articles/tooltip-guidelines/).
- Known failure, folders: people lose trust when a program adds or moves things silently ([a Calibre report](https://www.reddit.com/r/Calibre/comments/1pmxxrv/updated_calibre_now_all_my_books_are_gone/), [Plex users on rescanning](https://www.reddit.com/r/PleX/comments/1hgs3xx/how_do_you_add_files_with_plex_rescanning_the/)). So BagLib says that the files stay where they are, that new ones are added by themselves, and offers Undo and Turn off in the same message.

**Design**

- One box, "Paste a link or type a title". A link is recognised by itself: a YouTube link shows the playlist, any other link shows the article. Words start the online search. Three small buttons under it (Web article, YouTube, Search online) say what the box can do.
- Four tiles: Files, Folder, Scan document, Physical books. Files can also be dropped anywhere in the window.

| Scenario | Steps |
| :--- | :--- |
| Files | Files → choose them. Added at once, with Undo |
| Folder | Folder → choose it. Added at once, stays up to date, with Undo and Turn off |
| Web article | paste → **Save the text** or **Download the PDF** (the second only when the page has a file) |
| YouTube | paste → **Add playlist** (or Choose videos) |
| Online | type → **Add** beside a result |
| Document | Scan document → point the phone → photograph → **Finish** (or Done on the phone) |
| Physical books | Physical books → point the phone → photograph → **Add books** |
| In a pathway | Add material → **From library** (tick covers, Add) or **Add new** (the same window) |

## 4. Online search: several sources in one

Results are grouped by kind (Books, Hadith, Tafsir, Articles, Lectures), each with the name of its source. They appear as they arrive, one silent source never holds up the others, and it gets a small "did not answer, try again". The pattern of grouped results with a "search on the site" fallback comes from [Raycast](https://www.raycast.com/changelog/windows/0-40) and [Kagi's lenses](https://help.kagi.com/kagi/features/lenses.html).

| Source | State on 2026-12-27 | Use |
| :--- | :--- | :--- |
| **Shamela**, [official MCP](https://shamela.ws/mcp-guide/) at `mcp.shamela.ws` | Checked: answers, free, no key, read-only. [Terms](https://shamela.ws/page/terms): request limits, no rebuilding of the index | search inside the books |
| **HadeethEnc**, [API](https://hadeethenc.com/en/api-docs) and [MCP](https://hadeethenc.com/mcp/) | Checked: answers. Offline storage and paid apps allowed while the translations stay free, unchanged and credited | hadith with explanation |
| **tafsir.net** MCP at `mcp.tafsir.net` | Checked: answers. Data CC BY 4.0 | tafsir |
| **IslamHouse** API v3 | Checked: 5,136 Arabic books, 1,673 articles | books, articles |
| **DOAJ**, [API](https://doaj.org/api/docs) | Checked: 5,630 results for القرآن. Data CC0 | free journal articles |
| **Arabic Wikisource**, [API](https://ar.wikisource.org/w/api.php) | Checked: answers | classical texts |
| **OpenAlex**, [API](https://help.openalex.org/api/) | Checked: CC0, but refused anonymous searches (429) | articles, better with the user's own free key |
| IslamWeb, IslamWay, Dorar, Alukah, Hindawi | No usable open search service found. IslamWay's feed was empty, Dorar's old address was closed to us | "Look on these sites too": the site's own search opens inside BagLib, with the Save button of section 4b |
| [Sunnah.com](https://sunnah.com/developers) | needs a key granted by them | later, if the user asks them for one |
| [Quran Foundation](https://api-docs.quran.foundation/docs/updates/) | needs a registered app since December 2026 | not needed: the Quran is already in BagLib |
| [Unpaywall](https://unpaywall.org/products/api) | its title search is retired | look-up by DOI only |

Google Books stays out, as decided earlier.

## 4b. One Save button, wherever a page or an article is open

- **Places:** a site opened from the online search, the Feed's integrated browser, and the Feed's reader.
- **Save** saves as text at once. Its small arrow offers **As text** and **As PDF**. Either way the result is an article in the library.
- **The message** is the same everywhere and drops down under the button: "Saved to your library", "As an article", with **Undo** and **Open**.
- **A download started on a page** shows its progress in the same place, with Cancel, and ends in the library.

| In the Feed today | After |
| :--- | :--- |
| Reader: "Promote to Library", with the line "Added to Baglib Library" across the top | Save, with the message above |
| Browser: "Save page as article", which saves to Read Later | Save, into the library, with the message above |
| Both buttons at once when an article is open in the browser | one: the one in the browser's own bar |
| "Save Later" on the bookmark (English) | "Read later", so that it is not mistaken for Save. The bookmark works as today |

To settle while building: a paper that is already a PDF ("Download & Open PDF") should be saved as that PDF; notes and highlights still move to the library with the article; Undo must also take back what was copied; a menu over the integrated browser must not be hidden behind the page, which is a separate native view.

## 5. The document scanner

**What others do**

- [vFlat](https://medium.com/@sujinkwon/vflat-scan-the-underrated-scanner-app-ahead-of-its-time-eece7e5242e2) is praised for flattening curved book pages, splitting two facing pages and removing fingers.
- Complaints to avoid: adverts, watermarks and paid basics (CamScanner), a forced account and cloud ([Adobe Scan](https://helpx.adobe.com/mobile-apps/help/adobe-scan-faq.html)), an app that disappears ([Microsoft Lens, retired](https://support.microsoft.com/en-us/lens/retirement-of-microsoft-lens)). BagLib needs no account, no cloud and no app on the phone.

**The phone's camera**

- A web page may only use the live camera over a secure address. Over a plain one the phone opens its own camera app, which asks to confirm every photo. **That is the cause of the "OK" after each photo** in today's paper-book scanner.
- Recommended: BagLib makes its own certificate and serves the page securely on the home network. The phone shows a warning **the first time** (about three taps on Android, four or five on iPhone in Safari), explained on one screen beforehand. After that, only the camera. "Choose photos instead" remains for phones that refuse, such as Chrome on iPhone. [OmniCam](https://github.com/Orest-Z/OmniCam) (MIT) works this way.
- The other way, a real certificate as [Plex](https://support.plex.tv/articles/206225077-how-to-use-secure-server-connections/) does it, has no warning but needs a server and a domain run by BagLib.
- The certificate is tied to the computer's address on the network; when that changes, the warning comes once more.

**Finding and cleaning the page**

- Step 1, nothing new needed: edges, straightening, shadow removal and gentle contrast with OpenCV, which BagLib already ships in the OCR add-on. In one benchmark classic edge finding was right about 65% of the time, and it is weak with white paper on a white table.
- Step 2, optional small model for the corners: [DocAligner](https://docsaid.org/en/models/docaligner), Apache 2.0, about 5 MB, 87 to 93% in its own figures.
- Step 3, optional model that flattens curved pages: [UVDoc](https://huggingface.co/paddlepaddle/uvdoc), about 31 MB, about half a second a page.
- Steps 2 and 3 need a runtime for such models: a **new dependency and a download, so the user decides**.
- From [ScanTailor](https://github.com/4lex4/scantailor-advanced): never stop for a doubtful page, mark it and let the user retake it. The design does this with page 7.
- Arabic: no strong speck removal, because it eats dots and vowel marks. At least 300 dots per inch for text recognition. Only lossless compression for black and white pages.
- A photo stays on the phone until the computer confirms it has it, so nothing is lost when Wi-Fi drops.

**Order and numbering:** the rules already written in KEY-787 hold. Photos chosen from the phone or the computer are ordered by the time they were taken, then by the time and number in their names, and doubtful ones are marked. With two facing pages of an Arabic book the right one comes first. A paper book already in the library gets the same scanner from its own menu, and the document joins that book.

**Correcting a page by hand:** a tap on a page opens it with four corners and four edges to drag, a tilt slider, turn left or right, "Automatic" (trim again), "Whole photo", "Take it again", and the previous and next page. The original photo is always kept, so nothing done here is final.

**The permission line**: "For documents you own or may copy." Small, under the QR code. No dialog, no tick box.

## 6. Physical books

- The same secure camera removes the "OK" after each cover. The photo is taken by itself when the cover is still, or by the button.
- A small "i" beside **Title page**: "The title page shows the edition, the year and the publisher, so the right edition is found."
- Before starting, on the same screen as the QR code: cover picture **Online** or **My photo**, and **Find digital copies too** with "Only from free and open libraries." Both choices are remembered.
- The list at the end only asks about what could not be read. Everything else is added with one button.
- **A click on a book opens it in the list** (KEY-854). The open part is about two books high (202 px) and scrolls inside; one book is open at a time; the list and the "Add" button stay where they are. It holds every field of the book details card in small groups: title, author, shelf, number; cover; edition; part of a set; your copy; more. Changes are kept as they are typed. The reading log and lending come after the book is added, so they are not here.
- **The cover** comes by itself from the first screen's choice, "Online" or "My photo". If there is no online cover, the photo is used. Changing it is one click inside the open book.
- **One shelf for all the books**, at the top of the list: pick a shelf already used, or type a new name. The first number is filled in from the last one on that shelf, and the rest follow in the order they were photographed. A book changed by hand keeps its own place.

**The place of a book (KEY-861).** Today there are four fields: room, bookcase, shelf, section.

- Two fields: **Shelf** (any name or number) and **Number on the shelf**. "Add a room" shows a third, for a room or a wing; once a room has been used the field shows by itself.
- In the book details card they join condition, date bought and price in one card, "Your copy". The line repeating the place above them goes.
- A bookcase or section already filled in is kept, joined to the shelf's name. The number needs a place in the database: decide while building between a new column and the present "section" column. A copy of the old values is kept before anything is joined.
- To adapt with it: the library's cards, the location filter and grouping, search, lending, export, and the scanner's shelf fields.
- Covers by picture: [Google Cloud Vision web detection](https://cloud.google.com/vision/pricing), checked: the first 1,000 a month free, then $3.50 per 1,000, with the user's own key. Others: [SerpApi's Google Lens](https://serpapi.com/google-lens-api), 250 free a month; [Brave image search](https://api-dashboard.search.brave.com/documentation/services/image-search), by words only. [Google's Custom Search](https://developers.google.com/custom-search/v1/overview) closes on 1 January 2027, so it is not an option.
- With no key, the search by picture does not show, and covers come from the sources BagLib already uses plus the user's own trimmed photo.
- Automatic downloads only from free and open libraries. Others are offered by hand in the online search, as today.

## 6b. Pathways: the sources beside the plan, and exact steps

**Today** (checked in the running app at 1920 × 1030): one column 768 wide in the middle, both sides empty, and the sources as small chips at the very end of the page. A step holds only a stage and a title, and its source is guessed. Links that open a book at a page and a lecture at a second already work.

**Findings** (Gemini, Neon, high, web search on)

- Sources beside the content: [Readwise Reader](https://readwise.io/reader/update-aug2026), [Obsidian](https://obsidian.md/help/sidebar). Notes in the margin: [Tufte CSS](https://edwardtufte.github.io/tufte-css/).
- Things at the bottom are missed, because the page looks finished before them: [NN/g, illusion of completeness](https://www.nngroup.com/articles/illusion-of-completeness/).
- Hidden drawers are not discovered and give two scrolls: [Moodle forum](https://moodle.org/mod/forum/discuss.php?d=434187). Side columns are ignored when they have nothing to do with the present step: [C&RL study](https://crl.acrl.org/index.php/crl/article/view/24754/32577).
- Grey is read as "switched off": [NN/g, button states](https://www.nngroup.com/articles/button-states-communicate-interaction/). So only the cover is grey, never the name; the colour also comes with the keyboard; on a touch screen covers are always coloured; the present step's source is always coloured. No study about grey book covers was found.
- A part needs an end as well as a start: [W3C media fragments](https://www.w3.org/TR/media-frags/). Progress must be measured on the part, not on the whole file: [a Canvas Studio fault](https://community.instructure.com/en/en/kb/articles/660526-how-do-i-view-studio-analytics-for-individual-viewers).

**Four choices for the sources. The user picks one.**

| Choice | Good | Less good |
| :--- | :--- | :--- |
| **1. A column at one side, always in view (recommended)** | nothing hidden; the present step's source is large, on top, with its pages and "Read"; one place to look | uses one side only; folds into the strip of choice 3 in a smaller window |
| 2. Books on one side, lectures and articles on the other | fills both sides, larger covers | two places to look; needs the full screen |
| 3. Strip at the edge that slides open, can be kept open | calmest page, works in any window | names are hidden until it opens |
| 4. In the margin, each source beside its stage | clearest link between a source and its stage | long pathways scroll the sources away |

**Exact steps**

- A step's source has a start and an end: pages 24 to 31, or 12:40 to 25:00. Chapters of the book can be picked instead of typing.
- The button says what it opens ("Read pages 24 to 31"). A review ("12 cards") and a Coursera lesson ("5 parts") are steps in the same way.
- **The circle (KEY-857).** A small circle with a percentage, in the theme's green, never yellow. In the reader: in the top bar, before the panel button. In a lecture and on Coursera: next to Note. In a review: beside More. No circle when the open material is not part of a step.
- **A click on the circle** shows what is left (pages, minutes, cards or parts), "Mark as done", the next step whatever its kind, the other steps under way with a circle each, and the pathway's name as the way back.
- **Several steps at once:** the circle always belongs to the open material only. If one material is in two steps, it shows the step it was opened from.
- **The day's progress is something else.** It comes later, when the day can be planned by the user's preferences and abilities: KEY-665, planned with the epic KEY-840. The circle never counts the day.
- **"Add to pathway" (KEY-862)** in the three-dot menu of the reader, a lecture and a Coursera course, in the menu of each review deck, and in More while reviewing. The pathways open beside the menu, with "New pathway" last and a check mark on those that already hold the material. Then a short message with Undo, and "Choose pages" or "Choose minutes" where that fits.
- At the end of the part the step is marked done, with Undo, and the next one is offered. A step without a part works as today.

## 7. Phases

1. **The window.** One box and four tiles in place of the tabs, everywhere. "From library" and "Add new" in pathways. "Find a reference" removed. Playlists in the library, Lectures and pathways.
2. **The phone.** Secure page, live camera, photos one after another, nothing lost. Cover scanner fixes. No new dependency.
3. **The document.** Trim, straighten, clean, number, reorder, retake, one PDF, text recognition in the background.
4. **Search online.** The sources of §4, one by one, each with a test against a saved answer.
   The Save button of section 4b, in the Feed and on opened sites, comes with this phase or earlier: it needs none of the sources (KEY-858).
5. **Exact steps in pathways** (section 6b, KEY-857). The sources beside the plan come with phase 1.
6. **Optional extras, after a yes.** The two small models, cover search by picture.

Phases 1 and 2 give the most relief and depend on nothing new.

## 7b. What was built, and what was found while building

- **Online sources that answer (checked live, 2026-12-27):** Shamela (titles from BagLib's own catalogue, texts from its public service), Wikisource, Internet Archive, Project Gutenberg, HadeethEnc, the Tafsir Center, DOAJ. **Left out:** Google Books (as agreed), IslamHouse (no search that programs may use), OpenAlex (needs a key).
- **Sites that open inside BagLib with the words already searched:** IslamWeb, IslamWay, Dorar, Alukah, Hindawi. IslamWay answered with empty pages on that day.
- **Folders:** migration 045 (`watched_folder`, `watched_folder_file`). A book the user removes does not come back by itself.
- **Undo:** only what was added since BagLib was opened can be taken back, and only copies that BagLib made are deleted.
- **YouTube's rules** ask for a player at least 200 pixels high, so the playlist card shows a larger player than the picture in the design.
- **Choose videos:** YouTube gives the names of videos one at a time, so a name appears when its line comes into view.

**The document scanner (KEY-787)**

- **The phone only takes pictures.** BagLib serves its own page on the home network with a certificate it makes itself, and the camera takes a photo when the page lies still. The user turns pages until they are done; everything else is on the computer. Photos wait on the phone until the computer confirms them.
- **No model and no new library.** The page is found, straightened and cleaned by plain code (`src/shared/page-finder.ts`), the same on the phone and on the computer. Tried on 41 photos: sheets on cloth, wood and coloured tables, and real covers. A sheet that runs off the photo is recognised as cut.
- **Extras, approved:** *It is fine* (keep a page marked as blurred), *Two pages* (an open book becomes two pages, the right one first in Arabic), *Remove page* with Undo, *Continue* an unfinished document, *Show the code* again, and *Open* on the message after saving.
- **A paper book** without a file has “Scan its pages” in its menu; the document is kept with that book.
- **Not checked:** a real phone. The live check uses a pretend phone with a filmed page.

**Physical books (KEY-854)**

- **One window** in place of the old cover scanner: the code with the two choices, then the list. The phone's page is the document scanner's, in its covers mode. The cover is cut out of its photo on the computer; the photo is kept.
- **What BagLib asks.** A title is taken without asking only when a catalogue knows it, or when Gemini read it. Tried on real covers, the local reading gives nonsense for ornate lettering ("اااا" for شرح ابن عقيل), so such a title is asked about, with the reading filled in: one click when it is right. A name the user types also starts a new search, without the author that was misread.
- **Numbers** follow the order of the photos, and a book that waits for its name keeps its place. Choosing the next shelf starts a new row; books still waiting from the shelf before stay with it.
- **Free copies** come after the books are added, from Shamela, Wikisource, Project Gutenberg and the Internet Archive, and only when title and author surely agree. A book added before its search ended still gets its copy.
- **Search by this photo** shows only with the user's own Google Cloud Vision key (kept encrypted, entered in the metadata sources window). Not tried with a real key.
- **An unfinished list** waits and is offered again; finished lists are deleted after 30 days.
- **Not checked:** a real phone, and Gemini's reading in the new window.

**Pathways (KEY-853, KEY-857, KEY-862)**

- **The mix, as drawn.** The sources are a column beside the plan when the page is at least 1308 pixels wide; a small button folds it to a strip at the edge. Folded, each stage shows its own sources in the margin when there are 190 pixels for them. In a small window only the strip stays, and the column opens over the plan. There is no separate full-screen layout. The choice is remembered.
- **"Find a reference" is gone** from pathways and the quick note. One line of search does the same: books, notes, ayahs by number or words, hadith.
- **A step's own window:** pages or chapters of a book, minutes of a lecture on a line with two handles, a number of cards, a course, a link. Several sources in one step.
- **What the circle counts.** A page counts after two and a half seconds in view, so leafing through a book is not reading it. A lecture counts to where it was played. Cards count each card once, since the step was given the deck. A course counts what its site says. Turning back takes nothing away. At the end the step is done, and its window opens by itself with Undo and the next step.
- **On a lecture's time line** two marks show where the step begins and ends.
- **"Add to pathway"** puts a book or a lecture in the stage that is under way. A deck or a course becomes a step of its own (at most 20 cards). Undo also takes away the pathway's tag, unless the book had it before. "New pathway" opens its window over what is open, with that material in it.
- **Database:** migration 047 (`pathway_step_part`), see the data dictionary.

## 7c. After the user's first real use (2026-12-28)

The user scanned real books with a real phone, then listed what was wrong. What changed:

**The phone's page (KEY-863)**

- It speaks the language BagLib is set to, not the phone's own.
- The first step is now "Tap **Open the camera** below", then the steps for the browser's warning.
- The picture is asked for in 4:3 and fills the screen between two thin bars.
- **The pictures can be opened on the phone:** a list, then one picture with *Retake*, *Turn*, *Trim* and *Delete* (with Undo). Turning and trimming are kept as an instruction for the computer; the original photo is never changed.
- **The title page is a mode of its own, in yellow,** and it names the book it belongs to. It is offered after a cover and it is never confused with the next book. A picture taken as a book by mistake can be made the title page of the book before it.

**Automatic capture (KEY-864)**

- Measured on 99 frames made from the user's own photos: the page was framed rightly in 78 of 99, before in 41.
- The next page beside the wanted one, a tilted page and a dark table are handled better. A new page is noticed by a change of the picture, not only by an empty table.
- Still hard: a cover of nearly the same colour as the table, and glossy covers under a lamp. The button always works.

**The whole picture can be turned** in the scanner's editing window, together with its corners.

**Covers from the internet (KEY-865)**

- Google Books and Open Library know few Arabic books. The cover is now also looked for on Goodreads and with Bing's picture search. **What is sent:** the title and the author, nothing else, and only when "Online" is chosen for covers.
- A picture is taken only when the title surely agrees and its shape is a book's. On ten of the user's own books: 4 to 5 right, none wrong. When none is found the photo of the cover stays, and an "i" says so.

**Pathways (KEY-866)**

- Every pathway has the new page: curriculum, research project, template, own outline and AI draft. The old research page is deleted.
- "Stages, dates and templates" became two quiet parts, *Plan* and *Exam or deadline*, each a row of buttons with only the chosen one open.
- **A video has minutes, not pages.** It is whole by default ("The whole video"). A small button opens a small menu for a part of it. Older steps that gave videos pages are put right by themselves.

**Study links (KEY-842)**

- Every kind opens its place: ayah, range, hadith, poem, book, page, moment of a lecture, note, paragraph.
- A link whose target is gone says so, with a button that removes the link. An ayah link shows the surah's name in the language of BagLib.
- **Not covered:** links to people made with @ in notes open nothing yet (a task of its own).

**Checked with a real Coursera course:** a step on a course the user follows shows the course's real share and opens its next lesson. Finishing a lesson was not tried, because it would change the user's course.

## 8. Risks

| Risk | Answer |
| :--- | :--- |
| The phone's warning frightens people | one plain screen before it, and "Choose photos instead" |
| Windows Firewall blocks the phone | the check that the paper-book scanner already has, and its message |
| The page is reachable by others on the same Wi-Fi | a one-time code in the QR, only while the window is open, photos only |
| A source changes or closes | each one separate, switched off by itself, never holding up the rest |
| Hundreds of photos fill the memory | pages written to disk as they arrive, small pictures on screen |
| The window grows full again | a new kind of material goes into the box, not into a new tile |

**Unverified ideas, kept for later:** take the photo when a page is turned; two facing pages from one photo; recognise a page photographed twice; read the page number printed on the page to find a missing one.

## 9. Decisions for the user

1. The design itself, and **which of the four choices** of section 6b.
2. The phone's one-time warning (recommended), or a server of BagLib's own.
3. The two small models, about 36 MB together, and the runtime they need. Recommended: later, after trying step 1 on real pages.
4. Optional keys: OpenAlex (free), Google Vision (free up to 1,000 a month).

**Rights:** the user decides on sources and tools (AGENTS.md); the licences above are for information.

## 10. Jira

| Key | What |
| :--- | :--- |
| KEY-843 | The Add material window (phase 1) |
| KEY-853 | Pathways: From library and Add new, no "Find a reference", playlists in both places, sources beside the plan (phase 1) |
| KEY-857 | Pathways: a step opens its own pages or minutes (phase 5) |
| KEY-858 | One Save button in the Feed's reader, the integrated browser and opened sites (section 4b) |
| KEY-854 | Physical books: the fixes of section 6, books opening in the list (phase 2) |
| KEY-861 | The place of a book: one shelf and a number (with KEY-854) |
| KEY-862 | "Add to pathway" in the three-dot menus |
| KEY-787 | The document scanner (phases 2 and 3) |
| KEY-852 | Online search in several sources (phase 4) |
| KEY-842 | Bug: study links must open the exact place |
| KEY-863, KEY-864, KEY-865 | The phone's page, automatic capture, covers from the internet (section 7c) |
| KEY-866 | Every pathway in the new view; minutes for videos (section 7c) |
| KEY-840 | Separate epic: a daily wird for everything (KEY-844 to KEY-851) |
