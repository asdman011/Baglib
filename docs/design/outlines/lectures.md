# 13 · Lectures

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

Films and recordings: series, the player, what is said, notes at a moment, writing down from the sound, YouTube lists.

- **State:** drawn; suggestions wait · Jira KEY-917
- **Design:** https://claude.ai/artifact/HgMGJpLWoHv7mZge11vavo (private to the user) · saved 2026-12-28, version 1798477065-b17a
- **Pictures:** 209. A name in `this form` is a picture: `docs/design/previews/lectures/<name>.webp`. Its page is `docs/design/canvases/lectures/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-was` how it looked before a suggestion was built, `…-better` the drawn suggestion that is still open, `ar-…` the Arabic interface.
- **Not tried:** Choosing files in the windows of Windows, the small film above other windows, the blurring of faces, looking for new videos, a lecture of many hours, a touch screen.

## Suggestions

### LEC-01 · The text has mistakes, and you can neither know nor correct them

Confusing · Medium work · **Built on 29 December 2026 (KEY-956)** · `lec-write-04-was` `lec-write-04-now` `ar-lec-write-04-was` `ar-lec-write-04-now`

- How it was: In this lecture “النبي صلى الله عليه وسلم” became “النبي صعصان”. Nothing says that a computer wrote the text and may be wrong, and no sentence can be corrected. Such a mistake is found by the search, goes into your notes, and is quoted.
- Now: One line says so. Press a sentence with the right button to correct it, and hear it again while you do. Corrected sentences stay when the text is made anew.
- Gain: You can trust and quote what stands there.

### LEC-02 · Two windows for the same thing, one of them for experts

Confusing · Small work · **Built on 30 December 2026 (KEY-974)** · `lec-write-01-was` `lec-write-01-now` `ar-lec-write-01-was` `ar-lec-write-01-now`

- How it was: After adding a lecture BagLib asks a clear question. From the page of a lecture another window comes: “Auto-transcription”, “Whisper model small-q8_0”, a button in another green, and “OK” to leave. While it works it stands in the middle and you cannot listen.
- Now: The good question everywhere, with the time it will take. The model moves to Settings.
- Gain: One press, and you go on listening.

### LEC-03 · The next lecture announces itself in tiny letters

Confusing · Small work · **Built on 29 December 2026 (KEY-963)** · `lec-end-01-was` `lec-end-01-now` `ar-lec-end-01-was` `ar-lec-end-01-now`

- How it was: “Next: What stays. Playback starts in (seconds): 4. Cancel automatic playback.” Three small lines, underlined, at the edge. Before you have read them, the next lecture is playing.
- Now: A clear card with the name, the seconds, “Play now” and “Stay here”.
- Gain: You decide in time.

### LEC-04 · Nothing says how a note is kept

Confusing · Small work · **Built on 29 December 2026 (KEY-963)** · `lec-one-10-was` `lec-one-10-now` `ar-lec-one-10-was` `ar-lec-one-10-now`

- How it was: “Write what you heard, or /” stands in the line. What “/” does is not said, and not that Enter keeps the note. There is no button either. After deleting a note, the message “Undo” lies on this line.
- Now: “Write a note for this moment”. As soon as you write, “Enter keeps it at 0:27” and a button. Messages stand above the line.
- Gain: You write without thinking about it.

### LEC-07 · Buttons that cannot work

Confusing · Small work · **Built on 29 December 2026 (KEY-963)** · `lec-state-03-was` `lec-state-03-now` `ar-lec-state-03-was` `ar-lec-state-03-now`

- How it was: The file is gone, but “Play”, “Write down what is said” and the speed are still offered, and do nothing. The line above is a path of a disk. For a broken file it says “It may use a codec the app does not support”.
- Now: One calm message in place of the film: what may have happened, “Find the file”, “Try again”, and that your notes are still here.
- Gain: You know what to do.

### LEC-09 · In a small window two good things are gone

Confusing · Small work · **Built on 29 December 2026 (KEY-963)** · `lec-size-01-was` `lec-size-01-now` `ar-lec-size-01-was` `ar-lec-size-01-now`

- How it was: The field to search what is said has vanished, without a sign in its place. The large sentence under the film is gone too, though there is room for it.
- Now: A magnifier in the bar, and the sentence between the film and your notes.
- Gain: It works beside another window, too.

