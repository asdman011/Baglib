# Baglib — Unified Data Dictionary

## Practice evidence - ADR-013 / migration 026 (2026-11-09)

`card_detail.question_kind` is NOT NULL, defaults to `recall`, and is checked against `recall`, `choice`, `numeric`, `short`, `application`, `explain_back`. Nullable `payload_json` holds validated choices (2-12 options, correct zero-based index), numeric answer/absolute tolerance/unit, or a personal model answer. Front/back and canonical names remain exact. Numeric checking accepts Arabic/Persian digits in the submitted answer without rewriting stored text. Payloads are bounded in the main process; corpus cards remain verbatim recall cards.

`practice_attempt` stores `id` (TEXT PK), nullable `knowledge_id` and `card_revision`, `question_kind` (the same six-value CHECK), exact `answer_text` (NOT NULL, default empty), `result` (correct/partial/incorrect/pending), `check_method` (auto/self/judgment), nullable `mistake_category` (definition/assumption/calculation/recall/reading/method/other), nullable `confidence` (INTEGER, 1-4), nullable `duration_ms` (INTEGER, nonnegative), nullable `source_ref`, `context` (practice/section_check/challenge; default practice), and UTC ISO `created_at`. All enums are CHECK constrained; the main process additionally enforces integer bounds and result/mistake consistency. Its three indexes are `(knowledge_id, created_at)`, `(created_at)`, and the partial `(source_ref) WHERE source_ref IS NOT NULL`.

The card id and passage are soft references, with no foreign keys or cascading deletion. Trashing/erasing a card or deleting a Work retains attempts. The UI shows "deleted question" when the question is gone. Only explicitly confirmed Clear practice history deletes attempts. Pending judgment may update only result and mistake category, once; other attempts are immutable. Automatic outcomes are recomputed in main from the current validated card payload. Self-ratings remain distinct from assessment evidence and from SRS scheduling.

The answer is pinned to the current `entity_version` revision, checked atomically when recorded. Legacy cards with no existing version store NULL rather than inventing a revision; new saves and edits receive real revisions. Card creation/edit uses the existing knowledge history transaction. Restoring pre-026 snapshots supplies recall/null defaults; restoring newer snapshots restores kind/payload in place without resetting SRS or changing attempts. No additional history table or field is introduced. New book references use `bookStudyTarget()` / KEY-279 `book:<work>@<source>#p=N`; invalid or coarse legacy references are retained on cards but omitted from new attempt evidence rather than guessed. Attempt listing supports exact card/source filtering and pages of 100. Personal evidence stays local.

No changes to Work → Edition → Source, corpus storage, relationships or dependencies. See [ADR-013](../adr/ADR-013-practice-attempts.md).

## Wave4a persistence extension — 2026-11-02

Approved ADR008/migration021 adds knowledge-owned study_note_detail (title, exact content, aliases_json) and reading_reflection_detail (entry_date, mood, optional difficulty/rating 1–5, review, recommendations, lessons). Both share knowledge_id with knowledge and inherit its tags, comments, collections and deleted-book preservation. No study_document store exists. knowledge.deleted_at is recoverable trash; annotations is a projection removed on trash and rebuilt on restore.

entity_version records entity_type/id, monotonic revision, snapshot_hash, action/actor, batch_id, optional restored_from_revision, schema_version and created_at. Unique entity/type/revision, entity/time, blob and batch indexes support bounded history pages. history_blob stores SHA256-keyed exact JSON, UTF8 byte_length and creation time. Full snapshots include knowledge/details, reader projection (including PDF review anchors/replies), tags/collections with IDs/names, comments, source title and retained raw legacy note JSON. No source FK cascades into history. event_log stays unused; this explicitly supersedes the historical ADR001 reference whose document was not found.

reading_session retains existing fields/indexes but work_id becomes nullable SET NULL; original_work_id and former_work_title preserve identity on Work deletion. Migration019's preservation trigger is extended for sessions. New knowledge detail tables have no independent Work FK. The first newly observed transition to completed is recorded in existing app_settings key reading.log.completed:<workId>; no retrospective completion date is inferred. Session and page-dwell totals remain separate.

question_detail gains status (open/answered/dismissed), answered_at, source_ref and capture_hash. A partial unique source_ref/capture_hash index applies only when both are non-null. There is no occurrence table. Capture is opt-in via knowledge.questions.enabled. It does not normalize stored content, inspect canonical corpora or schedule cards.

Legacy study.note.v1:<id> values remain for at least one release. Successful conversion markers use study.note.converted:<id>; bounded error descriptions/keys are in study.note.conversion-report. Invalid/conflicting records remain untouched; valid missing Work links become null. The unified knowledge reader supplies recent notes rather than stale retained JSON. Ordinary snapshots retain history until explicit erasure; erase removes versions and unreferenced blobs, legacy copies, owned captures and drafts, with separate explicit consent to delete all managed local library backups. External/cloud/independent copies remain outside that guarantee.

Pre-migration recovery uses verified plain database copies in data/migration-backups, not the ZIP snapshot service. Exclusive locking and a successful WAL checkpoint precede the copy; streaming hashes and integrity_check verify it. Backups are protected from automatic pruning. Failure exits before the first application window with a localized native error. See [Wave4a implementation and verification](../features/Wave4a%20History%20and%20Reading%20Log.md).

## PDF workstation persistence extension — 2026-10-26

No database migration or new canonical entity is introduced. PDF files still belong to **Work → Edition → Source → file_source_detail**. Safe Save updates the exact source's `file_hash`, `file_size_bytes`, `last_verified_at` and invalidates its work's existing FTS rows. New edition saves and cloud pulls use the existing edition/source repository path; they do not create translated duplicate titles.

Existing `annotations.note_content` stores plain review text; `location_cfi_or_page` holds a versioned JSON anchor with marker `baglib-pdf-review-v1`, exact `sourceId`, `sourceHash`, page/rectangle, author display name, kind/status, local reply thread and optional normalized ink strokes. These are private user annotations, not canonical corpus edits. Old source hashes remain read-only; display names are not verified identities.

Existing `app_settings` keys: `pdf-editor.engine.v1` stores local executable/model locations; `private.pdf-cloud.v1:<google|microsoft>` stores OS-encrypted client configuration/tokens; `private.pdf-cloud.links.v1` holds explicit opt-in sync mappings and revision/hash baselines; `private.pdf-audit.key.v1`, `private.pdf-audit.head.v1`, `private.pdf-audit.records.v1` support a keyed local signature audit. Generic renderer settings get/set/delete/get-all reject the `private.` namespace. Tokens, certificate passwords and private-key bytes are never returned by workstation status APIs; no certificate password is persisted. Temporary owner-scoped jobs/assets are outside canonical data and cleaned when sessions/window owners close. Runtime provisioning details and limitations: [PDF workstation setup](../engineering/pdf-workstation-setup.md).

This document defines the comprehensive data models, schemas, entities, fields, data types, constraints, and relationships across all persistent stores in Baglib:
1. **Core Personal Library Database** (`baglib.db`)
2. **Quran Corpus & Metadata SQLite Packs** (`surah-info-ar.db`, `topics-ar.db`, `ayah-themes-ar.db`, QPC Hafs/Warsh, Tafsir, Recitation Timings, Morphology)
3. **Prophetic Sunnah Corpus Store** (`userData/sunnah/` & `catalog.json`)

---

## 1. Core Personal Library Database (`baglib.db`)

Managed via SQLite with automated schema migrations (`src/main/database/migrator.ts`, migrations 1–21). Adheres to the canonical **Work → Edition → Source** domain model.

```mermaid
erDiagram
    WORK ||--o{ EDITION : has
    EDITION ||--o{ SOURCE : provides
    SOURCE ||--o| FILE_SOURCE_DETAIL : describes
    SOURCE ||--o| PHYSICAL_SOURCE_DETAIL : describes
    WORK ||--o{ WORK_AUTHOR : links
    AUTHOR ||--o{ WORK_AUTHOR : linked
    WORK ||--o{ WORK_CATEGORY : links
    CATEGORY ||--o{ WORK_CATEGORY : linked
    WORK ||--o{ WORK_TAG : links
    TAG ||--o{ WORK_TAG : linked
    WORK ||--o{ LENDING_RECORD : tracks
    WORK ||--o{ ANNOTATION : contains
```

### 1.1 `work`
The canonical intellectual creation (independent of physical or digital manifestation).

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | TEXT | PRIMARY KEY | Unique UUID or prefix identifier (e.g. `work-...`) |
| `title` | TEXT | NOT NULL | Canonical work title |
| `author` | TEXT | NULL | Canonical author name string (for quick indexing/lookup) |
| `description` | TEXT | NULL | Summary, abstract, or synopsis |
| `author_bio` | TEXT | NULL | Biographical sketch of author |
| `work_type_id` | TEXT | NULL | Classification ID (`wt-book`, `wt-research-paper`, `wt-manuscript`, etc.) |
| `primary_category_id` | TEXT | NULL | Foreign key referencing primary `category.id` |
| `metadata_json` | TEXT | NULL | Extensible JSON object storing volume metadata, DOI, journal, and specific diagnostics (see 1.1.1) |
| `created_at` | TEXT | NOT NULL | ISO-8601 creation timestamp |
| `updated_at` | TEXT | NOT NULL | ISO-8601 last update timestamp |
| `deleted_at` | TEXT | NULL | Soft-deletion ISO-8601 timestamp for Trash Bin and restore workflow (Migration 016) |

