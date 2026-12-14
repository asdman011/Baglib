# Feature: Course Progress Import (Coursera & Future Platforms)

**Task:** `KEY-257` (Epic `KEY-225`) · **Future platforms:** `KEY-455` (Udemy, edX, Almentor)  
**Last updated:** 2026-11-24 · **Agent:** Antigravity (`gemini-4-hydrogen-medium`)

---

## 1. Context & Problem

BagLib's existing Coursera integration (`src/main/services/courses/coursera.ts`, `src/main/ipc/courses.ts`, `src/renderer/components/dashboard/OnlineCoursesPanel.tsx`) uses Coursera's **Enterprise / Organisation API** (`POST /oauth2/client_credentials/token` + `GET /ent/api/businesses.v1/{orgId}/enrollmentReports`), storing `key` and `secret` in Electron `safeStorage`.

That path only works for **Coursera for Business / Campus / Government** administrators. A personal learner has no organisation ID, app key, or secret, and Coursera offers no public OAuth API for a personal learner's own progress.

---

## 2. Research Findings (Verified vs. Unverified)

### 2(a). Coursera Personal Data Export ("Learner Data Report")

- **Verified (Coursera Help Center / Support):**
  - Personal learners can request a **Learner Data Report** from desktop web **Account Settings → Learner Data Report → Send Report**.
  - Coursera emails a download link (subject line typically `"Coursera Data Release - successful"`) to the registered email address.
  - The archive contains account profile details, course enrollments/history, completion status, grades/assessments, and certificates.
- **Unverified / Inferred:**
  - Exact archive filenames and column names inside Coursera's `.zip` export (e.g., whether progress percentages appear in a `course_progress.csv` / `enrollments.csv` / JSON file) could not be inspected because we do not have a personal Coursera account export.
  - **Design implication:** BagLib's file-import parser should accept `.json`, `.csv`, and `.zip` (or extracted `.csv`/`.json` files) with strict schema validation, supporting common Coursera export column/field variants (`course_name`/`name`, `course_slug`/`slug`, `progress`/`overall_progress`/`percent_complete`, `completed`/`is_completed`, `last_activity`/`updated_at`, `url`).

### 2(b). Signed-In In-App Window (`persist:coursera` Session Partition)

- **Verified (public Coursera web client documentation & open-source references):**
  - Coursera's web app (`https://www.coursera.org`) authenticates the user via the `CAUTH` session cookie.
  - Its frontend loads enrollment and progress JSON from internal endpoints such as:
    - `GET https://www.coursera.org/api/memberships.v1?q=me&includes=courseId,courses.v1&fields=courses.v1(name,slug,courseType),role,enrolledTimestamp`
    - `GET https://www.coursera.org/api/onDemandCourseProgresses.v1` / `guidedCourseSessionProgresses.v1` / GraphQL (`https://www.coursera.org/graphql-gateway` or `/graphqlBatch`)
- **REA / Live Inspection Status:**
  - `rea` (`list_browser_targets` on `http://127.0.0.1:9222`) returned `invalid_endpoint_response` (`Analysis could not complete. Run rea doctor, then try again.`), and no signed-in Coursera browser session or user credentials are available (entering passwords/codes is a hard gate).
  - Consequently, exact live JSON field shapes on `www.coursera.org` in 2026 are **unverified at runtime** and require testing by the user with their own account.
- **Design implication:**
  - Use an isolated Electron session partition (`persist:coursera`), completely separate from `defaultSession`.
  - BagLib **never** asks for, reads, or stores the user's password or MFA code. The user signs in directly inside Coursera's own login page.
  - Support **both**:
    1. Passive capture of matching `www.coursera.org` enrollment/progress JSON responses loaded while the user browses inside the `persist:coursera` window; and
    2. A user-triggered, rate-limited, read-only **"Sync progress"** action using `session.fromPartition('persist:coursera').fetch(...)` against `memberships.v1` + `onDemandCourseProgresses.v1`.
  - Provide a **"Sign out / Forget"** action that clears cookies, storage data, and auth cache for `persist:coursera`.

### 2(c). Coursera Terms of Use — Automated Access

- **Verified quote** from `https://www.coursera.org/about/terms` (Acceptable Use / Prohibited Uses):
  > *"Visit or use our Services for any form of content, data, or text scraping (including but not limited to screen scraping, web harvesting, or web data extracting) through manual, mechanical, or automated means including by the use of bots or other similar software."*
  > *"Use any content, data, or text in any form in the Services for text or data mining purposes, or develop or train any application, software, code, or data models including but not limited to generative artificial intelligence or other artificial intelligence..."*