### LEC-10 · A PDF by mistake gives a list of ten formats

Confusing · Small work · **Built on 29 December 2026 (KEY-963)** · `lec-drop-02-was` `lec-drop-02-now` `ar-lec-drop-02-was` `ar-lec-drop-02-now`

- How it was: “Unsupported media format or unavailable file. Choose MP4, M4V, MOV, MKV, WebM …” It does not say which file, and not that a book belongs in the Library.
- Now: One sentence with the name of the file, and a button that puts the book where it belongs.
- Gain: A small slip is put right with one press.

### LEC-11 · A lecture cannot get another name

Confusing · Small work · **Built on 29 December 2026 (KEY-963)** · `lec-all-03-was` `lec-all-03-now` `ar-lec-all-03-was` `ar-lec-all-03-now`

- How it was: A recording keeps the name of its file for ever: “VID-20260311-WA0007”, or a name of seven lines. A series can be renamed, a lecture cannot. “Move up” and “Move down” stand here although the cards lie side by side.
- Now: Another name, earlier and later in the series, write down what is said, mark as heard.
- Gain: Your list has the names you gave.

### LEC-05 · Small windows from another time

Untidy · Small work · **Built on 30 December 2026 (KEY-971)** · `lec-tool-04-was` `lec-tool-04-now` `ar-lec-tool-04-was` `ar-lec-tool-04-now`

- How it was: This one has orange letters, no cross, and stands beside the middle. The one for the picture of a series is a whole window for one button. Deleting a series asks in a grey window of the system.
- Now: The one kind of window that the rest of BagLib has.
- Gain: One hand made it all.

### LEC-06 · A section cannot be changed

Untidy · Small work · **Built on 30 December 2026 (KEY-971)** · `lec-tool-01-was` `lec-tool-01-now` `ar-lec-tool-01-was` `ar-lec-tool-01-now`

- How it was: A wrong word in its name? You have to delete the section, go back to its moment and make it again. Deleting asks nothing and cannot be undone.
- Now: A pencil beside each name, and “Undo” after deleting.
- Gain: A quick correction.

### LEC-08 · Sound recordings all look the same

Untidy · Medium work · **Waiting for the user** · `lec-all-01-now` `lec-all-01-better` `ar-lec-all-01-now` `ar-lec-all-01-better`

- Now: Four dark cards with the same small headphones: only the line below tells them apart. A long name takes seven lines. A folder called “en” becomes a series called “en”. In a list from YouTube every name repeats the name of the list.
- Change: The number in the series on the card, two lines for a name, the part that repeats left out, and a question for a better name when a folder is added.
- Gain: You find lesson 12 at one look.

### LEC-12 · It opens at its last second

Untidy · Small work · **Built on 30 December 2026 (KEY-971)** · `lec-state-06-was` `lec-state-06-now` `ar-lec-state-06-was` `ar-lec-state-06-now`

- How it was: Open a lecture that you have heard, and it stands at 10:40 of 10:40. You have to go back to the beginning yourself.
- Now: It stands at the beginning, and offers the next one too.
- Gain: Listening again is one press.

## Scenarios

### The first lecture

- **Nothing here yet** · `lec-start-01-now` `ar-lec-start-01-now`
  - Says in two lines what this place is for, and has one button.
- **Adding** · `lec-start-02-now` `ar-lec-start-02-now`
  - Files, a whole folder, or YouTube.
- **The menu of this screen** · `lec-start-03-now` `ar-lec-start-03-now`
  - Short. Leads to the settings of Lectures.
- **After adding one** · `lec-ask-01-now` `ar-lec-ask-01-now`
  - A clear question: shall BagLib write down what is said? It says that this happens on your computer.
- **If you say no** · `lec-ask-02-now` `ar-lec-ask-02-now`
  - The lecture opens at once.
- **After adding a folder** · `lec-ask-03-now` `ar-lec-ask-03-now`
  - One question for all of them, and you choose which.
- **The folder as a series** · `lec-ask-04-now` `ar-lec-ask-04-now`
  - A folder becomes a series by itself.