#### 1.1.1 `work.metadata_json` Schema
```json
{
  "seriesTitle": "تاريخ الرسل والملوك",
  "volumeNumber": "١",
  "totalVolumes": 10,
  "doi": "10.1000/182",
  "journal": "Journal of Islamic Studies",
  "issue": "4",
  "pages": "120-145"
}
```

### 1.2 `edition`
A specific publication, printing, or release of a work.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | TEXT | PRIMARY KEY | Unique UUID identifier (e.g. `ed-...`) |
| `work_id` | TEXT | NOT NULL, FK(`work.id`) | Parent work reference |
| `isbn` | TEXT | NULL | Validated ISBN-10 or ISBN-13 identifier |
| `publisher` | TEXT | NULL | Publishing house or entity |
| `publication_year` | INTEGER | NULL | Four-digit calendar publication year |
| `edition_label` | TEXT | NULL | Edition label (e.g., "الطبعة الثانية", "2nd Edition") |
| `pages_count` | INTEGER | NULL | Total page count |
| `language` | TEXT | NULL | Primary language (e.g., "العربية", "English") |
| `format` | TEXT | NULL | Digital format or binding (`PDF`, `EPUB`, `Hardcover`) |
| `cover_url` | TEXT | NULL | Cover image URL or local asset path |
| `created_at` | TEXT | NOT NULL | ISO-8601 timestamp |

### 1.3 `source`
A specific accessible copy or manifestation (either a file on disk or a physical book).

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | TEXT | PRIMARY KEY | Unique UUID identifier |
| `edition_id` | TEXT | NOT NULL, FK(`edition.id`) | Associated edition |
| `source_type` | TEXT | NOT NULL | Either `'digital'` or `'physical'` |
| `status` | TEXT | NOT NULL | Availability status (`'available'`, `'lent'`, `'missing'`) |
| `added_at` | TEXT | NOT NULL | ISO-8601 acquisition timestamp |

### 1.4 `file_source_detail`
Stores filesystem and storage integrity metadata for digital files.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `source_id` | TEXT | PRIMARY KEY, FK(`source.id`) | 1-to-1 link with digital `source` |
| `file_path` | TEXT | NULL | Absolute filesystem path to a digital book or lecture media file |
| `file_hash` | TEXT | NULL | SHA-256 (64 chars) or verified LibGen MD5 (32 chars) |
| `file_format` | TEXT | NULL permitted | Digital format including existing book formats and approved lecture media (`mp4`, `m4v`, `mov`, `mkv`, `webm`, `mp3`, `m4a`, `ogg`, `opus`, `wav`), see ADR-014 |
| `file_size_bytes` | INTEGER | NULL | Physical file size in bytes |
| `storage_state` | TEXT | DEFAULT 'available' | Health status: `'available'`, `'missing'`, `'unmounted'`, `'corrupted'`, `'duplicate'` |
| `last_verified_at`| TEXT | NULL | ISO-8601 timestamp of last storage health check |
| `is_managed` | INTEGER | DEFAULT 0 | 1 if managed inside Baglib internal library store; 0 if linked externally |

### 1.4a `online_source_detail` (Migration 044, KEY-835)
What a lecture that plays from YouTube has in the place of `file_source_detail`. Its `source` is digital; it has no file, and the video is never kept.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `source_id` | TEXT | PRIMARY KEY, FK(`source.id`) ON DELETE CASCADE | 1-to-1 link with digital `source` |
| `provider` | TEXT | NOT NULL | `'YouTube'` |
| `external_id` | TEXT | NOT NULL | The video's id at the provider |
| `title` | TEXT | NOT NULL | The name the provider gave last. When `work.title` differs, the user chose their own and it is not replaced |
| `channel` | TEXT | NULL | The channel's name |
| `thumbnail_path` | TEXT | NULL | The picture kept last, among the covers. When the work's cover differs, the user chose their own |
| `state` | TEXT | NOT NULL, CHECK | `'available'`, `'gone'` (no longer there) or `'blocked'` (plays only at the provider) |
| `checked_at` | TEXT | NOT NULL | ISO-8601 time of the last look; name and picture are asked again after 30 days |

Index `idx_online_source_external(provider, external_id)`: one video is one lecture.

### 1.5 `physical_source_detail`
Stores location and condition metadata for physical library copies.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `source_id` | TEXT | PRIMARY KEY, FK(`source.id`) | 1-to-1 link with physical `source` |
| `room` | TEXT | NULL | Physical room (e.g., "المكتب", "Study Room") |
| `shelf` | TEXT | NULL | Shelf, by any name the reader uses |
| `shelf_number` | INTEGER | NULL | Number of the book on that shelf, 1 to 99999 (migration 046, KEY-861) |
| `bookcase`, `shelf_section` | TEXT | NULL | Not used since migration 046: joined to `shelf` ("bookcase - shelf - section") |
| `condition` | TEXT | NULL | Physical condition (`'new'`, `'good'`, `'fair'`, `'poor'`) |
| `purchase_date` | TEXT | NULL | ISO-8601 purchase date string |
| `price` | REAL | NULL | Purchase price in local currency |

`shelf_place_before` (migration 046) keeps the `bookcase`, `shelf` and `shelf_section` a copy had before they were joined, by `source_id`. Nothing reads it but the way back of the migration. The place of a book is no longer written in `work.metadata_json`.

### 1.6 `author` & `work_author`
Relational author registry and many-to-many link table.

| Table | Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- | :--- |
| `author` | `id` | TEXT | PRIMARY KEY | Unique author UUID |
| `author` | `name` | TEXT | NOT NULL | Author full name |
| `author` | `bio` | TEXT | NULL | Biographical notes |
| `work_author` | `work_id` | TEXT | FK(`work.id`) | Linked work |
| `work_author` | `author_id`| TEXT | FK(`author.id`) | Linked author |
| `work_author` | `role` | TEXT | DEFAULT 'author' | Contributor role (`'author'`, `'translator'`, `'editor'`, `'illustrator'`) |

### 1.7 `category` & `work_category`
Hierarchical topic and subject classification tree.

| Table | Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- | :--- |
| `category` | `id` | TEXT | PRIMARY KEY | Category code or UUID |
| `category` | `parent_id` | TEXT | NULL, FK(`category.id`) | Parent category for nesting |
| `category` | `name_ar` | TEXT | NOT NULL | Arabic category label |
| `category` | `name_en` | TEXT | NOT NULL | English category label |
| `work_category` | `work_id` | TEXT | FK(`work.id`) | Linked work |
| `work_category` | `category_id` | TEXT | FK(`category.id`) | Linked category |

### 1.8 `tag` & `work_tag`
Flexible tagging system for personal curation.

| Table | Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- | :--- |
| `tag` | `id` | TEXT | PRIMARY KEY | Unique tag identifier |
| `tag` | `name` | TEXT | NOT NULL, UNIQUE | Normalized tag text (e.g. `#تاريخ`, `#PDF`) |
| `work_tag` | `work_id` | TEXT | FK(`work.id`) | Linked work |
| `work_tag` | `tag_id` | TEXT | FK(`tag.id`) | Linked tag |

### 1.9 `lending_record`
Tracks physical book circulation, borrower details, due dates, and return condition.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | TEXT | PRIMARY KEY | Loan UUID |
| `work_id` | TEXT | NOT NULL, FK(`work.id`) | Lent book reference |
| `borrower_name` | TEXT | NOT NULL | Full name of borrower |
| `borrower_contact`| TEXT | NULL | Phone or email address |
| `borrowed_at` | TEXT | NOT NULL | ISO-8601 date of loan |
| `due_date` | TEXT | NULL | ISO-8601 expected return date |
| `returned_at` | TEXT | NULL | ISO-8601 actual return date (null if active) |
| `condition_out` | TEXT | NULL | Condition when lent |
| `condition_in` | TEXT | NULL | Condition upon return |
| `notes` | TEXT | NULL | Additional circulation notes |

### 1.10 `annotation`
Reader bookmarks, highlights, and annotations.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | TEXT | PRIMARY KEY | Annotation UUID |
| `work_id` | TEXT | NOT NULL, FK(`work.id`) | Target book |
| `page_number` | INTEGER | NOT NULL | Page number inside document |
| `type` | TEXT | NOT NULL | `'bookmark'`, `'highlight'`, or `'note'` |
| `color` | TEXT | NULL | Hex highlight color code |
| `selected_text` | TEXT | NULL | Highlighted quotation |
| `note_text` | TEXT | NULL | User's written thoughts or comments |
| `anchor_json` | TEXT | NULL | DOM / CFI / coordinates anchor specification |
| `created_at` | TEXT | NOT NULL | ISO-8601 creation timestamp |
| `updated_at` | TEXT | NOT NULL | ISO-8601 update timestamp |

### 1.11 `app_settings`
System-wide configuration, view preferences, Khatmah reading plans and private study documents.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `key` | TEXT | PRIMARY KEY | Setting key (e.g., `view_preferences`, `quran.khatmah.v1`, `provider_settings`) |
| `value` | TEXT | NOT NULL | Stored string or serialized JSON configuration object |
| `updated_at` | TEXT | NOT NULL | ISO-8601 last modified timestamp |

Private study notes use `study.note.v1:<id>` keys with JSON `{id, title, content, aliases, tags, workId?, createdAt, updatedAt}`. Links and backlinks are derived from note content; Quran/Sunnah references do not create library works or mutate source corpora. Book-attached captures also retain their existing `knowledge`/`note_detail` record. Drafts use `dashboard.scratchpad.draft.v1` and `study.capture.draft.v1`. See [Linked Study Notes and Dashboard](../features/feature%20-%20Linked%20Study%20Notes%20and%20Dashboard.md). These are existing settings values, not added SQL columns or relations.

