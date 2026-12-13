# Feed subject filter (KEY-662): research and plan

Status: researched and planned, 2026-12-13, by Claude Code. Nothing is built yet.
Research: Gemini 4 Neon (High) with Google Search, chat "Offline Arabic Feed Filtering". Gemini marked 24 items "NO SOURCE FOUND"; they are left out below or marked unverified. Claude checked the multilingual-e5-small ONNX sizes on Hugging Face itself: int8 is 118 MB.

## The problem
Sources already carry subject tags (ScholarlyInterestTag in `src/shared/feed.ts`: quran, hadith, fiqh, aqeedah, arabic, raqaiq, math, physics, biology, economics, history, cs_ai, world_affairs). That works for a single-subject journal. A general news site such as BBC or Al Jazeera covers many subjects, so each **article** needs its own subject, in Arabic and in English.

## What others do (sources in Gemini's chat; key ones below)
| App | How it groups by subject | Lesson for BagLib |
|---|---|---|
| Feedly AI (paid) | AI topic "priorities", mute filters | Powerful, but cloud-only and paywalled; users find it hard to learn |
| Inoreader | Whole-word rules that add tags, chainable | Rules are reliable and loved; Pro caps them and charges for them. https://www.inoreader.com/help/pro/rules/what-are-rules |
| NewsBlur | "Intelligence trainer": the user thumbs up or down a tag, author or title | Users love that they can see and control *why* something is shown. https://www.newsblur.com/features |
| FreshRSS | Keeps the publisher's #tags separate from the user's labels; saved queries | Keep "the feed said" and "the user said" apart. https://freshrss.github.io/FreshRSS/en/users/10_filter.html |
| Miniflux | Shows the feed's tags; a sync overwrote tags the user had edited (fixed later) | Lock a user's correction so a sync never overwrites it. https://github.com/miniflux/v2/pull/4289 |
| NetNewsWire | Refused per-article content filters because they slow unread counts | Compute subjects at sync time and store them; never compute them while showing the list. https://github.com/Ranchero-Software/NetNewsWire/issues/1864 |
| Google News, Particle, Artifact | Opaque algorithmic topics | Complaints: "fewer like this" doesn't work, and sections can't be turned off. Artifact shut down in 2024. https://medium.com/artifact-news/shutting-down-artifact-1e70de46d419 |
| Readwise Reader | Tags plus filtered views | Users complain that views have no unread counts and that tagging is manual |

## Ways to give an article a subject
1. **The feed's own `<category>` tags** (RSS 2.0 allows them). They are free and precise once mapped to our subjects, but many feeds don't send them. BagLib's RSS parser does **not** read them today.
2. **Keyword rules per subject, after Arabic normalization.** BagLib already has `normalizeArabicText` and a Feed rules engine (`FeedRuleMatchField`). This is very precise for Islamic subjects, whose vocabulary is distinctive (تفسير، حديث، فقه، فتوى، عقيدة، رقائق), and weaker for general news.
3. **A small on-device multilingual embedding model.** It compares each article (title plus lead) with short Arabic and English descriptions of each subject. Best fit: `multilingual-e5-small`, MIT licence, 384 dimensions, 118 MB int8 ONNX (checked). It takes milliseconds per article on a CPU (Gemini's source: https://github.com/Manavarya09/verdict, unverified by Claude).
   - Alternatives: EmbeddingGemma-300m (Q4 about 197 MB; it runs on LiteRT/MediaPipe, close to what BagLib already uses for the modesty engine), or an Arabic–English pruned bge-m3 (363 MB).
   - Not suitable: LaBSE (made for translation pairs), mDeBERTa zero-shot (one run per subject, so too slow), small LLMs (too slow for hundreds of items).
4. **Learning from the user's corrections.** Keep each article's embedding. When the user fixes a label, move that subject's centre towards the corrected article. Verdict's benchmark: e5-small went from 0.43 zero-shot to 0.86 with 16 examples per class (unverified by Claude).

## Known failures to avoid
- **Wrong labels quickly destroy trust.** Assign a subject only when confident; everything else goes to **Unsorted**. Never force a label.
- **Filter bubble.** "All" stays the default, in time order. Subjects are filters only and never hide anything permanently.
- **Real articles cross subjects** (for example, AI ethics and fiqh). Allow up to 2 subjects per article.
- **Showing confidence.** Don't show percentages. A solid pill means sure or confirmed by the user; a faint pill means a guess.
- **Corrections must stick.** A user's fix is locked and is never overwritten by a re-sync or by the model.

## Recommended path
### Phase 1: quick win, no download, no new dependency
- A per-source setting: **single-subject** (articles inherit the source's tags, as today) or **mixed** (each article is classified). Default to mixed for news sites (`world_affairs` sources and sources with several tags).
- Read `<category>` and `<dc:subject>` in `rss-parse.ts`. Map common section words in Arabic and English (اقتصاد / Business → economics; علوم / Science → physics or biology; تكنولوجيا / Technology → cs_ai…).
- Bilingual keyword lists per subject, matched after `normalizeArabicText`, on the title, the summary and the URL path. Many URLs carry the section (`/news/science-environment-…`, `/economy/`).
- Store the result at sync time in a new `feed_item_subjects` table (item_id, subject, origin: source|feed_tag|keyword|model|user, locked). This is a database change with a migration, allowed by the rules.
- UI: a row of subject chips above the Feed list (All · …subjects with unread counts… · Unsorted). It combines with the existing filters and is remembered. Up to 2 small pills on each article; clicking a pill shows *why* it got that subject ("feed tag: اقتصاد", "keyword: فقه") and lets the user change it.
- Clean up old items: classify the existing articles once, in the background.

### Phase 2: cloud AI for Unsorted articles (KEY-674)
User decision 2026-12-13: no downloaded built-in model. Cloud AI providers sort what Phase 1 leaves Unsorted. See KEY-674. The on-device notes below are kept for reference only.
- Run multilingual-e5-small int8 in a background utility process, with ONNX Runtime or Transformers.js. Alternatively, EmbeddingGemma on the LiteRT that BagLib already has, to avoid a new runtime.
- Use it only for articles Phase 1 left Unsorted, or where its sources disagree.
- Learn from the user's corrections through subject centres stored locally.

### Phase 3: optional extras
- Shift-click two chips to show where they overlap (Economics + Fiqh).
- An "outside your usual subjects" view, so the user still comes across the unexpected.
- A fine-tuned Classical Arabic head (CAMeLBERT) if the Islamic subjects get confused with each other.

## What BagLib can do that none of them do
- One subject stream that mixes Arabic and English articles, offline, with no account or subscription.
- Every label explains itself (feed tag, keyword or similar articles you confirmed), and the user's fixes always win.
- An Islamic-scholarship subject list alongside the sciences, aware of Classical and Modern Standard Arabic.

## Decisions for the user
1. Phase 1 needs no approval; it adds one table with a migration.
2. Phase 2 needs the user's yes for a new dependency (ONNX Runtime or Transformers.js, or reuse LiteRT with EmbeddingGemma) and a model download of about 118–200 MB.
