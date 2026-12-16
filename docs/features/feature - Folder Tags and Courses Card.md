# Folder names as tags (KEY-694) and the Courses card on Today (KEY-695)

Plan written 2026-12-16 by Claude Code.
- Research: Gemini 4 Neon (High) with Google Search on. Its full answer is kept locally in the session scratchpad.
- Claude spot-checked the key sources:
  - Paperless-ngx `PAPERLESS_CONSUMER_SUBDIRS_AS_TAGS`, in its docs source on GitHub;
  - the README of obsidian-folder-to-tag.
- Both are for version one (user, 2026-12-16).

## 1. Folder names as tags (KEY-694)

### What others do (sourced)
- **Paperless-ngx** (GPL-3.0): `PAPERLESS_CONSUMER_SUBDIRS_AS_TAGS` adds every subfolder name as a flat tag. `<dir>/foo/bar/file.pdf` gets "foo" and "bar". Missing tags are created. Ignore patterns cover unwanted folders.
  https://github.com/paperless-ngx/paperless-ngx/blob/dev/docs/configuration.md (verified)
- **obsidian-folder-to-tag** (MIT): folder → frontmatter tags, with a configurable depth. It keeps the other tags.
  https://github.com/merijnvervoorn/obsidian-folder-to-tag (verified)
- **obsidian-folder-autotag** adds tags only and never removes them. It de-duplicates against tags already there.
  https://github.com/coreyx/obsidian-folder-autotag (from Gemini, not opened)
- **Lightroom "Search and Replace" plugin, path to keywords:** the user picks the starting depth, which skips drive and root folders, and sees a preview of the keywords before applying.
  https://www.lightroomqueen.com/community/threads/folder-name-to-keywords-a-plugin-for-this.42156/ (from Gemini)
- **zotero-folder-import** (MIT) shows a review before importing: counts and the collections it will create.
  https://github.com/howtoexitvim/zotero-folder-import (from Gemini)
- **Plex** ignores a fixed list of noisy folder names, plus a `.plexignore` file.
  https://support.plex.tv/articles/201381883-special-keyword-file-folder-exclusion/ (from Gemini)
- **Known failures:**
  - generic folder names and deep trees clutter the tag list (Calibre users remove such tags afterwards);
  - no tool was found that remembers tags the user deleted by hand (Gemini: NO SOURCE FOUND).

### What fits BagLib
- **Flat tags**, as the user asked: every folder from the chosen folder down to the file's folder. The tables already exist (`tag` with an `origin` column, `work_tag`). Use origin `folder`. No database change.
- **Tags go on the Work**, following Work → Edition → Source.
- **Reuse an existing tag** when the names match after trimming and Arabic normalisation. Keep the first spelling.
- **Add only, never remove.** Tags go only on items newly imported in this run. A file already in the library is skipped by the existing duplicate check, so a tag the user removed by hand is never added back. That answers the "deleted by hand" gap with no extra bookkeeping.
- **Skip:**
  - drive roots, and system folders (Users, Desktop, Downloads, Documents, OneDrive, and their Arabic Windows names);
  - hidden folders (starting with `.` or `$`);
  - "New folder" / "مجلد جديد" and its numbered copies.
- **Unverified idea, adopted:** the import screen shows "Add folder names as tags", on by default, with a short preview of the tags it will add. This follows Lightroom's and Zotero's preview step.
- Only supported items are tagged (the importer already rejects code and unsupported files).
- Arabic: names are shown with `dir="auto"`. There are no path separators in tag names, because the tags are flat.

## 2. Courses card on Today (KEY-695)

### What others do
- **Khan Academy Learner Home:** the item most worth doing next comes first; Active and Past are separate; mastery counts more than clicks.
  https://support.khanacademy.org/hc/en-us/articles/360030629852 (from Gemini)
- **Moodle Course overview:** defaults to "In progress" and sorts by last accessed. Starred and "Removed from view" states.
  https://docs.moodle.org/en/Course_overview_block
  Complaint: courses past their end date stick in "In progress".
- **Coursera:** In-progress courses are kept apart from completed ones. In self-paced courses, deadlines are soft and reset without penalty.
  https://www.coursera.support/s/article/learner-000001570
  Complaint: finished courses stuck as in progress.
- **RemNote:** priorities (Currently studying, Paused) let a course pause without losing its history.
  https://www.remnote.com/feature/folder-priorities
- **Expert warnings:**
  - streaks and guilt messages lead to dropout (self-determination theory);
  - progress bars that count only clicks are hollow;
  - about 3–5 cards at most before users stop reading;
  - empty states: one calm call to action on first use, and a calm "all caught up" with no button.
  Sources: https://uxdesign.cc/3-reframing-streaks-on-duolingo-5-ideas-for-a-more-healthy-and-flexible-approach-to-language-8fd89545771e and https://uxpilot.ai/blogs/dashboard-design-principles (from Gemini; partly opinion, treated as design ideas).

### What fits BagLib (all existing data, no database change)
- **Three sources of courses:**
  - Coursera: the courses snapshot, `CoursesLeft.tsx` / `useCourseSnapshot`, with the items left per course;
  - lecture series: the next unfinished lecture and the share watched;
  - pathways, the user's own offline courses for college or self study: the next step not done, and steps done out of the total.
- **One row per course in progress:**
  - its name;
  - its kind (an icon);
  - the next lecture, reading or assignment;
  - a slim progress bar with "done of total";
  - the end date when a pace is set (KEY-528).
- **Clicking a row** opens the course where the user stopped: the Coursera item, the lecture at its saved position, or the pathway step.
- **Order:** most recently active first. Show at most 4 rows, then a "Show all" link to the courses screen.
- **Hidden:**
  - finished courses;
  - courses with no activity for 60 days, which go under "Show all" so they don't pile up.
- **Calm by design:**
  - no streaks and no overdue red;
  - a passed pace date says "behind pace" in the muted tone;
  - this follows the 13 Dec design rule: a quiet card with one standout element, the first row's "Continue" button.
- **Empty state:** one line and one button, "Add a course or lecture series".
- Arabic RTL: logical properties; the progress bar fills from the start side.

## Risks
- Folder tags on huge trees: one transaction per import batch, and the tag lookup is cached per run.
- Course data comes from three services, so the card loads each one on its own. One that fails hides its rows and doesn't break the card.
- Today stays card-only (KEY-646). The Courses card is a card like the others, not a secondary section.

## Jira
- KEY-694 and KEY-695: To Do → given to Antigravity on 2026-12-16.
- Rights: none needed. No code is copied, and the GPL and AGPL projects were studied for behaviour only.
