# ADR-013: Practice attempts and question kinds

- **Status:** Accepted. Drafted by Claude Code and approved by the user as drafted on 2026-11-09. Migration 026.
- **Related:** ADR-006 (knowledge cards and SRS), ADR-007 (study planner), ADR-008 (version history), ADR-009 (pathways), `docs/features/feature - Study Workspace.md`.

## Context

- The Study workspace (Phase 1, item 3) needs to record each answer to a practice question, separately from the SRS schedule:
  - the result;
  - **how it was checked** (automatically, rated by the learner, or awaiting judgment);
  - the **mistake category** (for example a misunderstood definition, a wrong assumption, a calculation error);
  - the learner's **confidence**.
- What exists (migration 018):
  - `card_detail(front, back, source_kind, source_ref, source_label, language)` holds only front/back cards.
  - `srs_state` holds the schedule.
  - `srs_review_log` records SRS ratings, which are self-ratings of recall and not assessment evidence.
- Khan-style mastery levels and the separate progress measures need evidence that can be told apart: "answered correctly, checked automatically" versus "rated myself Good".
- Cards are editable, and ADR-008 keeps their history in `entity_version`, so an attempt must say which version of the question it answered.

## Options

| Option | For | Against |
|---|---|---|
| A. New `practice_attempt` table, plus two columns on `card_detail` for question kind and payload | Clear evidence model; indexed queries for weak areas and mastery; cards keep reusing tags, comments and SRS | One new table and two new columns: the user's approval gate |
| B. Extend `srs_review_log` with result, check method, mistake and confidence | No new table | Mixes recall self-ratings with assessment evidence; non-card questions can't be logged; changes the meaning of an existing table |
| C. Attempts as JSON in the settings store | No migration | Can't query weak areas or mastery efficiently; unbounded growth; avoids the approval gate rather than respecting it |

## Decision: Option A (approved 2026-11-09)

### New table `practice_attempt` (migration 026)

| Column | Type / constraints | Meaning |
|---|---|---|
| id | TEXT PRIMARY KEY | Generated id |
| knowledge_id | TEXT NULL | The card answered. A **soft reference with no foreign key**, so history survives deleting the card (as with ADR-007/009 soft references) |
| card_revision | INTEGER NULL | The `entity_version` revision of the card when answered (ADR-008) |
| question_kind | TEXT NOT NULL, CHECK in (`recall`, `choice`, `numeric`, `short`, `application`, `explain_back`) | The kind of question |
| answer_text | TEXT NOT NULL DEFAULT '' | The learner's answer as typed or chosen. Never normalized in place |
| result | TEXT NOT NULL, CHECK in (`correct`, `partial`, `incorrect`, `pending`) | The outcome; `pending` until judged |
| check_method | TEXT NOT NULL, CHECK in (`auto`, `self`, `judgment`) | Who decided the result; shown to the learner |
| mistake_category | TEXT NULL, CHECK in (`definition`, `assumption`, `calculation`, `recall`, `reading`, `method`, `other`) | Why it went wrong. Only when result is not `correct` |
| confidence | INTEGER NULL, CHECK between 1 and 4 | The learner's confidence before seeing the result |
| duration_ms | INTEGER NULL, CHECK ≥ 0 | Time taken |
| source_ref | TEXT NULL | The precise study target of the passage, for example `book:<id>@<sourceId>#p=12`. Validated, soft |
| context | TEXT NOT NULL DEFAULT 'practice', CHECK in (`practice`, `section_check`, `challenge`) | Where the answer happened (mastery rules depend on it) |
| created_at | TEXT NOT NULL | UTC ISO timestamp |

Indexes:
- `idx_practice_attempt_card(knowledge_id, created_at)`
- `idx_practice_attempt_time(created_at)`
- `idx_practice_attempt_source(source_ref)` as a partial index `WHERE source_ref IS NOT NULL`

### Two new columns on `card_detail`

| Column | Type / constraints | Meaning |
|---|---|---|
| question_kind | TEXT NOT NULL DEFAULT 'recall', same CHECK as above | Existing cards become `recall` and are unchanged |
| payload_json | TEXT NULL | Kind-specific data, validated and bounded: choices with the correct index, a numeric answer with tolerance and unit, or a model answer for `short`/`application` |

SQLite can add columns with defaults without rebuilding the table, so existing rows, indexes and history snapshots stay valid.

### Rules

- **Evidence is never inferred across kinds.** Mastery and the progress view count `check_method = auto`, or `judgment` once judged, as demonstrated evidence. `self` counts as self-rated and is shown separately. SRS ratings stay recall ratings.
- **Attempts are append-only.** Judging a `pending` attempt updates only its result and mistake category, once. No other edits, and attempts are never deleted except through a user-initiated "clear practice history" with confirmation.
- **No cascade from books or cards.** Deleting a card or a book keeps its attempts. The UI shows them with the saved label, or "deleted question".
- **No change to Works, Editions or Sources.** Attempts point at passages only through `source_ref`.
- **No canonical corpus mutation.** Quran, hadith and poetry text is never stored as an answer key that could be edited. Questions about corpus text cite it by reference.
- **Privacy.** Attempts are personal learning data. They're local only, unless the user later opts into a sync that includes them.

## Consequences

- Weak areas, mastery levels and the separate progress measures can be computed from indexed queries.
- One migration (026) and a data-dictionary update. Down migration: drop the table and the two columns. Rebuilding `card_detail` is acceptable for a down migration.
- The study assistant's question generation (a later phase) can write `card_detail` rows with a payload, but must leave them unpublished until the user accepts them.

## Approval (given 2026-11-09, as drafted)

1. The table and its columns as above (or changes to them).
2. The two `card_detail` columns.
3. The mistake categories and the four-step confidence scale, which appear in the UI in Arabic and English.
