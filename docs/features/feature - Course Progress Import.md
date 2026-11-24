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