- **Dropping a file on the page** · `lec-drop-01-now` `ar-lec-drop-01-now` · LEC-10
  - LEC-10 here: One sentence with the name of the file, and a button that puts the book where it belongs. Gain: A small slip is put right with one press. How it was: Nothing changes on the page while you hold a file over it, so you do not know that you may drop it.
- **A file that does not fit** · `lec-drop-02-was` `lec-drop-02-now` `ar-lec-drop-02-was` `ar-lec-drop-02-now` · LEC-10

### All lectures

- **The list** · `lec-all-01-now` `lec-all-01-better` `ar-lec-all-01-now` `ar-lec-all-01-better` · LEC-08
  - “You stopped at 0:27”, your last note, and one button to go on. Exactly what you want when you come back.
- **Further down** · `lec-all-02-now` `ar-lec-all-02-now` · LEC-08
  - LEC-08 here: A name with seven lines, and a series called “en”.
- **A new name** · `lec-all-10-now` `ar-lec-all-10-now`
  - The file on your disk keeps its own name.
  - An empty name is not taken.
- **The menu of a card** · `lec-all-03-was` `lec-all-03-now` `ar-lec-all-03-was` `ar-lec-all-03-now` · LEC-11
- **Into a series** · `lec-all-04-now` `ar-lec-all-04-now`
  - The present one has a mark.
- **The menu of a series** · `lec-all-05-now` `ar-lec-all-05-now`
  - Five lines, all clear.
- **Order and choice** · `lec-all-06-now` `ar-lec-all-06-now`
  - Two small lists, nothing more.
- **A series folded away** · `lec-all-07-now` `ar-lec-all-07-now`
  - One line is left.
- **A long series** · `lec-all-08-now` `ar-lec-all-08-now`
  - Shows eight, and says how many more there are.
- **All thirty** · `lec-all-09-now` `ar-lec-all-09-now`
  - In the right order: 9 comes before 10.
- **Finding a word that was said** · `lec-find-01-now` `ar-lec-find-01-now`
  - One of the best things here: it searches the spoken words of all lectures and opens at the sentence.
- **Finding a lecture** · `lec-find-02-now` `ar-lec-find-02-now`
  - By its name.
- **Nothing found** · `lec-find-03-now` `ar-lec-find-03-now`
  - Says so in one line.

### Series

- **A new one** · `lec-ser-01-now` `ar-lec-ser-01-now`
  - One field.
- **Still empty** · `lec-ser-02-now` `ar-lec-ser-02-now`
  - One line says so.
- **Another name** · `lec-ser-04-now` `ar-lec-ser-04-now`
  - The old name is there, ready to change.
- **A picture for it** · `lec-ser-03-was` `lec-ser-03-now` `ar-lec-ser-03-was` `ar-lec-ser-03-now` · LEC-05
  - LEC-05 here: The one kind of window that the rest of BagLib has. Gain: One hand made it all. How it was: A whole window for one small button. The window for choosing a file could open at once.
- **Deleting it** · `lec-ser-05-was` `lec-ser-05-now` `ar-lec-ser-05-was` `ar-lec-ser-05-now` · LEC-05
  - LEC-05 here: The one kind of window that the rest of BagLib has. Gain: One hand made it all. How it was: “Delete this series and keep its lectures?” The question is good, but it comes in a grey window of the system. The picture here shows the page behind it.

### One lecture

- **The page** · `lec-one-01-now` `ar-lec-one-01-now`
  - The film, what is said beside it, and your notes between the sentences. As you approved it on 25 December. Yellow points on the line are your notes.
- **While it plays** · `lec-one-11-now` `ar-lec-one-11-now`
  - The sentence that is said now is marked and stands large under the film.
- **Full screen** · `lec-one-12-now` `ar-lec-one-12-now`
  - Only the film and its sentence. The points of your notes stay.
- **Without sound** · `lec-one-13-now` `ar-lec-one-13-now`
  - The sign changes.
- **More** · `lec-one-02-now` `ar-lec-one-02-now`
  - In four groups.
- **My notes** · `lec-one-03-now` `ar-lec-one-03-now`
  - Each with its moment.
- **The menu of a note** · `lec-one-04-now` `ar-lec-one-04-now`
  - The same as everywhere.