### 1.12 `book_content_fts` (Virtual FTS5 Table)
SQLite FTS5 full-text search index for indexed ebook contents.

| Column | Type | Description |
| :--- | :--- | :--- |
| `book_id` | UNINDEXED | Reference to parent `work.id` |
| `page_number` | UNINDEXED | Document page number |
| `location_cfi_or_page` | UNINDEXED | Page or EPUB CFI locator |
| `chapter_title` | TEXT | Optional chapter title |
| `content` | TEXT | Canonical extracted plain-text page content for full-text queries |
| `normalized_content` | TEXT | Folded Arabic/multilingual search copy (`foldForSearch`) |

### 1.12a `book_text_status` (Migration 042, KEY-582)
Per-book searchable text status table keyed by `work_id` (matching `book_content_fts.book_id` and `BookIndexer`, preserving **Work → Edition → Source**). Filled by `BookIndexer`, direct PDF text extraction (`system:extract-pdf-text`), non-PDF indexing (`search:index-book-content`), and OCR page updates (`ocrPage:*` / `search:reindex-page-content` / `ocr:recognize-document`). No bilingual columns.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `work_id` | TEXT | PRIMARY KEY, FK(`work.id`) ON DELETE CASCADE | Reference to parent `work.id` |
| `status` | TEXT | NOT NULL, CHECK(`status IN ('searchable', 'partial', 'needs_ocr', 'corrupt_text', 'encrypted', 'unreadable', 'not_indexed')`) | Searchable text classification |
| `pages_with_text` | INTEGER | NOT NULL, DEFAULT 0, CHECK(`>= 0`) | Count of pages with readable native or OCR text |
| `page_count` | INTEGER | NOT NULL, DEFAULT 0, CHECK(`>= 0`) | Total pages observed in the document |
| `file_fingerprint` | TEXT | NOT NULL, DEFAULT `''` | Versioned fingerprint (`size`, `mtime`, optional `file_hash`, path) used to detect file changes |
| `checked_at` | TEXT | NOT NULL | UTC ISO-8601 timestamp of the last check |

Index: `idx_book_text_status_status` on `(status)`.

### 1.13 `poetry_narration` (Migration 017)
User-provided human voice narrations (recordings, local audio files, and online providers) for Ashaar corpus poems. Computer-generated speech is never stored here. Audio bytes live under `userData/poetry-narrations/` with strict UUID-based managed filenames; online narrations store validated provider URLs.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | TEXT | PRIMARY KEY | Unique UUID identifier |
| `poem_id` | INTEGER | NOT NULL, CHECK(`poem_id > 0`) | Stable identifier referencing poem in read-only partition |
| `kind` | TEXT | NOT NULL, CHECK(`kind IN ('recording', 'file', 'online')`) | Narration source type |
| `provider` | TEXT | NOT NULL, CHECK(`provider IN ('local', 'youtube', 'soundcloud', 'vimeo', 'url')`) | Audio provider or platform |
| `label` | TEXT | NULL | Optional reciter name or user description (max 200 chars) |
| `file_name` | TEXT | NULL | Managed filename under `userData/poetry-narrations/` for local files/recordings |
| `url` | TEXT | NULL | Validated external player/media URL for online narrations |
| `mime_type` | TEXT | NULL | Detected audio container MIME type (e.g. `audio/webm`, `audio/mpeg`) |
| `duration_seconds` | REAL | NULL | Recorded audio duration in seconds |
| `created_at` | TEXT | NOT NULL | ISO-8601 creation timestamp |

---

## 2. Quran Corpus & Metadata SQLite Databases

Isolated in immutable SQLite databases under `.baglib-data/` and `repos/Quran/`. These databases are verified against the King Fahd Complex (KFGQPC) text and the Quran Universal Library (QUL) datasets.

### 2.1 Surah Information Database (`surah-info-ar.db` & `surah-info-en.db`)
Stores comprehensive surah introductions, historical context, themes, and executive summaries (114 rows).

- **Table: `surah_infos`**

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `surah_number` | INTEGER | NOT NULL | Surah index (1 to 114) |
| `surah_name` | TEXT | NOT NULL | Surah name (`الفاتحة`, `البقرة`, etc.) |
| `text` | TEXT | NOT NULL | Comprehensive HTML rich-text introduction and analysis |
| `short_text` | TEXT | NOT NULL | Concise executive summary |

### 2.2 Quran Thematic Classification Database (`topics-ar.db` & `topics.db`)
Hierarchical ontology mapping Quranic subjects, prophets, concepts, and moral injunctions (2,512 topics).

- **Table: `topics`**

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `topic_id` | INTEGER | PRIMARY KEY | Unique topic identifier (1 to 2,512) |
| `name` | TEXT | NOT NULL | Topic name (e.g., `الله`, `يونس (ﷺ)`) |
| `arabic_name` | TEXT | NULL | Arabic topic title |
| `parent_id` | INTEGER | NULL | Hierarchical parent topic identifier |
| `thematic_parent_id` | INTEGER | NULL | Semantic grouping parent identifier |
| `ontology_parent_id` | INTEGER | NULL | Ontological parent node reference |
| `description` | TEXT | NULL | Thematic explanation and contextual summary |
| `wiki_link` | TEXT | NULL | Wikipedia or encyclopedia reference URL |
| `thematic` | INTEGER | DEFAULT 0 | 1 if thematic node; 0 otherwise |
| `ontology` | INTEGER | DEFAULT 0 | 1 if ontology node; 0 otherwise |
| `ayahs` | TEXT | NULL | Comma-delimited list of referenced verses (`surah:ayah`, e.g. `10:98`) |
| `related_topics`| TEXT | NULL | Comma-delimited list of related `topic_id`s |

### 2.3 Ayah Themes Database (`ayah-themes-ar.db` & `ayah-themes.db`)
Ayah-by-ayah themes mapped across specific verse boundaries (2,098 theme spans).

- **Table: `themes`**

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `theme` | TEXT | NOT NULL | Thematic label for the verse interval |
| `surah_number` | INTEGER | NOT NULL | Surah index (1 to 114) |
| `ayah_from` | INTEGER | NOT NULL | Starting ayah number |
| `ayah_to` | INTEGER | NOT NULL | Ending ayah number |
| `keywords` | TEXT | NULL | Comma-separated topical keywords |
| `total_ayahs` | INTEGER | NOT NULL | Number of ayahs covered in the theme interval |

### 2.4 Verse-Level Quran Text (`qpc-hafs.db`)
Authoritative Hafs Quran text with Uthmanic diacritics and verse-level segmentation (6,236 verses).

- **Table: `verses`**

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | INTEGER | PRIMARY KEY | Sequential verse index (1 to 6,236) |
| `verse_key` | TEXT | NOT NULL | Key formatted as `surah:ayah` (e.g. `1:1`) |
| `surah` | INTEGER | NOT NULL | Surah number (1 to 114) |
| `ayah` | INTEGER | NOT NULL | Ayah number within surah |
| `text` | TEXT | NOT NULL | Complete Uthmanic verse text including ayah end ornament |

### 2.5 Word-by-Word Quran Script (`qpc-hafs-word-by-word.db`)
Word-level tokenization across the entire Holy Quran (83,668 words).

- **Table: `words`**

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | INTEGER | PRIMARY KEY | Sequential word index (1 to 83,668) |
| `location` | TEXT | NOT NULL | Canonical location coordinate (`surah:ayah:word`, e.g. `1:1:1`) |
| `surah` | INTEGER | NOT NULL | Surah number (1 to 114) |
| `ayah` | INTEGER | NOT NULL | Ayah number within surah |
| `word` | INTEGER | NOT NULL | Word index within ayah (1-based) |
| `text` | TEXT | NOT NULL | Exact Uthmanic word text |

### 2.6 Recitation Audio & Word-Segment Timing (`minshawi-959.db`, `husary.db`)
Synchronized recitation audio metadata and millisecond word timing intervals (6,236 verses per voice).

- **Table: `verses`**

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `surah_number` | INTEGER | NOT NULL | Surah index (1 to 114) |
| `ayah_number` | INTEGER | NOT NULL | Ayah index within surah |
| `audio_url` | TEXT | NOT NULL | Remote CDN stream endpoint or local audio file key |
| `duration` | INTEGER | NULL | Total audio duration in milliseconds |
| `segments` | TEXT | NOT NULL | JSON array of word intervals: `[[wordIdx, wordOrder, startMs, endMs], ...]` |

### 2.7 Arabic Tafsir Database (`ar-tafsir-ibn-kathir.db`)
Classical Quranic exegesis linked to verse keys (6,236 entries).

- **Table: `tafsir`**

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `ayah_key` | TEXT | NOT NULL | Primary verse reference (`surah:ayah`) |
| `group_ayah_key`| TEXT | NOT NULL | Grouped passage reference for multi-ayah tafsir sections |
| `from_ayah` | TEXT | NOT NULL | Range start (`surah:ayah`) |
| `to_ayah` | TEXT | NOT NULL | Range end (`surah:ayah`) |
| `ayah_keys` | TEXT | NOT NULL | Comma-delimited list of all ayahs covered |
| `text` | TEXT | NOT NULL | Rich HTML tafsir commentary text |

### 2.8 Word Morphology Databases (`word-root.db`, `word-lemma.db`, `word-stem.db`)
Deep linguistic decomposition of Quranic vocabulary.

