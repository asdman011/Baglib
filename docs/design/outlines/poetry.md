# 10 · Poetry

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

The library of Arabic poems: finding, reading, reciting and learning them by heart.

- **State:** drawn; suggestions wait · Jira KEY-904
- **Design:** https://claude.ai/artifact/WQAvZy3VGx5t3PqWAB7bmN (private to the user) · saved 2026-12-29, version 1798511144-ffe1
- **Pictures:** 175. A name in `this form` is a picture: `docs/design/previews/poetry/<name>.webp`. Its page is `docs/design/canvases/poetry/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** A poetry file of your own, a real microphone and sound file, players from the web, the share window of Windows, dragging a verse into a note, adding a verse to a note, answers of an AI, choosing several verses by dragging, a touch screen, everything with the keyboard alone, the copy buttons.

## Suggestions

### BYN-01 · Says the poems are not installed, although they are

Broken · Small work · **Repaired on 28 December 2026 (KEY-910)** · `byn-state-01-now` `ar-byn-state-01-now`

- How it was: After a start the first list takes 4 to 10 seconds, and with the filters up to 20, without a word. When the computer is busy, BagLib gives up after 30 seconds, tells you to check the installation, and offers to import a file. This came up three times in our tests.
- Now: The first list comes at once: the cause is found, it sorts all 254,630 poems to show 40. And if it ever takes long, it says so and offers “Try again”.
- Gain: Poetry opens like the other screens.

### BYN-02 · Your starred poems do not show

Broken · Medium work · **Repaired on 28 December 2026 (KEY-911)** · `byn-list-07-now` `ar-byn-list-07-now`

- How it was: Two poems are starred and the bar says “Starred · 2”, but the page stays empty and says nothing. BagLib hides the poems that are not in the list only on the first page of 254,630. A poem that stands further on never appears. It is the same for every list.
- Now: Show every poem of the list, wherever it stands.
- Gain: What you saved, you find again.

### BYN-03 · Five buttons cover the rhyme

Confusing · Small work · **Built on 29 December 2026 (KEY-954)** · `byn-read-02-was` `byn-read-02-now` `ar-byn-read-02-was` `ar-byn-read-02-now`

- How it was: As soon as the pointer is on a verse, its last word is hidden behind the buttons. In Arabic poetry that word carries the rhyme.
- Now: Three buttons beside the verse, in the free margin: note, copy, more.
- Gain: The whole verse stays readable.

### BYN-04 · An old bar covers the title

Confusing · Medium work · **Built on 30 December 2026 (KEY-977)** · `byn-read-04-was` `byn-read-04-now` `ar-byn-read-04-was` `ar-byn-read-04-now`

- How it was: Four commands that look like plain text, and a field “My personal note” that is not your note box. Note, quote and bookmark are three ways to save the same verse. This goes against your decision for one note box and one menu.
- Now: A small bar at the bottom with the same words as the menu: note, copy, list, colours. More verses can be added.
- Gain: The poem stays in sight, and there is one way to write a note.

### BYN-05 · Looking for al-Mutanabbi brings poems of others first

Confusing · Medium work · **Built on 30 December 2026 (KEY-969)** · `byn-find-02-was` `byn-find-02-now` `ar-byn-find-02-was` `ar-byn-find-02-now`

- How it was: For «المتنبي» the first seven results only mention him. His own 322 poems come later, and the poet himself does not come at all, although the field says “Search poems and poets”.
- Now: The poet first, then his poems, then the poems in which he is named.
- Gain: One search for everything.

### BYN-06 · The first part of the panel says “Unavailable”

Confusing · Medium work · **Waiting for the user** · `byn-panel-01-now` `byn-panel-01-better` `ar-byn-panel-01-now` `ar-byn-panel-01-better`

- Now: The panel opens with “Commentary”, and that says “Unavailable”. None of the poems we opened has one, not even the Mu‘allaqat. “Related”, the last part, holds the life of the poet in a frame within a frame with its own “Close”.
- Change: Three parts: The poet, My notes, Recitation. Commentary appears only for a poem that has one.
- Gain: The panel opens with something to read.

### BYN-07 · Your saved verse shows «[[poetry:ashaar:12271:10:11|»

Confusing · Small work · **Built on 29 December 2026 (KEY-954)** · `byn-panel-02-was` `byn-panel-02-now` `ar-byn-panel-02-was` `ar-byn-panel-02-now`

- How it was: Your saved verse begins with «[[poetry:ashaar:12271:10:11|», the link as the computer writes it. You decided it must never show. The list holds saved verses of all poems, not of this one, and of your own note only the title.
- Now: The verse, then your words. This poem first; one press for all poems.
- Gain: You see what you thought of this poem.

### BYN-08 · The first poet is called “dataset collectors”

Confusing · Medium work · **Waiting for the user** · `byn-poets-01-now` `byn-poets-01-better` `ar-byn-poets-01-now` `ar-byn-poets-01-better`

- Now: The list begins with “dataset collectors”, which is no poet. Then 8,184 names by the alphabet, 40 at a time. 772 names stand there more than once: al-Mutanabbi has four entries, with 322, 198, 121 and 9 poems. The number under a name has no word.
- Change: The eras at the side, the poets with the most poems first, one entry for each poet, and “322 poems”.
- Gain: You find a poet by his time, not only by his name.

### BYN-11 · An empty page and no word

Confusing · Small work · **Built on 29 December 2026 (KEY-954)** · `byn-poets-04-was` `byn-poets-04-now` `ar-byn-poets-04-was` `ar-byn-poets-04-now`

- How it was: When no poet has this name, nothing at all is shown.
- Now: One sentence, and two buttons: look in the poems, or clear the search.
- Gain: You know that it looked, and what to do.

### BYN-16 · The panel covers the poem

Confusing · Medium work · **Waiting for the user** · `byn-panel-05-now` `byn-panel-05-better` `ar-byn-panel-05-now` `ar-byn-panel-05-better`

- Now: It lies over the first half of the verses, which is where a verse begins, and over the buttons of the bar.
- Change: The poem moves aside, as asked for the Sunnah and the Quran too.
- Gain: You read and write at the same time.

### BYN-09 · Five labels and two web addresses before the first verse

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `byn-read-01-was` `byn-read-01-now` `ar-byn-read-01-was` `ar-byn-read-01-now`

- How it was: Five labels and two web addresses stand before the first verse. The era is there twice. “Source hemistich / line count 154” means 77 verses. The two addresses are for a footnote. The bar only says “Poetry”.
- Now: One quiet line: metre, rhyme, number of verses. The addresses go behind the “i”. The bar names the poem from the beginning.
- Gain: The poem begins 160 points higher.

### BYN-10 · “Previous verses” and “Next verses” turn pages of poems

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `byn-list-03-was` `byn-list-03-now` `ar-byn-list-03-was` `ar-byn-list-03-now`

- How it was: They are poems, not verses. The words are plain text at the two edges, and they stand there even when nothing was found or while it loads. Lists of poets and the poems of one poet have them too.
- Now: One button in the middle, “Show more poems”, with how many you see.
- Gain: You know there is more, and how to get it.

### BYN-12 · The filters show how the data was made

Untidy · Medium work · **Waiting for the user** · `byn-list-04-now` `byn-list-04-better` `ar-byn-list-04-now` `ar-byn-list-04-better`

- Now: 102 metres in one list, among them the same one under two spellings. “Poem language type” has شعبي, عامي, فصحى and فصيح. “English · Coming soon” is a language with no poems. In the English app the values are Arabic only.
- Change: The 16 classical metres first, two kinds of language, both languages of the app for eras and metres. The language of the poems comes when there is a second one.
- Gain: You find a poem without knowing how someone else sorted it.

### BYN-13 · Buttons that look like words

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `byn-rec-01-was` `byn-rec-01-now` `ar-byn-rec-01-was` `ar-byn-rec-01-now`

- How it was: “Record my voice”, “Attach audio file” and “Add link” are plain text beside fields. The field for the link explains four websites and HTTPS.
- Now: Three clear buttons, each with one line. The name is asked after that.
- Gain: You see at once what you can do.

### BYN-14 · The first screen looks unfinished

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `byn-set-01-was` `byn-set-01-now` `ar-byn-set-01-was` `ar-byn-set-01-now`

- How it was: A large orange button, though this colour is for sources only, a second button right under it, and a last line somewhere else. “Import a local poetry pack…” is for people who made one.
- Now: One sentence, one button, in the middle, like the other empty pages.
- Gain: A good first look at 254,630 poems.

### BYN-15 · Three large buttons for copying between the letters

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `byn-read-06-was` `byn-read-06-now` `ar-byn-read-06-was` `ar-byn-read-06-now`

- How it was: Font and size at the top, then “Share poetry”, “Copy the whole poem”, “Copy the selection”, then the marks and numbers. “Copy the selection” is there with nothing selected.
- Now: Only how the poem looks. Copy, share and learning go into the “…” of the poem.
- Gain: Each thing where you look for it.

### BYN-17 · Leads to the storage of the whole app

Untidy · Small work · **Built on 29 December 2026 (KEY-954)** · `byn-state-09-now` `ar-byn-state-09-now`

- How it was: This line opens the storage of the whole app. Nothing there is about reading poems.
- Now: The reading options of Poetry on a page of their own, or no such line in the menu.
- Gain: The word keeps its promise.

## Scenarios

### The poems

- **Opening Poetry** · `byn-list-01-now` `ar-byn-list-01-now`
  - One bar like Notes, Library and Quran, and the ten Mu‘allaqat first. A button leads back to the poem you read last.
- **Further down** · `byn-list-02-now` `ar-byn-list-02-now`
  - Below the Mu‘allaqat comes the whole library.
- **The end of the list** · `byn-list-03-was` `byn-list-03-now` `ar-byn-list-03-was` `ar-byn-list-03-now` · BYN-10
- **The next page** · `byn-list-03b-now` `ar-byn-list-03b-now`
  - Begins at the top again, and the bar stays.
- **Choosing by era, metre or subject** · `byn-list-04-now` `byn-list-04-better` `ar-byn-list-04-now` `ar-byn-list-04-better` · BYN-12
- **With two choices** · `byn-list-05-now`
  - What you chose stands under the bar, each with its own ×.
- **One era** · `byn-list-05b-now` `ar-byn-list-05b-now`
  - Quick once the library is awake.
- **Starred** · `byn-list-06-now`
  - The star fills at once.
- **Only the starred poems** · `byn-list-07-now` `ar-byn-list-07-now` · BYN-02
- **English poems** · `byn-list-08-now` `ar-byn-list-08-now` · BYN-12
  - BYN-12 here: Offered, but there are none yet.
- **More options** · `byn-list-10-now` `ar-byn-list-10-now` · BYN-17
  - BYN-17 here: The reading options of Poetry on a page of their own, or no such line in the menu. Gain: The word keeps its promise. How it was: One line, and it leads to “Storage”.

### The poets

- **All poets** · `byn-poets-01-now` `byn-poets-01-better` `ar-byn-poets-01-now` `ar-byn-poets-01-better` · BYN-08
- **Finding a poet** · `byn-poets-02-now` `ar-byn-poets-02-now` · BYN-08
  - BYN-08 here: al-Mutanabbi comes four times, with 322, 198, 121 and 9 poems.
- **Poets of one era** · `byn-poets-03-now` `ar-byn-poets-03-now` · BYN-08
  - BYN-08 here: The number without a word.
- **No poet found** · `byn-poets-04-was` `byn-poets-04-now` `ar-byn-poets-04-was` `ar-byn-poets-04-now` · BYN-11
- **The poems of one poet** · `byn-poets-05-now` `ar-byn-poets-05-now`
  - His name stands under the bar. One press on × shows all poems again.
- **The menu of a poet** · `byn-poets-06-now` `ar-byn-poets-06-now`
  - Cards from all his poems.

### Searching

- **Looking for words** · `byn-find-01-was` `byn-find-01-now` `ar-byn-find-01-was` `ar-byn-find-01-now` · BYN-05
  - Answers in a fifth of a second, also without the vowel marks, and shows the verse with the word marked.
  - BYN-05 here: The poet first, then his poems, then the poems in which he is named. Gain: One search for everything. How it was: The famous verse «الخيل والليل والبيداء تعرفني» comes only at place 36 for «الخيل والليل». With one word more it is the first.
- **Looking for a poet** · `byn-find-02-was` `byn-find-02-now` `ar-byn-find-02-was` `ar-byn-find-02-now` · BYN-05
- **Nothing found** · `byn-find-03-was` `byn-find-03-now` `ar-byn-find-03-was` `ar-byn-find-03-now` · BYN-11
  - BYN-11 here: One sentence, and two buttons: look in the poems, or clear the search. Gain: You know that it looked, and what to do. How it was: One small line, and the two paging words under it.
- **In English letters** · `byn-find-04-was` `byn-find-04-now` `ar-byn-find-04-was` `ar-byn-find-04-now` · BYN-11
  - BYN-11 here: One sentence, and two buttons: look in the poems, or clear the search. Gain: You know that it looked, and what to do. How it was: “Mutanabbi” finds nothing, and nothing says that Arabic letters are needed.
- **Opened from a result** · `byn-find-05-was` `byn-find-05-now` `ar-byn-find-05-was` `ar-byn-find-05-now` · BYN-04
  - Goes to the verse and marks it.
  - BYN-04 here: A small bar at the bottom with the same words as the menu: note, copy, list, colours. More verses can be added. Gain: The poem stays in sight, and there is one way to write a note. How it was: The bar over it covers the verses above.

### Reading a poem

- **A poem** · `byn-read-01-was` `byn-read-01-now` `ar-byn-read-01-was` `ar-byn-read-01-now` · BYN-09
  - The verses stand calm and even, half beside half.
- **Pointing at a verse** · `byn-read-02-was` `byn-read-02-now` `ar-byn-read-02-was` `ar-byn-read-02-now` · BYN-03
- **The menu of a verse** · `byn-read-03-now` `ar-byn-read-03-now`
  - The one menu you approved.
- **A chosen verse** · `byn-read-04-was` `byn-read-04-now` `ar-byn-read-04-was` `ar-byn-read-04-now` · BYN-04
- **Further down** · `byn-read-05-now` `ar-byn-read-05-now`
  - The name of the poem and the poet now stand in the bar.
- **The end of a long part** · `byn-read-05b-now` `ar-byn-read-05b-now` · BYN-10
  - BYN-10 here: One button in the middle, “Show more poems”, with how many you see. Gain: You know there is more, and how to get it. How it was: Here “Next verses” is right: the poem goes on. It still looks like plain text.
- **Reading options** · `byn-read-06-was` `byn-read-06-now` `ar-byn-read-06-was` `ar-byn-read-06-now` · BYN-15
- **Where copying goes** · `byn-read-06b-was` `byn-read-06b-now` · BYN-15
  - BYN-15 here: Only how the poem looks. Copy, share and learning go into the “…” of the poem. Gain: Each thing where you look for it. How it was: The same menu again.
- **Large letters** · `byn-read-07-now` `ar-byn-read-07-now`
  - Large verses stand one half under the other. Nothing is cut.
- **Without vowel marks** · `byn-read-07b-now` `ar-byn-read-07b-now`
  - With numbers of the verses, if you like.
- **The menu of the poem** · `byn-read-08-now` `ar-byn-read-08-now`
  - Cards from the poem and memorising.
- **A modern poem** · `byn-read-09-now` `ar-byn-read-09-now`
  - Free verse is centred, line under line.

### The study panel

- **Commentary** · `byn-panel-01-now` `byn-panel-01-better` `ar-byn-panel-01-now` `ar-byn-panel-01-better` · BYN-06
- **Notes** · `byn-panel-02-was` `byn-panel-02-now` `ar-byn-panel-02-was` `ar-byn-panel-02-now` · BYN-07
- **The poet, under “Related”** · `byn-panel-03-now` `ar-byn-panel-03-now` · BYN-06
  - BYN-06 here: Good to have, hard to find.
- **His other poems** · `byn-panel-04-now` · BYN-10
  - BYN-10 here: One button in the middle, “Show more poems”, with how many you see. Gain: You know there is more, and how to get it. How it was: The paging words again.
- **The panel on the poem** · `byn-panel-05-now` `byn-panel-05-better` `ar-byn-panel-05-now` `ar-byn-panel-05-better` · BYN-16

### Recitations

- **No recitation yet** · `byn-rec-01-was` `byn-rec-01-now` `ar-byn-rec-01-was` `ar-byn-rec-01-now` · BYN-13
- **A link that does not work** · `byn-rec-02-now` `ar-byn-rec-02-now`
  - Says what works. Long, but clear.
- **Added** · `byn-rec-03-now` `ar-byn-rec-03-now`
  - Nothing is loaded from YouTube before you press.
- **Recording** · `byn-rec-04-now` `ar-byn-rec-04-now`
  - Shows the time. Tried with silence, not with a real microphone.
- **After recording** · `byn-rec-05-now` `ar-byn-rec-05-now`
  - You can listen first.

### Your notes and lists

- **More actions** · `byn-own-01-was` `byn-own-01-now` `ar-byn-own-01-was` `ar-byn-own-01-now` · BYN-04
  - BYN-04 here: A small bar at the bottom with the same words as the menu: note, copy, list, colours. More verses can be added. Gain: The poem stays in sight, and there is one way to write a note. How it was: “Take a note”, “Save verse to notes” and “Add to a note…” are three ways that sound alike.
- **Saving to a list** · `byn-own-02-now` `ar-byn-own-02-now`
  - Starred, your lists, or a new one.
- **A note** · `byn-own-03-now` `ar-byn-own-03-now`
  - The note box you approved.
- **A note on one word** · `byn-own-03b-now` `ar-byn-own-03b-now`
  - It names the word.
- **A verse with a note** · `byn-own-04-now` `ar-byn-own-04-now`
  - A small mark in the margin.
- **Saved** · `byn-own-05-now` `ar-byn-own-05-now`
  - Says so.
- **Highlighted** · `byn-own-06-now` `ar-byn-own-06-now`
  - Clear in both themes.

### Learning by heart

- **Cards from a poem** · `byn-deck-01-now` `ar-byn-deck-01-now`
  - Verse by verse or the whole poem, and six new verses a day.
- **Cards from all poems of a poet** · `byn-deck-02-now` `ar-byn-deck-02-now`
  - The same window.
- **Made** · `ar-byn-deck-03-now` · SUN-12
  - SUN-12 here: Says “35 cards” and means 35 poems. The verses are many more; the number before you press would help here too.
- **Memorising by hiding words** · `byn-deck-04-now` `ar-byn-deck-04-now`
  - You choose the verses and how much is hidden.
- **The next levels** · `byn-deck-05-now`
  - A hidden word shows when you press it. One of the best parts of Poetry.

### Setting up

- **Poetry is not set up yet** · `byn-set-01-was` `byn-set-01-now` `ar-byn-set-01-was` `ar-byn-set-01-now` · BYN-14
- **Poets, before that** · `byn-set-02-now` · BYN-14
  - BYN-14 here: One sentence, one button, in the middle, like the other empty pages. Gain: A good first look at 254,630 poems. How it was: The same.
- **While it unpacks** · `byn-set-04-was` `byn-set-04-now` `ar-byn-set-04-was` `ar-byn-set-04-now` · BYN-14
  - BYN-14 here: One sentence, one button, in the middle, like the other empty pages. Gain: A good first look at 254,630 poems. How it was: Both buttons stay, and it still says “Use the button above”.
- **Cancelled** · `byn-set-05-now` `ar-byn-set-05-now`
  - Nothing is left over, and you can start again.

### Waiting, faults, sizes and settings

- **When the poems take very long** · `byn-state-01-now` `ar-byn-state-01-now` · BYN-01
- **Loading** · `byn-state-02-was` `byn-state-02-now` `ar-byn-state-02-was` `ar-byn-state-02-now` · BYN-11
  - After six seconds it says that the poems take longer than usual.
  - BYN-11 here: One sentence, and two buttons: look in the poems, or clear the search. Gain: You know that it looked, and what to do. How it was: The paging words stand here although there is nothing to turn.
- **A smaller window** · `byn-state-03-now`
  - One poem in each row.
- **A poem in a smaller window** · `byn-state-04-now`
  - Fits.
- **The panel in a smaller window** · `byn-state-05-now` · BYN-16
  - BYN-16 here: Half of the poem is covered.
- **A chosen verse in a smaller window** · `byn-state-06-now` · BYN-04
  - BYN-04 here: A small bar at the bottom with the same words as the menu: note, copy, list, colours. More verses can be added. Gain: The poem stays in sight, and there is one way to write a note. How it was: The bar takes a quarter of the height.
- **A large screen** · `byn-state-07-now` `ar-byn-state-07-now`
  - The poem stays in the middle.
- **In the other theme** · `byn-state-07b-now` `ar-byn-state-07b-now`
  - English in the dark theme, Arabic in the light one.
- **The list in the other theme** · `byn-state-07c-now` `ar-byn-state-07c-now`
  - Clear.
- **The assistant** · `byn-state-08-now` `ar-byn-state-08-now`
  - The verse goes along as a source. No answer was asked for.
- **“Settings for this screen”** · `byn-state-09-now` `ar-byn-state-09-now` · BYN-17

## Other pages

### Overview

- Overview · `Main`