- **A press with the right button on a sentence** · `lec-one-05-now` `ar-lec-one-05-now` · LEC-01
  - LEC-01 here: One line says so. Press a sentence with the right button to correct it, and hear it again while you do. Corrected sentences stay when the text is made anew. Gain: You can trust and quote what stands there. How it was: The sentence can be copied and noted, but not corrected.
- **Searching in what is said** · `lec-one-06-now` `ar-lec-one-06-now`
  - Shows only the sentences that fit.
- **Nothing found** · `lec-one-07-now` `ar-lec-one-07-now`
  - Says so.
- **With the sentence on the film** · `lec-one-08-now` `ar-lec-one-08-now`
  - For full screen. On this page the same sentence stands twice, but you choose that yourself.
- **Speed** · `lec-one-09-now` `ar-lec-one-09-now`
  - From half to three times as fast.
- **In the other theme** · `lec-look-01-now` `ar-lec-look-01-now`
  - Calm in both.
- **The list in the other theme** · `lec-look-02-now` `ar-lec-look-02-now`
  - Everything can be read.

### Notes at a moment

- **Writing** · `lec-one-10-was` `lec-one-10-now` `ar-lec-one-10-was` `ar-lec-one-10-now` · LEC-04
  - The film stops while you write, and the moment is kept.
- **It is kept** · `lec-note-01-now` `ar-lec-note-01-now`
  - Stands at once between the sentences.
- **With a picture of the film** · `lec-note-02-now` `ar-lec-note-02-now`
  - For a board or a page that is shown.
- **All notes of this lecture** · `lec-note-03-now` `ar-lec-note-03-now`
  - In the order of the lecture.
- **Changing one** · `lec-note-04-now` `ar-lec-note-04-now`
  - In its place, without a window.
- **Deleting one** · `lec-note-05-was` `lec-note-05-now` `ar-lec-note-05-was` `ar-lec-note-05-now` · LEC-04
  - Can be undone.
  - LEC-04 here: “Write a note for this moment”. As soon as you write, “Enter keeps it at 0:27” and a button. Messages stand above the line. Gain: You write without thinking about it. How it was: The message covers the line in which you write.

### The text of what is said

- **Before** · `lec-write-00-now` `ar-lec-write-00-now`
  - Says what is missing and offers two ways.
- **Writing it down** · `lec-write-01-was` `lec-write-01-now` `ar-lec-write-01-was` `ar-lec-write-01-now` · LEC-02
- **While it works** · `lec-write-02-was` `lec-write-02-now` `ar-lec-write-02-was` `ar-lec-write-02-now` · LEC-02
  - LEC-02 here: The good question everywhere, with the time it will take. The model moves to Settings. Gain: One press, and you go on listening. How it was: It says how long it has worked, not how long it will still take. The window covers the lecture.
- **Done** · `lec-write-03-was` `lec-write-03-now` · LEC-02
  - LEC-02 here: The good question everywhere, with the time it will take. The model moves to Settings. Gain: One press, and you go on listening. How it was: “Transcription complete (cues: 42)”.
- **The text** · `lec-write-04-was` `lec-write-04-now` `ar-lec-write-04-was` `ar-lec-write-04-now` · LEC-01
  - The sentences go with the film, and every word can be searched.
- **In the background** · `lec-write-05-now` `ar-lec-write-05-now`
  - A small card. You can go on listening or do something else, and stop it at any time.
- **Made smaller** · `lec-write-06-now` `ar-lec-write-06-now`
  - Only the number is left.
- **Doing it again** · `lec-write-07-was` `lec-write-07-now` `ar-lec-write-07-was` `ar-lec-write-07-now` · LEC-02
  - LEC-02 here: The good question everywhere, with the time it will take. The model moves to Settings. Gain: One press, and you go on listening. How it was: It does not say that the present text will be replaced.

### Tools of a lecture

- **Sections** · `lec-tool-01-was` `lec-tool-01-now` `ar-lec-tool-01-was` `ar-lec-tool-01-now` · LEC-06
  - They divide the text and the line under the film.
- **A new section** · `lec-tool-08-now` `ar-lec-tool-08-now`
  - Begins at the moment where the film stands.
- **The book it belongs to** · `lec-tool-02-now` `ar-lec-tool-02-now`
  - Notes of this lecture then also belong to the book.