#### A. Roots Database (`word-root.db`)
- **Table: `roots`** (1,642 roots)
  - `id`: INTEGER PRIMARY KEY
  - `arabic_trilateral`: TEXT (e.g. `ث و ي`)
  - `english_trilateral`: TEXT (e.g. `vwy`)
  - `words_count`: INTEGER
  - `uniq_words_count`: INTEGER
- **Table: `root_words`** (50,298 word links)
  - `root_id`: INTEGER (FK `roots.id`)
  - `word_location`: TEXT (`surah:ayah:word`, e.g. `41:24:4`)

#### B. Lemmas Database (`word-lemma.db`)
- **Table: `lemmas`** (4,817 lemmas)
  - `id`: INTEGER PRIMARY KEY
  - `text`: TEXT (e.g. `كَذَّاب`)
  - `text_clean`: TEXT (e.g. `كذاب`)
  - `words_count`: INTEGER
  - `uniq_words_count`: INTEGER
- **Table: `lemma_words`** (72,510 word links)
  - `lemma_id`: INTEGER (FK `lemmas.id`)
  - `word_location`: TEXT (`surah:ayah:word`, e.g. `54:26:4`)

#### C. Stems Database (`word-stem.db`)
- **Table: `stems`** (12,113 stems)
  - `id`: INTEGER PRIMARY KEY
  - `text`: TEXT (e.g. `دَّوَآئِرَ`)
  - `text_clean`: TEXT (e.g. `دواير`)
- **Table: `stem_words`** (77,427 word links)
  - `stem_id`: INTEGER (FK `stems.id`)
  - `word_location`: TEXT (`surah:ayah:word`, e.g. `9:98:10`)

---

## 3. Prophetic Sunnah Corpus Store

### Optional derived research corpus (2026-10-27)

The Sunnah reader can attach `sunnah_kutub_tisah_itqan.sqlite` read-only through `SunnahResearchCorpus`, exposing the existing 34-column derived `hadiths`, narrator, chain, root bridge and FTS tables. These are the standalone research pipeline's existing tables, not additions to `baglib.db` or canonical sources. Dev discovery uses `tools/hadith-alignment/data/output/`; installed apps can choose a local database file. `userData/sunnah/research-source.json` records `{ filename: absolutePath }` or `{ legacy: true }`; it is source-selection configuration, not a domain entity. The transient catalog has `research: true` and nine collection entries; its `sha256` is a metadata fingerprint, not a claim of a fresh whole-file content hash. Optional `researchId` on reader records addresses derived row identity. The original six-book source and saved chapter/ordinal identities remain compatible. See [Hadith Commentary Alignment](../features/feature%20-%20Hadith%20Commentary%20Alignment.md).

### Optional merged QuranLab research corpus (2026-11-01)

`sunnah_merged_quranlab_v1.sqlite` is a separate artifact built from a copy of the corpus above. It is not part of `baglib.db`. All original `hadiths`, narrator, chain, root and FTS rows are unchanged, and `id` values stay the same; separate source books are appended after them with their own `book_key`. `SunnahResearchCorpus` reads it only when `merge_metadata.schema_kind` is `baglib-sunnah-merged` and `merge_schema_version` is `1`; any other file reads as the base corpus. Optional reader fields: `SunnahHadith.gradingSummary`, `SunnahHadith.translation`, `SunnahCatalog.merged`, `SunnahResearch.merged`.

**Without the narrators (KEY-841, 2026-12-27).** What ships is a copy made by `scripts/sunnah-lean/build.py` into `tools/hadith-alignment/data/ship/`: the same 73,325 hadiths and ids and every other table, without `rijal_narrators` and `hadith_narrators`, and with `Itqan_Narrator_Chain_JSON` set to `[]`. The reader works with both files; the narrators show only when the feature flag `narratorInfo` is on.

| Addition | Purpose |
|---|---|
| `hadiths.source_datasets_json` | Datasets behind the row |
| `hadiths.field_provenance_json` | Field groups with source, record, transformation and 16-hex value hash, plus `missing` and `added` entries |
| `hadiths.grading_judgments_json` | Row copy of its judgments |
| `merge_metadata` | Capability and version values |
| `source_registry` | Every input with revision, hash, license and attribution |
| `quranlab_records` | One row per source record and language. Arabic and English keep text; other languages keep hash and length only |
| `hadith_crosswalk` | Decision for each source record: `verified_match`, `candidate_review`, `source_only` or `conflicting_identity`. `hadith_id` is set only for `verified_match` |
| `grading_judgments` | One attributed judgment, with scope, assessed part, review state and lineage. Staged when `hadith_id` is null |
| `hadith_grading_summary` | Per-row counts and flags for the reader. Holds no verdict |
| `source_book_rows` | Rows appended after the base rows for separate source books, with kind and review candidates |
| `grade_terms`, `grader_mappings` | Every raw grade and grader with its localization and evidence |
| `variant_translation_fts` | Search over attributed English used for rows that have none |

Legacy `Arabic_Grade` and `English_Grade` stay the original fields and keep their display policy; structured judgments are authoritative for attribution. See [QuranLab Hadith](../features/QuranLab-Hadith.md).

The legacy six-book store below remains the fallback and ZIP import format.

Managed via `SunnahService` under `userData/sunnah/` containing authenticated chapter partitions and an authoritative integrity manifest. Derived from the authenticated LK-Hadith-Corpus archive (**34,088 hadiths across 335 chapters and six canonical collections**).

### 3.1 Collections Covered

| Collection ID | Collection Name | Chapters | Hadiths Count |
| :--- | :--- | :--- | :--- |
| `Bukhari` | Sahih al-Bukhari (صحيح البخاري) | 97 | 7,563 |
| `Muslim` | Sahih Muslim (صحيح مسلم) | 56 | 7,500 |
| `AbuDawud` | Sunan Abi Dawud (سنن أبي داود) | 43 | 5,274 |
| `Tirmidhi` | Jami` al-Tirmidhi (جامع الترمذي) | 49 | 3,956 |
| `Nasai` | Sunan an-Nasa'i (سنن النسائي) | 52 | 5,758 |
| `IbnMajah` | Sunan Ibn Majah (سنن ابن ماجه) | 37 | 4,341 |
| **Total** | **Six Canonical Books (الكتب الستة)** | **335** | **34,088** |

### 3.2 Corpus Catalog Manifest (`catalog.json`)
Cryptographically verified integrity descriptor stored under `<Electron userData>/sunnah/catalog.json`:

```json
{
  "version": 1,
  "sha256": "4a26d25f8a6...",
  "importedAt": "2026-10-24T14:30:00.000Z",
  "hadithCount": 34088,
  "collections": [
    {
      "id": "Bukhari",
      "hadithCount": 7563,
      "chapters": [
        { "number": 1, "title": { "ar": "كتاب بدء الوحي", "en": "Revelation" }, "hadithCount": 7 },
        { "number": 2, "title": { "ar": "كتاب الإيمان", "en": "Belief" }, "hadithCount": 51 }
      ]
    }
  ]
}
```

### 3.3 Partitioned Chapter File (`<archive SHA-256>/${collectionId}-${chapterNumber}.json`)
Every hadith entry is partitioned into an immutable JSON file per chapter:

| Field | Type | Description |
| :--- | :--- | :--- |
| `id` | string | Unique hadith identifier composed of collection, chapter, and row (e.g. `bukhari-1-1`) |
| `number` | string | Universal hadith reference number from source compilation |
| `section.number` | string | Source section/bab index within the chapter |
| `section.title.ar`| string | Arabic section title (e.g., "باب كَيْفَ كَانَ بَدْءُ الْوَحْيِ") |
| `section.title.en`| string | English section title |
| `text.ar.full` | string | Complete canonical Arabic text with diacritics and punctuation |
| `text.ar.isnad` | string | Segmented chain of transmission (sanad) |
| `text.ar.matn` | string | Primary Prophetic saying or narrational core text |
| `text.en.full` | string | Complete English translated text |
| `text.en.isnad` | string | Translated chain of transmission |
| `text.en.matn` | string | Translated narrational core text |
| `comment` | string | Scholarly notes or variant textual readings |
| `grade.ar` | string | Authenticity grading in Arabic (e.g., `صحيح`, `حسن`, `ضعيف`) |
| `grade.en` | string | Authenticity grading in English (e.g., `Sahih`, `Hasan`, `Da'if`) |

#### 3.3.1 Presentation & Export Heuristics
- **Isnad Coloring:** Narrator-like words are styled with `rgb(96, 207, 208)` and contiguous name words share subtle hover highlights, stopping at transmission terms (`حَدَّثَنَا`, `عَنْ`, `أَخْبَرَنَا`).
- **Grading Suppression:** For Bukhari and Muslim collections, individual grades are suppressed in the UI by default as their entire contents are canonical Sahih.
- **Shortened Chain Export:** When exporting with "Reference off", Arabic text shortens dynamically to `عن ` followed by the final narrator and matn, while preserving diacritics and context.
- **Personal Reflections:** User comments are stored in local storage keyed by stable record ID (`bukhari-1-1`), strictly isolated from the immutable corpus JSON files.

---

## 4. Al-Bayan Arabic Poetry Corpus Store (`userData/partitions/bayan_poetry.sqlite`)

Isolated read-only partition containing the complete classical and modern Arabic poetry corpus (254,630 poems across 8,184 poets) from the official `arbml/ashaar` dataset, managed with WAL, NORMAL synchronous, MEMORY temp_store, 256MB mmap, and 64MB cache pragmas.

