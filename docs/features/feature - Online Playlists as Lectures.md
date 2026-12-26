# Online playlists as lectures

Status: plan, 2026-12-26. Not built. Jira: KEY-835.

## What the user asked for

- Paste a YouTube playlist, and it is viewed as a normal lecture series.
- Thumbnails and the rest are kept on the computer; the video is not. No downloading.
- Only the video is embedded, in the place of the lecture player. Never a whole YouTube page.
- The layout stays BagLib's, and the video is connected to the notes and everything else.
- Adding one's own video files already exists and does not change.

## What the user will see

1. **Adding:** "Add" in Lectures gets "From YouTube…". One field takes a playlist or a single video. BagLib shows the name, the number of videos and the first thumbnails; "Add" makes the series.
2. **All lectures:** the series stands with the others, with thumbnails, how much is heard, "continue", search, folding and dragging. A small mark says it plays online.
3. **One lecture:** the same page. The video is YouTube's player; the note line, the column of notes, the linked book, the lists and the next lecture are the same.
4. **Notes:** the moment is taken from the player at the first word, and pressing a moment moves the video there, as for a file.
5. **No internet:** the series, thumbnails, notes and progress open. In the place of the video: "This lecture needs the internet".

## What differs from a file, and why

| Part | Online lecture | Reason |
|---|---|---|
| Play, volume, full screen | YouTube's own buttons, inside the video | Its rules forbid covering or replacing any part of the player |
| Notes on the timeline | A thin line under the video, not over it | Same rule |
| Sentence over the video | Only under the video | Same rule |
| Picture note | Not offered; the note keeps a link to the moment | The app cannot read the picture of an embedded player, and YouTube's pages do not clearly allow it |
| Automatic transcript | Not offered; one's own SRT or VTT file can be loaded | It needs the sound file |
| Speed | Up to 2×, not 3× | What the player offers |
| Small window | Not offered by BagLib | The app cannot reach the video element |
| Length | Known once a video has been opened | It is not in the free information |
| Ads | Stay as YouTube shows them | Blocking them is forbidden |

## Tried on 2026-12-26

With YouTube's documented player in Electron, no key and no account:

- It listed a public playlist: 200 videos, which looks like its limit (the playlist may be longer).
- Titles, channel and thumbnail came from YouTube's public oEmbed address (two videos tried).
- Playing, reading the time and length, moving to a moment and changing the speed worked.
- The playlist's RSS feed gave only 13 entries, so it is not enough for a list.

Not tried: unlisted playlists, a playlist under 200, the packaged app, the modesty filter over this player.

## How others do it (web search, 2026-12-26)

Read from search results only, not opened one by one. Gemini was not signed in, so it was not asked.

- **TrackMyCourse** (browser extension, said to be open source): marks, a progress bar, watched time against the whole. No timed notes are mentioned. https://addons.mozilla.org/firefox/addon/trackmycourse/
- **YouTube Course Tracker** (browser extension): notes tied to moments. https://chromewebstore.google.com/detail/youtube-course-tracker/fjllleafhfaahnfamoaomfgjfpdfdpne
- **YouTube Study Hub** (Obsidian): a playlist becomes numbered lesson notes, with no key. https://community.obsidian.md/plugins/youtube-study-hub
- **Media Notes** (Obsidian): the player stays in place while the notes scroll, as BagLib's lecture page already does. https://community.obsidian.md/plugins/media-notes
- **What went wrong for others:** embedded players stopped with "Error 153" when the app did not say who it is, also in packaged desktop apps only (https://til.simonwillison.net/youtube/fixing-153-embed). An app that reads YouTube through undocumented ways warns that it breaks when YouTube changes (https://community.obsidian.md/plugins/ytfree). The player gives at most 200 videos of a longer list, reported by others too, but not in YouTube's documentation.
- **What fits BagLib:** progress over the whole series, notes tied to moments, numbered lessons, only the documented player, and a check of the packaged app. BagLib adds Arabic and English, linked books, and one place for all notes.

## How to build it

1. **Data:** a new migration with a table for online lectures: work, provider, video id, channel, thumbnail, available, last checked. An online lecture is still a Work of type lecture, so notes, lists, progress and series need no change of their own. `LectureLibrary.list()` reads only works with a file today and needs the second kind.
2. **Everything that expects a file** must know the second kind: `study-navigation.ts`, `WorkspaceContext.tsx` (opening), `cover-backfill.ts`, `media-cover.ts`, `LectureHome.tsx` (`readLength`), relink, `study-assistant.ts`, exports and the backup.
3. **One small player interface** (time, length, speed, paused, play, pause, seek, events) with two sides: the present video element, and YouTube's player. `LecturePage`, `LectureNoteLine` and `LecturesView` use the video element directly today. This is the largest part, and it must not change file lectures.
4. **Adding a playlist:** read the ids with the player, then titles and thumbnails a few at a time. Thumbnails are saved with the covers.
5. **Refreshing:** by hand, and when a series is opened after 30 days (YouTube's limit for keeping information from its API; followed here to be safe). New videos go to the end. A removed video stays with its notes and is marked "no longer on YouTube".
6. **Faults in plain words:** private or empty playlist, video removed, owner does not allow embedding (with "Open in the browser"), no internet.
7. **Identity:** in the installed app BagLib sends YouTube's own address as the page that asks (`content-shield.service.ts`). YouTube asks an app to send its own id instead. Correct it for all BagLib's YouTube players, and test the feed, the editor and the feature videos again.
8. **Rules:** nothing on top of the player, at least 200×200 pixels, it stops when it is not visible, no ad blocker on it, a link to YouTube's terms where a playlist is added, and a line in the privacy text. Update `docs/legal/Legal and Licensing Risks.md`.

## To check while building

- **Modesty filter:** it already acts on embedded players (KEY-638). It is the user's own filter, but YouTube's rules do not allow covering the player. A lawyer's question before selling BagLib; behaviour stays as it is until then.
- **Private playlists** need a Google sign-in: not in the first version.
- **Over 200 videos:** say so plainly. Going further needs a YouTube key.

## Steps

1. The player interface, with file lectures unchanged (their live checks must pass first).
2. Data and adding a playlist.
3. The online lecture on the lecture page, with notes and progress.
4. The list, refreshing, faults and no internet.
5. Identity, terms and legal notes; both languages, light and dark, wide and narrow, and the packaged app.

## Sources

- https://developers.google.com/youtube/terms/required-minimum-functionality
- https://developers.google.com/youtube/terms/developer-policies (partly read through a summary; read in full before building)
- https://developers.google.com/youtube/iframe_api_reference