- **Honest Risk Assessment:**
  - Coursera's Terms of Use prohibit automated "web harvesting" / "web data extracting" broadly, without an explicit carve-out for personal-account companion apps.
  - **Option (a) (Learner Data Report file import)** carries **minimal / zero ToS risk**: the user requests their own official privacy export from Coursera and imports it offline into BagLib.
  - **Option (b) (Signed-in `persist:coursera` window)** is a **ToS grey area** even when strictly read-only, user-triggered, rate-limited, and restricted to the user's own progress (no course video/material downloading, no AI training, no credential storage). BagLib should surface a clear, honest notice in the UI and offer Option (a) alongside Option (b).

---

## 3. Reusable Architecture (Coursera Now, KEY-455 Later)

- **Shared domain types (`src/shared/courses.ts`):**
  - Keep existing `CourseProgress` and `CourseSnapshot` compatible with `OnlineCoursesPanel` and existing `settings` storage (`courses.coursera.v1` — no new DB tables or fields).
  - Add an optional `provider?: CourseProviderId` (`'coursera' | 'udemy' | 'edx' | 'almentor'`) and `importMode?: 'file' | 'session' | 'organization'` metadata on `CourseSnapshot` (stored inside the existing JSON `settings` blob, no DB schema change).
- **Provider-agnostic parser & session adapter (`src/main/services/courses/`):**
  - `personal-export.ts`: Strict, bounded parser for exported `.json` and `.csv` (plus `.zip` central-directory/deflate extraction using Node's built-in `zlib`, no new npm dependency!) producing `CourseSnapshot`.
  - `coursera-personal.ts`: Parses Coursera web app JSON (`memberships.v1` + `onDemandCourseProgresses.v1` + GraphQL `onDemandCourseProgresses` / `learnerCourseProgress` shapes) and manages the rate-limited read-only fetch & passive response normalization.
  - `coursera.ts`: Existing Organisation API client preserved unchanged.
- **UI (`src/renderer/components/dashboard/OnlineCoursesPanel.tsx`):**
  - Default to **Personal learner** mode with two clear options:
    1. **Import export file** (Option a — Learner Data Report `.json`/`.csv`/`.zip`).
    2. **Sign in to Coursera** → **Sync progress** / **Sign out** (Option b — `persist:coursera` window).
  - Keep **Organisation API** accessible in a collapsible/secondary tab or toggle so existing enterprise users are unaffected.
  - Render imported courses in the exact same progress list in `OnlineCoursesPanel` (RTL/LTR, `ar`/`en` via `translations.ts`).

---

## 6. Coursera inside BagLib (KEY-461, 2026-11-25, Claude Code)

The user asked for the whole Coursera site inside BagLib, with BagLib's layout and tools around it.

- **Why not an iframe:** Coursera refuses to be framed. Removing its framing headers would mean getting around its own protection, so BagLib doesn't do that.
- **How it works:**
  - `src/main/services/courses/coursera-embed.ts` owns one sandboxed `WebContentsView` in the isolated `persist:coursera` session;
  - `src/renderer/components/courses/CourseraView.tsx` places it over a placeholder in the **Coursera** workspace view (navigation → Research → Coursera, the command palette, single-instance tab);
  - the live view draws above the DOM, so it is detached whenever the tab is hidden or a BagLib overlay (`role=dialog|menu|listbox|alertdialog`, `dialog[open]`) is open. A still image (`capturePage`) stays in its place meanwhile.
- **Browser-like on purpose** (`docs/legal/Legal and Licensing Risks.md` §4):
  - Coursera's pages are unchanged and no script or style is injected;
  - page text is read only when the user presses **Clip to note**, and only their own selection;
  - no video download, no AI on course content.
- **BagLib tools:**
  - back, forward, reload or stop, My learning, title and address;
  - **Clip to note** (a quote plus page link into the companion side note) and **Page link**;
  - the companion side note opens beside Coursera;
  - **Sync progress** (the existing read-only sync plus passive capture);
  - open in browser.
- **Reused from KEY-257:** the navigation and pop-up allow-list (Coursera and its sign-in providers; other links go to the system browser), the permission denials, the passive capture caps, and sign-out clearing the session (which now also closes the embedded view).
- **Pathways panel:**
  - "Open Coursera inside BagLib" replaces the separate sign-in window button (the window stays available through the API);
  - a "How do I import my progress?" box gives both ways in Arabic and English.
- **Verified:**
  - `tests/services/coursera-embed.test.ts`;
  - live `scripts/coursera-embed-live/run.mjs` (Arabic and English, off-screen, local Coursera stand-in), covering: bounds equal the placeholder, outside link → system browser (stubbed), clip with link, sync of 2 courses, overlay detach and reattach with a still image, Back, tab switch;
  - `scripts/key257-live/run.mjs` still passes.
- **Not verified:**
  - the real coursera.org with the user's account: sign-in providers, video playback, HTML fullscreen;
  - a window zoom other than 100%.

---

## 7. What is left in each course (KEY-257, 2026-11-29, Claude Code)

The user: "I want it to tell me what lecture or assignment I got left in the courses that I enrolled in."

- **Verified on the real site, signed out, status and shape only:** `onDemandCourseMaterials.v2` gives the full outline (modules, lessons, items with kind, time and lock). `memberships.v1` and `onDemandCoursesProgress.v1/{userId}~{courseId}` exist and answer 403 without a sign-in. **Superseded:** `onDemandCourseProgresses.v1`, used before, does not exist (Coursera answers an HTML page with status 200), so the earlier sync could never read progress.
- **Not verified:** the body of `onDemandCoursesProgress.v1` for a signed-in learner. `coursera-outline.ts` accepts a map or a list of items, with a state name or a completed flag. With no answer per item it says so and calls nothing unfinished.
- **Sync** stays user-triggered and read-only: memberships, then progress and outline for up to 20 unfinished enrolled courses, one request at a time with a pause. Courses only browsed are left out.
- **Shown** in Pathways, in a panel beside the Coursera page, and in an optional dashboard module: counts by kind, time left, the next items in course order, filters, and opening an item in BagLib's Coursera tab (Coursera addresses only).
- No Edge feature that tracks Coursera courses was found (web search, 2026-11-29), so the user's description was followed.

---

## 8. Sync from any tab, same-tab links, and notes (KEY-507, 2026-11-30, Claude Code)

**Verified** (Coursera's public `ondemand` web scripts and its public answers, signed out, 2026-11-30; read in the browser because REA needs a debug port that pane does not give):
- `memberships.v1?q=me` and `userNotes.v1` answer 403 `Not Authorized` to a request without a sign-in; an unknown finder answers 405 `Routing error`, so `q=courseWithContentSort` exists.
- The notes page (`/learn/{slug}/home/notes`) reads `UserNotesV1.courseWithContentSort(courseId, start, limit)`: `id userText createdAt updatedAt details`, with `paging`. `details.definition` holds `itemId itemName courseId languageCode noteStartTs noteEndTs captureTs` (milliseconds), `snapshotUrl` (the PNG the learner's page uploaded) and `transcriptText`.
- A note's link is `/learn/{slug}/lecture/{itemId}?t={seconds}`, opened with `target="_blank"`, as lectures are.
- Electron sends the session's cookies with `session.fetch` (local test).

**Hypothesis:** Coursera refuses the signed-in learner's data to requests that do not come from its own pages. It fits the report: Sync failed in Pathways with a sign-in error and worked in the Coursera tab, where the answers to the page's own requests had been captured.

**Built:** `coursera-worker.ts` makes the GET requests from a Coursera page nobody sees, apart from the tab (closed after a minute). `courseraNewWindow` opens what asks for a new window in the same tab; sign-in providers keep a window. `coursera-notes.ts` brings the learner's notes as BagLib notes, one each: link to the moment, snapshot at its own size, marked words, text. Synced again: a change on Coursera is brought; a change in BagLib stays, and Coursera's newer text is put under it; a note deleted in BagLib does not come back. `CourseNotes.tsx` shows the notes of one course or all, with BagLib notes that link to the course.

**Unanswered (needs the user's account):** the signed-in answers of `userNotes.v1`, whether `fields` is needed, and whether a snapshot address is readable without its page. Writing back to Coursera is not built.

**Terms (§2c):** only the learner's own notes and the words they marked, on their request, read-only and paced.

## 9. Certificates of courses (KEY-511, 2026-11-30)

**Verified** on the public catalogue without sign-in: `/api/courses.v1?ids=…&includes=s12nIds&fields=s12nIds,onDemandSpecializations.v1(name,courseIds)` gives the certificates of each course, their names and the order of their courses; a course can be in several, and two editions of one certificate share a name. `/api/onDemandSpecializationMemberships.v1?q=me` answers 403 without sign-in; **not seen** signed in. Read-only, as §8.