### 4.1 `poets`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | INTEGER | PRIMARY KEY | Canonical poet ID |
| `name` | TEXT | NOT NULL | Vocalized canonical poet name |
| `bio` | TEXT | NULL | Biographical sketch |
| `era` | TEXT | NULL | Literary era (e.g., العصر الجاهلي, العصر العباسي) |
| `location` | TEXT | NULL | Geographic origin/homeland |
| `external_url` | TEXT | NULL | Canonical poet source URL |

### 4.2 `poems`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | INTEGER | PRIMARY KEY | Canonical poem ID |
| `title` | TEXT | NOT NULL | Vocalized title (empty string if untitled in source) |
| `meter` | TEXT | NULL | Classical prosodic meter (e.g. بحر الطويل, بحر البسيط) |
| `verses_json` | TEXT | NOT NULL | JSON array of canonical verse strings (paired hemistichs) |
| `poet_id` | INTEGER | NOT NULL, FK(`poets.id`) | Foreign key to `poets` |
| `theme` | TEXT | NULL | Poetic theme/genre (e.g. مدح, غزل, رثاء) |
| `language` | TEXT | NOT NULL | Language code (`'ar'` or `'en'`) |
| `layout_type` | TEXT | NOT NULL | Effective layout (`'bayt'`, `'free_verse'`, `'stanza'`) |
| `source_url` | TEXT | NULL | Canonical poem source URL |
| `description_json` | TEXT | NULL | Structured poem commentary/description JSON |
| `language_variant` | TEXT | NULL | Language variant metadata |

### 4.3 `poems_fts` (Virtual FTS5 Table)
FTS5 full-text index on normalized title, poet name, and poem verse content for instant diacritic-insensitive search.

## 5. Knowledge Cards and Spaced Repetition (ADR-006, migrations 018 and 019)

These tables live in the main library database. A card is a `knowledge` row with `knowledge_type = 'card'`. `work_id` is set only for cards from a library book.

Deleting a book never deletes knowledge. A `BEFORE DELETE` trigger on `work` detaches `knowledge` and `annotations` rows and copies the title into `former_work_title`. `annotations.book_id` is nullable from migration 019, and notes, highlights and cards keep their details, tags, comments and review history.

### 5.1 `card_detail`
| Column | Type | Constraints | Description |
|---|---|---|---|
| `knowledge_id` | TEXT | PK, FK(`knowledge.id`) ON DELETE CASCADE | Parent knowledge row |
| `front` | TEXT | NOT NULL | Card prompt. Sacred text is a verbatim copy |
| `back` | TEXT | NOT NULL | Card answer. Sacred text is a verbatim copy |
| `source_kind` | TEXT | NOT NULL | `book`, `quran`, `hadith`, `poetry`, `note`, `term` or `person` |
| `source_ref` | TEXT | NULL | Stable reference, such as `quran:2:255` |
| `source_label` | TEXT | NULL | Attribution shown on the card |
| `language` | TEXT | NULL | Language code |

### 5.2 `srs_state`
Exists only for cards added to memorization.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `knowledge_id` | TEXT | PK, FK(`knowledge.id`) ON DELETE CASCADE | Scheduled card |
| `state` | TEXT | NOT NULL | `new`, `learning`, `review`, `relearning` or `suspended` |
| `due_at` | TEXT | NOT NULL, indexed | Next review time |
| `stability` | REAL | NULL | FSRS stability |
| `difficulty` | REAL | NULL | FSRS difficulty |
| `reps` | INTEGER | NOT NULL, default 0 | Completed reviews |
| `lapses` | INTEGER | NOT NULL, default 0 | Times forgotten |
| `last_review` | TEXT | NULL | Latest review time |

### 5.3 `srs_review_log`
Append-only review history.

| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | TEXT | PK | Review id |
| `knowledge_id` | TEXT | NOT NULL, FK(`knowledge.id`) ON DELETE CASCADE, indexed | Reviewed card |
| `reviewed_at` | TEXT | NOT NULL, indexed | Review time |
| `rating` | INTEGER | NOT NULL | 1 again, 2 hard, 3 good, 4 easy |
| `duration_ms` | INTEGER | NULL | Time spent |
| `state_before` | TEXT | NULL | State before this review |

### 5.4 Approved revision model (ADR-017, migrations 030 and 031): approved on 2026-11-17

Migration 030 (KEY-390) built the note-model foundation (`card_note_type`, `card_note_field`, `card_note_template`, `card_note`, and the note-link columns in `card_detail`). Migration 031 (KEY-389) built the deck hierarchy, presets, `srs_state` extensions, and `srs_review_log` rebuild. Full column definitions are in `docs/adr/ADR-017-revision-data-model.md`. Migration 032 (KEY-407) changes data only, not schema: it rewrites the built-in (`stock-*`) note types' hard-coded `color: black; background-color: white` CSS to theme variables with Anki-safe fallbacks (`var(--fg, black)`, transparent background, `var(--cloze, …)`). Migration 031 keeps decks that share a name separate, suffixing later ones with " (2)", " (3)"… Migration 033 (KEY-391) seeds the built-in Image Occlusion note type (data only). Card images are files in `card-media/` next to the database, named `<sha1>.<type>`, with no table (ADR-017 3.12); backups carry them. Live sync (KEY-393) uses `deck_subscription` with no schema change: notes made from a source keep `source_ref` (`book-highlight:<work>/<annotation>`, `book-comment:...`), `source_snapshot_json` (the fields as last generated) and `source_hash`; `source_changed_at` flags a copy or a user-edited field the sync did not overwrite; `orphaned_at` marks notes whose source item is gone (cards suspended, history kept). Supported kinds: `book_highlights`, `book_comments`, and since KEY-409 `sunnah_book`, `sunnah_bab`, `hadith_collection` (refs `sunnah-hadith:<collection>:<kitab>:<id>`, stock Hadith type), `poem` and `poet` (refs `poem:<id>`, context-cloze type). `deck_subscription.template_options` holds `{label}`, and since KEY-396 `{label, cards}` (the chosen hadith cards: `full`, `matn`, `isnad`). Since KEY-399, `list` (source_ref = a `personal_list.id`) follows a personal list: each item uses its own note type (book highlights as `book-highlight:` notes, or a `list-book:<work>` title → author card when a book has none; hadith `stock-hadith-variants`; poems `stock-poem-whole`; ayahs a `stock-basic` meaning card `quran-meaning:<profile>:<surah>:<ayah>[-<to>]` with the ayah on the front and translation and tafsir on the back, never reversed), the subscription's own note type (`stock-basic` or `stock-basic-reversed`) applies to book cards, and the list's order sets `srs_state.new_position` and `deck_card.position` of cards still new. No schema change: `list` was already allowed by migration 031. Since KEY-410, `lexicon` (source_ref = a `dictionaries.id`) follows a dictionary: `template_options` adds `{prefix, limit}` (headwords whose normalised form starts with the prefix, all when empty; at most `limit`, 1-2000, default 200), each headword is a `stock-basic` (or `stock-basic-reversed`) note with `source_ref` `lexicon:<dict>:<headword>`, the same notes KEY-400's dictionary import makes, so a followed dictionary shares their schedules; a re-imported dictionary updates the meanings in place and a removed headword or dictionary orphans its cards. `diwan` is not supported: the poetry corpus has no diwan entity, and following a poet covers a poet's diwan. Migration 034 (KEY-396) seeds two built-in note types (data only): `stock-hadith-variants` (Bab, Hadith, Isnad, Matn, Sharh and three card flags; Sunnah subscriptions now use it, one card per chosen flag) and `stock-narrator` (Name, Kunya, Nasab, Laqab, Tabaqah, Death, Grade, Teachers, Students; only the fields the user chooses are filled). Narrator notes use `source_ref` `narrator:<rijal id>`, one note per narrator across decks, so regenerating keeps the schedule. Migration 035 (KEY-397, data only) seeds `stock-poem-whole` "Poem (whole)" (Title, Poet, Poem, Notes: title on the front, the poem on the back) and gives `stock-context-cloze` two option fields, `Whole verse` (hide the whole bayt, not only the ajuz) and `Chunk` (the daily chunk; the blurred lookahead shows the rest of it), the hemistich `.bayt` CSS, and a back template that reveals the bayt (the seeded `{{FrontSide}}` back never showed the answer; an edited back is left alone). Poem and poet subscriptions may use either type; `template_options` adds `{prompt: "ajuz" | "verse", chunk}`. A chunk gives a deck with no preset of its own a new `srs_preset` copied from the default with `new_per_day` = chunk, `bury_new` off and `new_order` = position; a deck that already has its own preset keeps it. KEY-398 (book revision) adds no schema: accepted AI questions are ordinary notes (`stock-basic`, or `stock-multiple-choice` with `card_detail.question_kind = choice` and `payload_json` `{options, correctIndex}`) tagged `ai-generated`, with `source_ref` `ai-question:<work>/<annotation>/<n>` (not followed by live sync). Unaccepted suggestions are not stored anywhere (ADR-013). The "time to revise" prompt is the `revision.finishedPrompt` setting (default on). Migration 036 (KEY-401, data only) seeds `stock-person` "Person" (Name, Era, Works, Field, Bio, Source; empty fields hidden on the back). Biography decks make one note per library author (`source_ref` `author:<author id>`, updated in place so the schedule is kept; the "غير معروف"/"Unknown Author" placeholder is skipped); Wikipedia quick-cards use `source_ref` `wikipedia:<lang>:<title>` and go to a "Wikipedia"/"ويكيبيديا" deck. "Revise next" (KEY-412) adds no schema: it reads `srs_state`, `srs_review_log`, `deck_card`, `deck_subscription`, `card_note`/`card_detail` refs, `annotations` and `work.reading_status`; a dismissed suggestion is kept in the `revision.recommendations.dismissed` setting as `{<id>: <ISO expiry>}`, pruned when it expires (7 days). KEY-400 (lexicon vocabulary, translation cards, quick-add lookups, Quranic roots and tafsir cards) adds no schema: source provenance is stored in `card_note.source_ref` (`lexicon:<dictId>:<headword>`, `quick-add:<kind>:<source>:<word>`, `quran-root:<root>`, `tafsir-highlight:<workId>/<annotationId>`, `tafsir-commentary:<knowledgeId>`), `card_detail.source_kind` (`term`, `quran` or `book`), `card_detail.source_ref` and `card_detail.source_label` (dictionary title, `sura:ayah`, or tafsir work title); translation dictionaries where `source_lang !== target_lang` use `stock-basic-reversed`, and the last deck chosen in quick-add is stored in `app_settings` key `revision.quickAdd.lastDeckId`. KEY-413 (Arabic Lexicons pack) adds no schema: the 11 dictionaries (`arlex-maqayis`, `arlex-lisan`, `arlex-sihah`, `arlex-muhit`, `arlex-mufradat`, `arlex-wasit`, `arlex-muasir`, `arlex-ghani`, `arlex-hanswehr`, `arlex-lane`, and `arlex-direct`) are registered in `dictionaries` with `format = 'arabic-lexicons'` (no CHECK constraint on `format`), and their entries are indexed in `headword_index` with `offset` holding the source SQLite row `id` (and `word_id` for `ghani_words` forms) and `size = NULL`. KEY-392 (.apkg import/export) adds only migration 037; everything else uses the columns above. Anki JSON for note types, decks and deck options is kept in their `anki_extra`; a card's `anki_extra` keeps Anki's raw scheduling fields plus a fingerprint of its BagLib schedule (unchanged cards are exported with Anki's exact values); a note's `anki_extra.media` maps stored card-media names back to Anki file names; imported history keeps Anki's entry type in `state_before` (`{"version":1,"anki":{"type":N}}`). The `anki.collection.v1` setting keeps the collection's `crt` and config. `card-media/` now also holds audio (mp3/ogg/wav/m4a/flac/webm) and other files (`.bin`), named by SHA-1 like images.

