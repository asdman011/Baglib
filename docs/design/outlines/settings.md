# 20 · Settings

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

Every page and window of the settings: language and look, messages, space, copies, the lock, the assistant, add-ons, and what each place of BagLib lets you choose.

- **State:** drawn; suggestions wait · Jira KEY-940
- **Design:** https://claude.ai/artifact/KeNVjpW8vQ3ZT5FCwqdLDF (private to the user) · saved 2026-12-29, version 1798513551-1022
- **Pictures:** 227. A name in `this form` is a picture: `docs/design/previews/settings/<name>.webp`. Its page is `docs/design/canvases/settings/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** Signing in to a cloud, a real key for the assistant, putting a copy back after the restart, an empty library, moving BagLib to another drive, browser extensions, Windows Hello, a touch screen, everything with the keyboard alone

## Suggestions

### SET-01 · The proposed model does not exist any more

Broken · Small work · **Repaired on 29 December 2026 (KEY-941)** · `set-ai-3-now` `ar-set-ai-3-now`

- How it was: BagLib fills in a Claude model that was switched off in October 2025, and suggests a second one switched off in February 2026. Even with a good key the assistant never answers.
- Now: BagLib proposes a model that exists, offers a list, and repairs an old name by itself.
- Gain: You paste your key and it works.

### SET-07 · It says that the poems are not installed

Broken · Small work · **Repaired on 28 December 2026** · `set-p-packs-now` `ar-set-p-packs-now`

- How it was: The poems are there and work; Add-ons shows them as installed at the same moment. This window only knows that Poetry has not been opened yet.
- Now: The state stands once, in Add-ons, and it is right.
- Gain: Nobody looks for something to install.

### SET-02 · “Configure” often does not configure

Confusing · Medium work · **Built on 29 December 2026 (KEY-964)** · `set-sec-general-was` `set-sec-general-now` `ar-set-sec-general-was` `ar-set-sec-general-now`

- How it was: The same button starts the first book again, opens a small window, or closes the settings and takes you to another page of BagLib. Twelve of these buttons only lead away.
- Now: Each button says what it does: “Read again”, “Choose”, “Open the library”. What can be set is set right here.
- Gain: You know before you press what will happen.

### SET-03 · The same thing in several places

Confusing · Medium work · **Waiting for the user** · `set-sec-storage-now` `set-sec-storage-better` `ar-set-sec-storage-now` `ar-set-sec-storage-better`

- Now: Space is in two windows, the state of the packs in “Installed packs” and again in Add-ons. Copies are in “Sync and backup”, “Cloud backup” and “Export my data”, and a second export is under Advanced. Search sources are in two windows as well.
- Change: One page for space and files, one page for copies and export.
- Gain: You no longer wonder which of them is the right one.

### SET-04 · Seven pages with one single row

Confusing · Medium work · **Waiting for the user** · `set-sec-appearance-now` `set-sec-appearance-better` `ar-set-sec-appearance-now` `ar-set-sec-appearance-better`

- Now: Appearance, workspace, notifications, privacy, Sunnah, courses and prayer times each hold one row, and most of them only open another window.
- Change: What belongs together stands on one page, with the switches on it.
- Gain: One press less for most settings, and less to search through.

### SET-05 · Words only programmers know

Confusing · Medium work · **Waiting for the user** · `set-p-ai-now` `set-p-ai-better` `ar-set-p-ai-now` `ar-set-p-ai-better`

- Now: “BYOK”, “Primary LLM Provider”, “Base URL / Endpoint”, “Anti-Spoiler RAG Context Ceiling”, “SRS”, “RSSHub”, “unpacked Chromium extension”. In Arabic the English words stand in brackets behind.
- Change: Plain words: who answers, your key, the model, how much it helps you.
- Gain: Everybody can set up the assistant.

### SET-08 · The search does not know everyday words

Confusing · Small work · **Built on 30 December 2026 (KEY-968)** · `set-srch-0-was` `set-srch-0-now` `ar-set-srch-0-was` `ar-set-srch-0-now`

- How it was: “Dark” finds only the welcome screen, not the switch for light and dark. “Password”, “microphone” and “trash” find nothing at all. A result does not say on which page it stands.
- Now: The search knows the words people use, says where a setting belongs, and lets you change it right in the result.
- Gain: You find it with your own word.

### SET-11 · Program code in the settings

Confusing · Small work · **Built on 30 December 2026 (KEY-967)** · `set-p-plugins-was` `set-p-plugins-now` `ar-set-p-plugins-was` `ar-set-p-plugins-now`

- How it was: Below two of the three extras stands their program text, with version numbers and “Baglib Core”.
- Now: Three switches, each with one sentence.
- Gain: You understand what you switch on.

### SET-06 · Windows that look like another program

Untidy · Small work · **Built on 30 December 2026 (KEY-968)** · `set-p-lock-was` `set-p-lock-now` `ar-set-p-lock-was` `ar-set-p-lock-now`

- How it was: The lock, the assistant, the extras for reading and the copies are violet, orange and white, with their own buttons and switches. Everything else in BagLib is green and paper.
- Now: All windows in the look you approved.
- Gain: BagLib feels like one thing.

### SET-09 · Other names than in the rest of BagLib

Untidy · Small work · **Built on 29 December 2026 (KEY-961)** · `set-sec-general-was` `set-sec-general-now` `ar-set-sec-general-was` `ar-set-sec-general-now`

- How it was: Here it says Today, Planner, Courses, in Arabic also «الخلاصات». Everywhere else the same places are called Home, Tasks, Pathways and «الرافد». “About” stands under General, crash reports under Advanced.
- Now: The same names everywhere, fewer and clearer groups.
- Gain: You find the settings of a place under the name you know.

### SET-10 · Two languages in one message

Untidy · Small work · **Built on 30 December 2026 (KEY-968)** · `set-stor-miss-was` `set-stor-miss-now` `ar-set-stor-miss-was` `ar-set-stor-miss-now`

- How it was: The reason stands in Arabic and English in the same line. A copy is called “Point-in-time library backup” in Arabic too, and it says «30 كتب». The sizes are written as MB in one window and «م.ب» in the next.
- Now: Each message in your language only, with the right form of the number.
- Gain: It reads as if written for you.

### SET-12 · It still offers Warsh

Untidy · Small work · **Built on 29 December 2026 (KEY-951)** · `set-sec-quran-was` `set-sec-quran-now` `ar-set-sec-quran-was` `ar-set-sec-quran-now`

- How it was: The text says “Hafs or Warsh reading profile”. You decided for Hafs only (KEY-814).
- Now: What can be set stands here; the rest is chosen in the Quran itself.
- Gain: No promise that is not kept.

### SET-13 · One good word above a hundred lines

Untidy · Small work · **Built on 30 December 2026 (KEY-968)** · `set-adv-1-was` `set-adv-1-now` `ar-set-adv-1-was` `ar-set-adv-1-now`

- How it was: After “Healthy” follow the names of all inner tables and how many rows each one has.
- Now: One line: yes, it is in order. The rest only for people who know databases.
- Gain: You get the answer you asked for.

### SET-14 · A question in the grey box of Windows

Untidy · Small work · **Built on 30 December 2026 (KEY-968)** · `set-snap-4-was` `set-snap-4-now` `ar-set-snap-4-was` `ar-set-snap-4-now`

- How it was: Before this, a plain box of Windows asks whether you are sure, with the buttons OK and Cancel. The same when you delete a copy.
- Now: BagLib asks in its own window and shows which copy it is.
- Gain: You see what you are about to do.

## Scenarios

### Finding a setting

- **The first page** · `set-sec-general-was` `set-sec-general-now` `ar-set-sec-general-was` `ar-set-sec-general-now` · SET-02, SET-09
- **A page with one row** · `set-sec-appearance-now` `set-sec-appearance-better` `ar-set-sec-appearance-now` `ar-set-sec-appearance-better` · SET-04
- **Tabs and opening** · `set-sec-workspace-now` `ar-set-sec-workspace-now` · SET-04
  - SET-04 here: One row, and behind it a window with four simple choices.
- **The window behind it** · `set-p-workspace-now` `ar-set-p-workspace-now` · SET-04
  - SET-04 here: They have room on the page itself.
  - Four clear choices.
- **Searching** · `set-srch-ok-now` `ar-set-srch-ok-now`
  - It answers while you type, and also finds words from the explanations.
- **Searching for “dark”** · `set-srch-0-was` `set-srch-0-now` `ar-set-srch-0-was` `ar-set-srch-0-now` · SET-08
- **Several results** · `set-srch-2-now` `ar-set-srch-2-now` · SET-03
  - SET-03 here: Three rows for keeping copies of your library.
  - All of them on one page.
- **Nothing found** · `set-srch-6-now` `ar-set-srch-6-now`
  - It says so plainly.

### Language, look, messages

- **The other language** · `set-lang-1-now` `ar-set-lang-1-now`
  - Changes at once, the whole window turns around.
- **Light and dark** · `set-theme-2-now` `ar-set-theme-2-now`
  - Changes at once in every window.
- **Messages** · `set-sec-notifications-now` `ar-set-sec-notifications-now` · SET-04
  - SET-04 here: One row only.
- **What may reach you** · `set-p-notifications-now` `ar-set-p-notifications-now`
  - For each source you choose whether it may show itself, make a sound, and what it may do while you concentrate.
- **Quiet times** · `set-ntf-2-now` `ar-set-ntf-2-now`
  - Clear, and you can never lock yourself out.
- **A quiet time** · `set-quiet-1-now` `ar-set-quiet-1-now`
  - From, until, a name, and the lock if you like.
- **The modesty filter** · `set-p-modestyFilter-now` `ar-set-p-modestyFilter-now`
  - Every choice in plain words. It also says that the pictures are checked on your own computer.
- **Add-ons** · `set-p-features-now` `ar-set-p-features-now`
  - What each part does, how much space it takes, and one switch.
- **The end of the list** · `set-add-3-now` `ar-set-add-3-now`
  - All 19 can be switched off; nothing you saved is lost.
- **About BagLib** · `set-go-about-now` `ar-set-go-about-now`
  - Version, shortcuts, and a way to report a problem.

### Space and files

- **Four windows about storage** · `set-sec-storage-now` `set-sec-storage-better` `ar-set-sec-storage-now` `ar-set-sec-storage-better` · SET-03
- **How much space** · `set-p-appStorage-now` `ar-set-p-appStorage-now`
  - Honest and complete: what takes how much, and how much is free.
- **Limit, cleaning, moving** · `set-app-1-now` `ar-set-app-1-now`
  - It explains what happens before anything is moved.
- **The files of your books** · `set-p-storage-now` `ar-set-p-storage-now` · SET-05
  - SET-05 here: “Audit”, “auto-rebind”, “bad hash”, “drive unmounted”.
  - Every file with its place and state.
- **A file is gone** · `set-stor-miss-was` `set-stor-miss-now` `ar-set-stor-miss-was` `ar-set-stor-miss-now` · SET-10
  - It notices the missing file and offers to find it.
- **Installed packs** · `set-p-packs-now` `ar-set-p-packs-now` · SET-07
- **The folder of your books** · `set-p-folder-now` `ar-set-p-folder-now`
  - It says that your files stay where they are.

### Copies and export

- **Three doors** · `set-sec-sync-now` `ar-set-sec-sync-now` · SET-03
  - SET-03 here: All three are about keeping a copy of your library.
- **Your own server** · `set-p-sync-now` `ar-set-p-sync-now` · SET-05
  - SET-05 here: The window opens with the hardest way: WebDAV, S3, SFTP. The easy one is the second tab.
  - Ten kinds of places are possible.
- **Without an address** · `set-cloud-err-now` `ar-set-cloud-err-now`
  - It says what is missing.
- **In your cloud** · `set-p-driveBackup-now` `ar-set-p-driveBackup-now`
  - Very honest: what the copy holds, what it does not hold, and who can read it.
- **Copies on this computer** · `set-snap-1-now` `ar-set-snap-1-now` · SET-05
  - SET-05 here: “Snapshots & Safe Rollback” means: copies.
  - It works without internet.
- **A copy is made** · `set-snap-3-was` `set-snap-3-now` `ar-set-snap-3-was` `ar-set-snap-3-now` · SET-10
  - Made and checked in a few seconds.
  - SET-10 here: Each message in your language only, with the right form of the number. Gain: It reads as if written for you. How it was: “Point-in-time library backup”, in Arabic too. It counts 30 books while the library shows 28.
- **Before putting it back** · `set-snap-ask-now` `ar-set-snap-ask-now`
  - BagLib asks in its own window: which copy, how many books, how big. “Cancel” is chosen until you press the other button.
- **Before deleting a copy** · `set-snap-ask-del-now` `ar-set-snap-ask-del-now`
  - The same question, with a red button. The Esc key keeps the copy.
- **Putting it back** · `set-snap-4-was` `set-snap-4-now` `ar-set-snap-4-was` `ar-set-snap-4-now` · SET-14
  - It is checked first, and your library of now is kept.
- **Export** · `set-p-dataExport-now` `ar-set-p-dataExport-now`
  - You choose what goes out, and it says how big it will be. No passwords are ever inside.
- **Before exporting** · `set-exp-1-now` `ar-set-exp-1-now`
  - One file or one folder, well explained.
- **Exported** · `set-exp-2-now` `ar-set-exp-2-now`
  - It says how many files, how big, and where.
- **The second export** · `set-exp-3-now` `ar-set-exp-3-now` · SET-03
  - SET-03 here: Another export of the same library, under Advanced.

### The lock

- **The way there** · `set-sec-privacy-now` `ar-set-sec-privacy-now` · SET-04
  - SET-04 here: One row. It promises “private shelves”, but no such thing can be set in the window.
- **Switched off** · `set-p-lock-was` `set-p-lock-now` `ar-set-p-lock-was` `ar-set-p-lock-now` · SET-06
- **Choosing a PIN** · `set-lock-1-now` `ar-set-lock-1-now`
  - Four digits or more, typed twice.
- **Two different PINs** · `set-lock-2-now` `ar-set-lock-2-now`
  - It notices, and nothing is saved.
- **Switched on** · `set-lock-4-now` `ar-set-lock-4-now`
  - The lock cannot be switched on without a way to open it.
- **Locked** · `set-lock-5-was` `set-lock-5-now` `ar-set-lock-5-was` `ar-set-lock-5-now` · SET-06
  - Every window is covered at once.
  - SET-06 here: All windows in the look you approved. Gain: BagLib feels like one thing. How it was: The first thing you see in the morning looks foreign.
- **A wrong PIN** · `set-lock-7-now` `ar-set-lock-7-now`
  - “Incorrect PIN”, and you try again.
- **Too many wrong PINs** · `set-lock-8-now` `ar-set-lock-8-now`
  - It makes you wait, and says until when. After that the right PIN opens it.

### Assistant and sources

- **Three rows** · `set-sec-ai-now` `ar-set-sec-ai-now` · SET-03
  - SET-03 here: “Search sources” and “Search and metadata providers” are two windows for nearly the same.
- **The assistant** · `set-p-ai-now` `set-p-ai-better` `ar-set-p-ai-now` `ar-set-p-ai-better` · SET-05
- **Claude chosen** · `set-ai-3-now` `ar-set-ai-3-now` · SET-01
- **Trying it** · `set-ai-test-now` `ar-set-ai-test-now`
  - Without an assistant it says kindly that none is set up yet.
- **How much it helps** · `set-ai-2-now` `ar-set-ai-2-now`
  - You decide for each place whether it may only give hints. In tests it is off.
- **Where to look for books** · `set-p-searchProviders-now` `ar-set-p-searchProviders-now`
  - Each source with one sentence.
- **Details and covers** · `set-p-providers-now` `ar-set-p-providers-now` · SET-03, SET-05
  - SET-03 here: Two of the same sources again, now with an order.
  - SET-05 here: “Metadata”, “execution priority”, “precedence order”.

### The places of BagLib

- **Home** · `set-sec-today-was` `set-sec-today-now` `ar-set-sec-today-was` `ar-set-sec-today-now` · SET-02
  - SET-02 here: Each button says what it does: “Read again”, “Choose”, “Open the library”. What can be set is set right here. Gain: You know before you press what will happen. How it was: Three buttons “Configure”: the first and the last close the settings, the middle one opens a window with one closed line in it.
- **Study pauses** · `set-p-rhythm-now` `ar-set-p-rhythm-now` · SET-04
  - SET-04 here: A window with one line that has to be opened again.
- **Led to Home** · `set-go-dashboard-now` `ar-set-go-dashboard-now` · SET-02
  - SET-02 here: Each button says what it does: “Read again”, “Choose”, “Open the library”. What can be set is set right here. Gain: You know before you press what will happen. How it was: You asked to configure something and stand on Home.
- **Tasks** · `set-sec-planner-now` `ar-set-sec-planner-now`
  - Eight switches, each with one sentence. So it should be everywhere.
- **Library** · `set-sec-library-was` `set-sec-library-now` `ar-set-sec-library-was` `ar-set-sec-library-now` · SET-02
  - SET-02 here: Each button says what it does: “Read again”, “Choose”, “Open the library”. What can be set is set right here. Gain: You know before you press what will happen. How it was: “Configure” closes the settings and shows the library. The same with Quran, Sunnah and notes.
- **Reader** · `set-sec-reader-was` `set-sec-reader-now` `ar-set-sec-reader-was` `ar-set-sec-reader-now` · SET-02
  - SET-02 here: Each button says what it does: “Read again”, “Choose”, “Open the library”. What can be set is set right here. Gain: You know before you press what will happen. How it was: “Reader preferences” needs an open book.
- **Without an open book** · `set-go-reader-now` `ar-set-go-reader-now` · SET-02
  - SET-02 here: Each button says what it does: “Read again”, “Choose”, “Open the library”. What can be set is set right here. Gain: You know before you press what will happen. How it was: You end on an empty page.
- **Saving** · `set-p-saving-now` `ar-set-p-saving-now`
  - Clear and careful, with an explanation behind every i.
- **Dictionaries** · `set-p-dictionary-now` `ar-set-p-dictionary-now`
  - You put them in the order you like.
- **Extras for reading** · `set-p-plugins-was` `set-p-plugins-now` `ar-set-p-plugins-was` `ar-set-p-plugins-now` · SET-11
- **Quran** · `set-sec-quran-was` `set-sec-quran-now` `ar-set-sec-quran-was` `ar-set-sec-quran-now` · SET-12
- **The daily wird** · `set-p-wird-now` `ar-set-p-wird-now`
  - Three plain questions.
- **quran.ai** · `set-p-quranOnline-now` `ar-set-p-quranOnline-now`
  - It says exactly what is sent.
- **Sunnah** · `set-sec-sunnah-now` `ar-set-sec-sunnah-now` · SET-04
  - SET-04 here: One row that only leads away.
- **Notes** · `set-sec-notes-was` `set-sec-notes-now` `ar-set-sec-notes-was` `ar-set-sec-notes-now` · SET-02
  - Good sentences.
  - SET-02 here: Each button says what it does: “Read again”, “Choose”, “Open the library”. What can be set is set right here. Gain: You know before you press what will happen. How it was: The first button only opens the notes.
- **Cards** · `set-sec-cards-now` `ar-set-sec-cards-now` · SET-05
  - SET-05 here: “SRS Next Day Starts At” means: when does a new day begin?
- **When the day begins** · `set-p-srsRollover-now` `ar-set-p-srsRollover-now` · SET-05
  - SET-05 here: The same choice twice, once as a list and once as buttons.
- **Courses** · `set-sec-courses-now` `ar-set-sec-courses-now` · SET-04
  - SET-04 here: One row that only leads away.
- **Led to the pathways** · `set-go-courses-now` `ar-set-go-courses-now` · SET-09
  - SET-09 here: The same names everywhere, fewer and clearer groups. Gain: You find the settings of a place under the name you know. How it was: The button said “Courses”, the page says “Pathways”.
- **Feed** · `set-sec-feed-now` `ar-set-sec-feed-now` · SET-05
  - SET-05 here: “RSSHub servers” is for very few people and belongs under Advanced.
- **Old news** · `set-p-feedCleanup-now` `ar-set-p-feedCleanup-now`
  - It says what is never removed.
- **The suggested sources** · `set-p-feedSourceList-now` `ar-set-p-feedSourceList-now`
  - It says that nothing about you is sent.
- **RSSHub** · `set-p-feedRssHub-now` `ar-set-p-feedRssHub-now` · SET-05
  - SET-05 here: Three addresses nobody can judge.
- **Pictures in articles** · `set-p-feedReaderBlur-now` `ar-set-p-feedReaderBlur-now` · SET-03
  - SET-03 here: Belongs to the modesty filter.
- **Prayer times** · `set-sec-prayer-now` `ar-set-sec-prayer-now`
  - Shown in the artifact about prayer.

### Advanced

- **Five rows** · `set-sec-advanced-was` `set-sec-advanced-now` `ar-set-sec-advanced-was` `ar-set-sec-advanced-now` · SET-02
  - SET-02 here: Each button says what it does: “Read again”, “Choose”, “Open the library”. What can be set is set right here. Gain: You know before you press what will happen. How it was: Text recognition and page tools lead to the reader and need an open book.
- **Led to an empty page** · `set-go-ocr-now` `ar-set-go-ocr-now` · SET-02
  - SET-02 here: Each button says what it does: “Read again”, “Choose”, “Open the library”. What can be set is set right here. Gain: You know before you press what will happen. How it was: Nothing can be set without an open book.
- **Advanced tools** · `set-p-advanced-now` `ar-set-p-advanced-now` · SET-03
  - SET-03 here: The second export.
- **Checking the library** · `set-adv-1-was` `set-adv-1-now` `ar-set-adv-1-was` `ar-set-adv-1-now` · SET-13
  - It says “Healthy”.
- **Search made new** · `set-adv-2-now` `ar-set-adv-2-now`
  - Ready after a moment.
- **For people who know databases** · `set-adv-u-now` `ar-set-adv-u-now`
  - Hidden until you ask for it. Starting over needs a typed word and keeps the old library.
- **Browser extensions** · `set-p-browserExtensions-now` `ar-set-p-browserExtensions-now` · SET-05
  - SET-05 here: Hard to understand.
  - It warns that an extension can see what you do.

### Sizes, themes, switched off

- **The smallest window** · `set-size-min-now` `ar-set-size-min-now`
  - Fits.
- **The assistant, small** · `set-size-min2-now` `ar-set-size-min2-now`
  - Fits.
- **The files, small** · `set-size-min3-now` `ar-set-size-min3-now` · SET-10
  - SET-10 here: Each message in your language only, with the right form of the number. Gain: It reads as if written for you. How it was: Four numbers disappear, and the table has to be moved sideways.
- **A large screen** · `set-size-fhd-now` `ar-set-size-fhd-now`
  - Keeps a good width.
- **The assistant, other theme** · `set-theme-3-now` `ar-set-theme-3-now`
  - Everything can be read.
- **The files, other theme** · `set-theme-5-now` `ar-set-theme-5-now`
  - Everything can be read.
- **Quran switched off** · `set-off-1-now` `ar-set-off-1-now`
  - Its page leaves the list at once.
- **The welcome again** · `set-go-guide-now` `ar-set-go-guide-now`
  - Shown in the artifact about the first start.
- **The first book again** · `set-go-tour-now` `ar-set-go-tour-now`
  - Shown in the artifact about the first start.

## Other pages

### Overview

- Overview · `Main`

### New screens

**Add-ons in the setup: speech to text is coming soon: what the installed version one shows (KEY-981): Transcription is grey and says Coming soon, with no switch and no download. The same words stand beside the other hadith books, the other eras of poetry, and the transcribe buttons of lectures and voice notes. A development run shows everything**

- Now: Add-ons in the setup: speech to text is coming soon · `set-soon-01-now` `ar-set-soon-01-now`