- **Into a list** · `lec-tool-04-was` `lec-tool-04-now` `ar-lec-tool-04-was` `ar-lec-tool-04-now` · LEC-05
- **Into a pathway** · `lec-tool-05-now` `ar-lec-tool-05-now`
  - A lecture can be a step of a pathway.
- **Settings** · `lec-tool-06-now` `ar-lec-tool-06-now`
  - Opens the right page of the settings.
- **Removing a lecture** · `lec-tool-07-was` `lec-tool-07-now` `ar-lec-tool-07-was` `ar-lec-tool-07-now` · LEC-05
  - It asks: “Remove this lecture from the list? The file and your notes stay.” That is a very good question.
  - LEC-05 here: The one kind of window that the rest of BagLib has. Gain: One hand made it all. How it was: It comes in a grey window of the system, which cannot be photographed here.

### From YouTube

- **A list or a video** · `lec-you-01-now` `ar-lec-you-01-now`
  - Says what stays on YouTube and what is kept here.
- **A wrong address** · `lec-you-02-now` `ar-lec-you-02-now`
  - Says it at once, under the field.
- **It has found it** · `lec-you-04-now` `ar-lec-you-04-now`
  - Picture, name and number of videos before you add. For a very long list it says that YouTube gives only the first 200.
- **In the list** · `lec-you-05-now` `ar-lec-you-05-now` · LEC-08
  - LEC-08 here: Every name repeats “Essence of linear algebra”.
- **Its menu** · `lec-you-06-now` `ar-lec-you-06-now`
  - Looks for new videos when you ask for it.
- **A lecture from YouTube** · `lec-you-07-now` `ar-lec-you-07-now`
  - The same page: notes with their moments beside the film.
- **More** · `lec-you-08-now` `ar-lec-you-08-now`
  - Without what cannot work here, such as writing down the sound.
- **Without internet** · `lec-you-09-now` `ar-lec-you-09-now`
  - Says why, and that your notes and the text are still here. Very good.
- **A list cannot be looked up** · `lec-you-03-now` `ar-lec-you-03-now`
  - One sentence and “Try again”.

### The end, and faults

- **The end of a lecture** · `lec-end-01-was` `lec-end-01-now` `ar-lec-end-01-was` `ar-lec-end-01-now` · LEC-03
- **The next one plays** · `lec-end-02-now` `ar-lec-end-02-now`
  - By itself, if you want it.
- **Back in the list** · `lec-end-03-now` `ar-lec-end-03-now`
  - The list knows where you are.
- **A lecture you have heard** · `lec-state-06-was` `lec-state-06-now` `ar-lec-state-06-was` `ar-lec-state-06-now` · LEC-12
- **Only sound** · `lec-state-01-now` `ar-lec-state-01-now`
  - The sentence that is said now stands large in the middle. A good use of the free space.
- **A file is missing** · `lec-state-02-now` `ar-lec-state-02-now`
  - The card says so.
- **Opening it** · `lec-state-03-was` `lec-state-03-now` `ar-lec-state-03-was` `ar-lec-state-03-now` · LEC-07
- **A broken file in the list** · `lec-state-04-now` `ar-lec-state-04-now`
  - It looks like the others until you open it.
- **Opening it** · `lec-state-05-was` `lec-state-05-now` `ar-lec-state-05-was` `ar-lec-state-05-now` · LEC-07
  - LEC-07 here: One calm message in place of the film: what may have happened, “Find the file”, “Try again”, and that your notes are still here. Gain: You know what to do. How it was: “codec” is a word for experts, and the large play button does nothing.

### Sizes

- **Searching in a small window** · `lec-size-06-now` `ar-lec-size-06-now`
  - The magnifier opens the same search as in a wide window; the cross closes it.
- **A lecture in a small window** · `lec-size-01-was` `lec-size-01-now` `ar-lec-size-01-was` `ar-lec-size-01-now` · LEC-09
  - One column, in the right order.
- **The list in a small window** · `lec-size-02-now` `ar-lec-size-02-now`
  - Two cards beside each other.
- **A large screen** · `lec-size-03-now` `ar-lec-size-03-now`
  - The film grows, the column stays.
- **The list on a large screen** · `lec-size-04-now` `ar-lec-size-04-now`
  - The lines do not get longer than they should.

## Other pages

### Overview

- Overview · `Main`