**Tables built in migration 030 (KEY-390):**

| Table | Status | Purpose |
|---|---|---|
| `card_note_type` | **Built** | A kind of card: `normal`, `cloze`, `image_occlusion`, `context_cloze` or `choice`; CSS, sort field, stock_kind, Anki id, `anki_extra` |
| `card_note_field` | **Built** | The ordered fields of a note type: name, RTL, font, size_px, `source_text` flag, Anki id. PK `(note_type_id, ord)` |
| `card_note_template` | **Built** | The ordered card templates of a note type: name, front, back, Anki id. PK `(note_type_id, ord)` |
| `card_note` | **Built** | A note: field values (`fields_json`), unique `guid`, `copied_from_note_id`, `source_ref`, `source_snapshot_json` (the original source text), `source_hash`, `source_changed_at`, `orphaned_at`, Anki id, `anki_extra` |

**Tables built in migration 031 (KEY-389) / pending in KEY-392:**

| Table | Status | Purpose |
|---|---|---|
| `deck` | **Built** | A deck tree (`parent_id`), `kind` normal or filtered, `preset_id`, filtered-search columns, Anki id. Replaces `collection` rows of type `deck`. |
| `deck_card` | **Built** | Normal-deck membership. A card may be in several decks. PK `(deck_id, knowledge_id)`, with `position` |
| `deck_subscription` | **Built** (table) | A deck that follows a source (book highlights, bab, poem, list and so on) for live sync (sync logic in KEY-393) |
| `srs_preset` | **Built** | Deck options as real columns: steps, daily limits, desired retention, maximum interval, bury flags, leech settings, FSRS parameters |
| `anki_orphan_revlog` | Built (migration 037, KEY-392) | An archive of imported Anki history for cards that no longer exist, stored exactly as Anki had it (`id` = Anki revlog id, `cid`, `ease`, `ivl`, `last_ivl`, `factor`, `time`, `type`, `imported_at`); never shown, written back on a whole-collection .apkg export |

**Changed tables:**
- `card_detail` (**Built in migration 030**): gains `note_id`, `ord` (unique per note), `anki_id` and `anki_extra`. `front` and `back` are the rendered cache of the note.
- `srs_state` (**Built in migration 031**): gains `learning_step`, `buried_until`, `new_position` and `desired_retention`. Every card in a deck gets a row, starting as `new`.
- `srs_review_log` (**Built in migration 031**): rebuilt with rating 0–4, `entry_kind`, `interval`, `last_interval`, `factor` and `anki_id`.
- `collection` rows of type `deck`, and their `knowledge_collection` links, moved to `deck` and `deck_card` in migration 031 (**Built**).

**Settings:**
- `srs.rolloverHour` (**Built**): 4 AM by default, or midnight.
- `revision.protectSourceText` (**Built**): off by default. Guards source-text fields from modification when active.

## Pathways — ADR-009 / migration 022

A pathway is a `collection` row whose `collection_type` is `research` or `curriculum`. `pathway_item` holds its ordered contents, approved by the user on 2026-11-02. Its ten columns are `id`, `collection_id`, `section`, `kind`, `reference`, `title`, `url`, `pinned`, `sort_order` and `created_at`, with one index on `(collection_id, sort_order)`. `kind` is `resource`, `link` or `step`. A step points at `study_task` through `reference` as `task:<id>`, so the planner owns its status. Personal templates are an `app_settings` row, `pathways.templates.v1`.

**Migration 047 (KEY-857, 2026-12-27): `pathway_step_part`.** What a pathway step asks for. A step has none, one or several; a step without a part works as before. Rows go with their step (`ON DELETE CASCADE`).
- `id`, `step_id` (FK to `pathway_item`), `sort_order`, `title`, `created_at`;
- `reference`: the material, in the existing link forms (`book:`, `media:`, `quran:`, `sunnah:`, `note:`) or `deck:<id>` and `course:<id>`;
- `unit`: `pages`, `seconds`, `cards`, `parts` (of a course) or `whole`;
- `part_start`, `part_end` (nullable): the range, or for cards and course parts the number asked for in `part_end`;
- `reached` (nullable): the furthest place inside the range. Cards are not stored here; they are counted from `srs_review_log` since `created_at`;
- `done` (0/1). The step's own status stays with its planner task (ADR-009).

## Study planner — ADR-007 / migrations 020 and 027

`study_task` stores scheduling separately from library Works and scholarly knowledge. Approved through the user's continuation on 2026-11-01. Its original twelve columns are `id`, `title`, `description`, `status`, `start_date`, `due_date`, `priority`, `sort_order`, `references_json`, `completed_at`, `created_at`, and `updated_at`. Migration 027 adds `list_id` (TEXT NOT NULL DEFAULT 'tasks', FK to task_list), `recurrence` (nullable validated JSON text), `reminder_at` (nullable local YYYY-MM-DDTHH:mm), and `subject` (TEXT NOT NULL DEFAULT ''). Sixteen columns in total. See ADR-007 for constraints, recurrence anchoring and transactional successor behavior.

Dates are local civil Gregorian YYYY-MM-DD values, projected into the existing adjusted Hijri calendar for display. Audit timestamps use UTC ISO values. References retain existing book/note/Quran-profile/hadith target patterns and saved labels; optional surah scope navigates to the first ayah. There is no foreign-key cascade to a Work: task data and source pointers survive linked-book deletion. Migration 019 remains unchanged.

Existing `app_settings` rows `dashboard.study.preferences.v1` and `dashboard.study.rhythm.v1` store small validated configuration objects: daily goals/user reading order, and opt-in pause/launch-reminder preferences respectively. These are not new database fields or entities. The approved launch wording is supplied through centralized translations, remains editable and is disabled by default. No table is added for synthetic research hours, word counts or purported learning scores.


## Comment threads — ADR-010 / migration 023

Approved by the user on 2026-11-05 ("Approve as recommended", decision D3). `comment` gains two nullable columns: `resolved_at` (set on a thread's root comment when resolved; NULL means open; a new reply clears it) and `anchor_json` (where a root comment sits inside its item: `{"kind":"page","page":12,"rect":[x,y,w,h]}` with page-relative values between 0 and 1, `{"kind":"paragraph","anchor":"^a1b2"}`, or `{"kind":"ref","target":"quran:hafs:2:255"}`; validated in main; NULL means the whole item). One partial index `idx_comment_open ON comment(knowledge_id) WHERE resolved_at IS NULL`. Threads use the existing `parent_comment_id`. Every comment write is versioned with its knowledge item's history; restoring an older version restores its comments, and older snapshots restore with both columns NULL.


## Question status: Investigating — ADR-011 / migration 024

Approved by the user on 2026-11-05 (decision S2). `question_detail.status` now accepts `open`, `investigating`, `answered` or `dismissed`; the interface orders them Open → Investigating → Answered, with Dismissed apart. SQLite cannot change a CHECK constraint, so migration 024 rebuilds `question_detail` with the same six columns (`knowledge_id`, `question_text`, `status`, `answered_at`, `source_ref`, `capture_hash`), the same data and the `idx_question_capture` partial unique index. `answered_at` is set only on Answered. The down migration restores the old constraint and turns `investigating` into `open`.


### KEY-341 task lists and reminder delivery

Approved 2026-11-12. Migration 027 introduces `task_list(id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NULL, group_name TEXT NULL, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`. Names must be nonblank. Built-in ID `tasks` receives all pre-existing study tasks. Removing a list moves its tasks to that default list transactionally and invalidates stale editors. Group membership shares `group_name`; empty group names/display order reuse `app_settings['planner.groups.v1']` as a string array. The default list label is localized at render time.

`recurrence` is JSON with kind daily/weekdays/weekly/monthly/yearly/custom, interval 1–365 with days/weeks/months for custom rules, optional weekday numbers 0–6, and anchorDay 1–31/anchorMonth 0–11 for month-end retention. `reminder_at` is local datetime, while created_at/updated_at/completed_at remain UTC ISO action timestamps. New indexes are `idx_study_task_list(list_id, sort_order)` and `idx_study_task_reminder(reminder_at) WHERE status='open' AND reminder_at IS NOT NULL`. The original due/start indexes remain.

**Migration 040 (KEY-469, approved by the user on 2026-11-25: "Yes, add the fields").** The planner gains Microsoft To Do–style features.
- `study_task` adds three columns, for nineteen in total:
  - `important` (INTEGER 0/1, default 0): the star and the "Important" smart list;
  - `my_day` (nullable civil date YYYY-MM-DD): the day the task was added to My Day; it shows there only that day, alongside tasks due today;
  - `steps_json` (TEXT, default `'[]'`): ordered steps `[{ id, title, done }]`, at most 50, validated in `src/shared/study-planner.ts`.
- **A repeating task's next occurrence** keeps `important` and the steps (all unticked) and starts outside My Day.
- `task_list` adds `theme` (nullable): a theme id from `PLANNER_THEMES`, either a colour or a picture-like gradient, drawn as the list's header.
- **New table `study_time_log`:**
  - columns: `id` TEXT PK, `task_id` TEXT NULL (FK `study_task(id)` ON DELETE SET NULL, so logged time survives deleting the task), `started_at`, `ended_at`, `seconds` (INTEGER > 0), `created_at`;
  - one row per finished timer session from the planner's keep-on-top small window;
  - sessions longer than 12 hours are refused.
- **New indexes:** `idx_study_time_log_task(task_id, started_at)` and the partial `idx_study_task_my_day(my_day) WHERE my_day IS NOT NULL`.
- **Settings, not columns:** each list's "Sort by" choice is the `app_settings` row `planner.sort.v1`, and the small window's position is `planner.mini.position.v1`.

`app_settings['planner.reminder-delivery.v1']` maps task IDs to their delivered reminder_at values. This durable delivery ledger supplements existing notifications.history.v1, whose study records can carry an optional taskId. User-defined subject text and canonical reference labels remain unnormalized in storage. All new planner data stays separate from the library domain model.


## Lecture media metadata — KEY-342

Lecture imports reuse Work → Edition → Source with work_type_id `wt-lecture`. The existing `work.metadata_json` stores `speaker` and `recordingDate`, using the approved LectureSpecificMetadata contract. The contributor relation uses role `speaker`. Recording dates are distinct from edition.publication_year. Canonical titles/names retain their original script and diacritics. No table or column is added for media formats.

Operational app_settings records include media.lectures.v1 for legacy lecture section annotations, media.lectures-works.v1 for the transactional one-time conversion marker, and media.lecture-subtitles.v1 for per-lecture chosen subtitle paths. All remain keyed by the original lecture/Work id. See ADR-014.


## lecture_series — KEY-344, migration 028

Approved by the user on 2026-11-13. See ADR-015.

| Column | Type and constraints | Meaning |
| --- | --- | --- |
| id | TEXT PRIMARY KEY | Series identity |
| name | TEXT NOT NULL | Canonical user-entered series name |
| autoplay_next | INTEGER NOT NULL DEFAULT 0, boolean CHECK | Start next lecture after the cancellable countdown |
| created_at | TEXT NOT NULL | Creation timestamp |
| updated_at | TEXT NOT NULL | Last series/membership edit timestamp |

## lecture_series_item — KEY-344, migration 028

| Column | Type and constraints | Meaning |
| --- | --- | --- |
| series_id | TEXT NOT NULL, FK lecture_series(id), ON DELETE CASCADE | Parent series |
| work_id | TEXT NOT NULL UNIQUE, FK work(id), ON DELETE CASCADE | Any Work (lectures only before KEY-529), at most one series |
| position | INTEGER NOT NULL | Ordered membership position |

The primary key is (series_id, work_id). Series deletion keeps Works. The existing playback completion flag supplies completed/total progress, with new lecture saves using 95% playback as the completion threshold. No additional duration or completion columns are introduced.


## Manuscripts — KEY-364, ADR-016, migration 029

Approved R3 on 2026-11-14, Research Editor Plan revision 2.1. R6 retains BoardStore JSON. These entities have no relationship to Work, Edition or Source. Canonical user-entered text is preserved.

### manuscript

| Column | Type and constraints | Meaning |
| --- | --- | --- |
| id | TEXT PRIMARY KEY | Manuscript identity |
| title | TEXT NOT NULL | Canonical title as typed |
| kind | TEXT NOT NULL CHECK IN research/book | Authored project kind |
| settings_json | TEXT NOT NULL DEFAULT '{}' | Citation placement/style, page setup and numbering settings |
| created_at | TEXT NOT NULL | UTC ISO creation time |
| updated_at | TEXT NOT NULL | UTC ISO last edit time |
| deleted_at | TEXT NULL | Recoverable manuscript trash timestamp |

### manuscript_document

| Column | Type and constraints | Meaning |
| --- | --- | --- |
| id | TEXT PRIMARY KEY | BlockSuite document id |
| manuscript_id | TEXT NOT NULL FK manuscript(id), ON DELETE CASCADE | Owning manuscript |
| parent_id | TEXT NULL FK manuscript_document(id), ON DELETE CASCADE | Part/chapter/section hierarchy, null at top level |
| title | TEXT NOT NULL | Kept aligned with the snapshot page-title block |
| position | INTEGER NOT NULL | Order among siblings, including hidden siblings |
| snapshot | TEXT NOT NULL | Valid BlockSuite DocSnapshot JSON, including the metadata and complete starter tree for newly created documents |
| plain_text | TEXT NOT NULL DEFAULT '' | Derived canonical text for preview/search |
| primary_mode | TEXT NOT NULL DEFAULT 'page', CHECK IN page/edgeless | Preferred editor presentation |
| updated_at | TEXT NOT NULL | UTC ISO last document edit time |
| deleted_at | TEXT NULL | Recoverable document trash timestamp |

### manuscript_link

| Column | Type and constraints | Meaning |
| --- | --- | --- |
| document_id | TEXT NOT NULL FK manuscript_document(id), ON DELETE CASCADE | Referring document |
| target_scheme | TEXT NOT NULL CHECK IN quran/sunnah/poetry/book/note | BagLib reference scheme |
| target_id | TEXT NOT NULL | Scheme-specific reference, for example hafs:2:255 |
| block_id | TEXT NOT NULL | Referring BlockSuite block |

Composite primary key (document_id, block_id, target_scheme, target_id). Secondary index idx_manuscript_link_target(target_scheme, target_id). Links are rebuilt from snapshots transactionally and carry no new target relationships.

### manuscript_document_fts and history

FTS5 columns document_id UNINDEXED, title, plain_text with unicode61. The index stores normalized copies using the existing book FTS normalizeArabicText helper. Canonical table text stays exact. The helper includes ة/ه equivalence, with the same potential ambiguity as book search. Active search filters deleted manuscripts/documents and descendants of deleted documents. Physical document deletion cleans the FTS row through a trigger.

ADR-008 entity_version uses entity_type manuscript_document, schema_version 1, a SHA-256 history_blob envelope containing exact snapshot/title/primary_mode, and action checkpoint or restore. Autosaves write no versions. Checkpoints skip an unchanged content hash. Restore preserves the replaced content as a checkpoint when needed and records restored_from_revision. Hierarchy and trash flags are retained across content restore.

The manuscript-assets/<blobId> folder concept is approved beside the database, with its blob bridge assigned to RE-2. No asset or board schema is added here. See ADR-016 for save/lifecycle/restore contracts and implementation boundaries.

## Personal lists — KEY-386, migration 038

Approved by the user on 2026-11-18 ("Approve KEY-386 tables, and option 3: both"). A built-in "Starred" list plus the user's own named lists, each holding any mix of books, ayahs, hadith and poems. Lists also work as filters, like tags: every section (Library, Quran, Sunnah, Poetry) filters by its own share of every list, and the Notes → Lists hub groups every list across all kinds. Ayahs, hadith and poems are not catalog rows, so items are referenced by kind plus a study-link reference rather than by foreign key. Starred differs from reader bookmarks (Quran bookmarks, Sunnah and poetry reading positions) and from Marks/highlights: those record where you are or what you marked inside a text; lists collect whole items to come back to. Book tags (Categories & Tags) are unchanged. Both tables are in the catalog export (`CATALOG_TABLES`) and in every database backup.

### personal_list

| Column | Type and constraints | Meaning |
| --- | --- | --- |
| id | TEXT PRIMARY KEY | `starred` for the built-in list, otherwise a UUID |
| name | TEXT NOT NULL | Kept exactly as the user typed it (trimmed); Starred is shown with its translated name |
| kind | TEXT NOT NULL DEFAULT 'custom', CHECK IN ('starred','custom') | Starred can't be renamed or deleted |
| position | INTEGER NOT NULL DEFAULT 0 | The user's order of custom lists; Starred is always first |
| created_at, updated_at | TEXT NOT NULL | ISO timestamps; `updated_at` also moves when an item is added |

Migration 038 seeds the `starred` row.

### personal_list_item

| Column | Type and constraints | Meaning |
| --- | --- | --- |
| id | TEXT PRIMARY KEY | UUID |
| list_id | TEXT NOT NULL, FK personal_list(id), ON DELETE CASCADE | Parent list |
| item_kind | TEXT NOT NULL, CHECK IN ('book','ayah','hadith','poem','lecture','note','page') | Kind of material (`lecture`, `note` and `page` added by migration 039, KEY-415) |
| item_ref | TEXT NOT NULL | `book:<workId>`, `quran:<hafs\|warsh>:<surah>:<ayah>[-<to>]`, `sunnah:<collection>:<chapter>:<hadithId>`, `poetry:ashaar:<poemId>:0:0`, `media:<lectureId>:<seconds>` (a lecture moment), `note:<id>` (a whole note), `book:<workId>[@<sourceId>]#p=<page>` or `…#cfi=<epubcfi>` (an exact page); opened with the study-link navigation |
| label | TEXT NOT NULL DEFAULT '' | Short preview (title, ayah or hadith opening, poem title) kept when added, at most 300 characters |
| position | INTEGER NOT NULL DEFAULT 0 | Order within the list |
| added_at | TEXT NOT NULL | When it was added |

UNIQUE (list_id, item_kind, item_ref). Indexes: `idx_personal_list_item_item (item_kind, item_ref)` for list chips and section filters, and `idx_personal_list_item_list (list_id, position)` for the list view. Deleting a book does not remove its list rows; the hub then reports the source as unavailable when opened.

Migration 039 (KEY-415, approved 2026-11-19) widened the `item_kind` CHECK. SQLite can't alter a CHECK, so the table was rebuilt with the same columns, every row copied and both indexes recreated. `book` stays the whole work, so section filters for books don't include pages. Lecture moments, notes and pages make no revision cards yet (the KEY-399 `list` adapter skips them).

## Feed partition (`partitions/baglib_feed.sqlite`) — KEY-662

The Scholarly Feed (`الرافد`) keeps its own SQLite partition (`baglib_feed.sqlite`) initialized idempotently by `initFeedSchema` in `src/main/services/feed/feed-db.ts`.

### `feed_sources.subject_mode` (KEY-662)

Idempotent column added to `feed_sources`: `subject_mode TEXT` (`NULL` = auto default, `'single'` = articles inherit source tags, `'mixed'` = each article is classified individually). Auto defaults to `'mixed'` for `world_affairs` sources, sources with 2 or more interest tags, and sources with no specific tag.

### `feed_item_subjects` (KEY-662)

Per-article subject assignments computed at sync time (and backfilled once in the background, tracked by `feed_meta` key `subjects.backfill.v1.done`). Up to 2 subjects per article. Rows with `locked = 1` are never overwritten by sync or backfill.

| Column | Type and constraints | Meaning |
| --- | --- | --- |
| `item_id` | TEXT NOT NULL, FK `feed_items(id)` ON DELETE CASCADE | Parent Feed article |
| `subject` | TEXT NOT NULL | `ScholarlyInterestTag` (`quran`, `hadith`, `fiqh`, `aqeedah`, `arabic`, `raqaiq`, `math`, `physics`, `biology`, `economics`, `history`, `cs_ai`, `world_affairs`), or internal sentinel `_none` when the user explicitly clears all subjects |
| `origin` | TEXT NOT NULL | `'source' \| 'feed_tag' \| 'keyword' \| 'url' \| 'model' \| 'user'` |
| `evidence` | TEXT NOT NULL DEFAULT '' | Matched category, URL section, keyword, or source label (shown in the pill popover) |
| `locked` | INTEGER NOT NULL DEFAULT 0 | `1` for user edits/removals; prevents automatic re-classification |

Primary key `(item_id, subject)`. Secondary index `idx_feed_item_subjects_subject(subject)`.

### `feed_items.categories_json` (KEY-676)

Idempotent column added to `feed_items`: `categories_json TEXT` (nullable JSON array of at most 20 trimmed strings, each capped at 80 characters). Stores the feed's own `<category>` / `<dc:subject>` / JSON Feed `tags` values on insert and update so re-sorting (`reclassifySourceItems`) and the one-time backfill can use them.

### `feed_subject_corrections` (KEY-676)

Durable log of user subject corrections, stored with **no foreign key** to `feed_items` (or `feed_sources`) so training data survives `pruneOldUnread` (14-day cleanup) and `pruneSourceItems` (500-item retention cap). Written inside the same transaction as `setUserItemSubjects`, upserted on `(source_id, item_guid)` so the latest user choice wins while preserving the original `auto_subjects_json` from the first correction, and trimmed after each write to keep at most the newest 5,000 rows.

| Column | Type and constraints | Meaning |
| --- | --- | --- |
| `id` | TEXT PRIMARY KEY | UUID of the correction record |
| `item_guid` | TEXT NOT NULL | Article GUID from `feed_items.guid` |
| `source_id` | TEXT NOT NULL | Source ID from `feed_items.source_id` (no FK) |
| `source_title` | TEXT NOT NULL DEFAULT '' | Snapshot of the source title at correction time |
| `url` | TEXT NOT NULL | Article URL |
| `title` | TEXT NOT NULL | Article title (canonical, unchanged) |
| `summary` | TEXT NOT NULL DEFAULT '' | Article summary truncated to at most 600 characters |
| `categories_json` | TEXT | Nullable JSON array of feed categories copied from `feed_items.categories_json` |
| `auto_subjects_json` | TEXT NOT NULL DEFAULT '[]' | JSON array of `[{subject, origin, evidence}]` assigned automatically before the user's first correction (preserved on subsequent edits) |
| `user_subjects_json` | TEXT NOT NULL DEFAULT '[]' | JSON array of the user's chosen `ScholarlyInterestTag`s; `[]` means "none of these" |
| `created_at` | TEXT NOT NULL | ISO-8601 timestamp of the latest correction |

Unique index `idx_feed_subject_corrections_source_guid(source_id, item_guid)`. Secondary index `idx_feed_subject_corrections_created_at(created_at DESC)`.

## Note canvas — migration 043, 2026-12-17 (KEY-715)

`study_note_canvas` keeps the canvas of a note in the notes log: AFFiNE's edgeless view of the same note, with its shapes, connectors, frames and canvas-only text boxes.

- **Columns:**
  - `knowledge_id` (primary key, references `knowledge(id)` on delete cascade);
  - `snapshot` (the BlockSuite doc snapshot as JSON, at most 8 MB; pictures stay in the research-editor asset store);
  - `markdown_hash` (FNV-1a of the note's Markdown when the canvas was saved, `noteMarkdownHash`);
  - `mode` (`page` or `edgeless`, the view the note opens in);
  - `updated_at`.
- **What stays the same:** the note's text is still `study_note_detail.content` (Markdown), so search, links, history, trash and export are unchanged. A row exists once the canvas has been used, or when the note holds something Markdown cannot (cards, colours, citations, a contents list, live notes; KEY-836, `markdownHolds`). Only a row in `edgeless` mode or with something drawn counts as a canvas (`isCanvas`).
- **Opening a note:** if the stored Markdown's hash matches, the note opens from the snapshot. If not, the text was changed elsewhere: the page notes are rebuilt from the Markdown and the canvas-only items are kept.
- **Limits:** text written only on the canvas (canvas-only notes, shape labels) is not in the Markdown, so it is not searched or exported. The table is not part of note history.

## Online lectures — migration 044, 2026-12-26 (KEY-835)

A lecture that plays from YouTube is still a Work of type `wt-lecture` with an Edition and a Source, so notes, lists, progress and `lecture_series` need nothing of their own. Only the detail of its source differs: `online_source_detail` (§1.4a) stands in the place of `file_source_detail`.

`online_playlist` says which playlist a series came from:

- **Columns:**
  - `series_id` (primary key, references `lecture_series(id)` on delete cascade);
  - `provider` and `external_id` (the playlist's id);
  - `known_ids` (JSON array of the video ids that were already brought here, so that looking for new videos does not bring back what the user removed; a video that could not be added is not among them);
  - `checked_at`.
- **What stays the same:** existing rows and tables are not touched. Lectures from files are read as before.
- **Not kept:** the video, its sound, its captions and its statistics.

## Followed folders — migration 045, 2026-12-27 (KEY-843)

A folder that was added whole keeps the library up to date. The files stay where they are, and nothing in the folder is ever changed.

- **`watched_folder`:** `id` (primary key); `path` as the user chose it; `path_key` (the full path, in small letters on Windows; unique, so one folder is not followed twice); `pathway_id` (references `collection(id)`, set to null on delete: new files also go to this pathway); `created_at`.
- **`watched_folder_file`:** `folder_id` (references `watched_folder(id)` on delete cascade) and `path_key`, together the primary key. It holds every file that was already looked at, whether it became a book, was here before or could not be read. That is why a book the user removes does not come back by itself.
- **What stays the same:** no existing table changes. Turning a folder off deletes only these rows; its books stay.
