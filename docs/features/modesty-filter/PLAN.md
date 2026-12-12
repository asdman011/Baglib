# BagLib Modesty Filter — plan (KEY-624 and follow-ups)

Status, 2026-12-11 (Claude Code): the user approved the dependency. Done: phase 1 (engine), phase 2 (Feed reader and lists, KEY-624), phase 3 (browser and Coursera, KEY-635), PDFs (KEY-636), embedded frames, local lecture videos and PDF look-ahead/memory (KEY-638) and the settings page. Open: sharing a PDF with covers (KEY-639).

## Goal

BagLib gets its own modesty filter, built on HaramBlur 0.6.14's models and detection logic, that works everywhere BagLib shows pictures or video. It blurs women's faces (and nudity), not every picture:

1. Feed: the Clean Reader and the article-list previews.
2. The integrated browser (Feed browser) and Coursera.
3. PDFs: pictures inside PDF pages.
4. Later: local lecture videos.

## Permission

On 2026-12-11 the user stated in chat that HaramBlur's owner has given permission to reuse HaramBlur 0.6's models and code in BagLib. This permission is recorded here and in `CURRENT_TASK.md`. Work is from 0.6.14 only (`extensions/HaramBlur-0.6.14-chrome`); the public GitHub repo (v0.2.6) is out of date and is not used.

## What HaramBlur 0.6.14 does (verified by reading its build, 2026-12-11)

- **Runtime:** Google LiteRT (TFLite) in WebAssembly/WebGPU, inside an offscreen document (`dist/offscreen.js`, `litertjs/wasm`).
- **Models:** `src/mdls/*.bin` are AES-256-CBC encrypted. The key and IV are in `models-config.js`. Decrypted, all four are plain TFLite files (`TFL3`):

  | File | Role | Input | Size |
  |---|---|---|---|
  | `284e48c9ce57` (`vZNq2WHrFm7b`) | person/face detector, default | 640×640 | 10.5 MB |
  | `5631f16686ad` (`mcDNsuzfxMHy`) | same, medium | 416×416 | 10.5 MB |
  | `877e548af0ae` (`uSmhjQtBQ35f`) | same, small; used on the WASM backend | 320×320 | 10.4 MB |
  | `62973e4442df` (`nsfw`) | nudity classifier | — | 17.3 MB |

- **Detector:** YOLO-style. The input is NHWC float RGB/255, letterboxed with pad value 114/255. The output is `[1, 4+3, anchors]` over strides 8/16/32, followed by NMS (IoU 0.7, up to 70 boxes).
  - Classes: index 0 is male, index 1 is female, index 2 is a third class that is kept only when both genders are blurred.
  - The score threshold follows "strictness": the default 0.4 gives a threshold of 0.45.
- **Nudity:** 5 classes (Drawing, Hentai, Neutral, Porn, Sexy). Strictness shifts the per-class thresholds.
- **Verdict:** a female box gives `face` (with boxes for region blur). A nudity hit gives `nsfw`, which blurs the whole picture. Otherwise the picture is `clear`.
- **Defaults:** blur women on, men off, region ("specific") blur on, blur amount 30, strictness 0.4.

## Design

### 1. One engine: `modesty-engine`

- A single hidden BagLib window (off-screen, no focus) loads LiteRT once, together with the models.
  - It uses WebGPU and falls back to WASM, with the 320 model on WASM, as HaramBlur does.
- Every surface sends it pixels and gets back `{verdict, boxes:[{x,y,w,h,cls,score}]}` in image coordinates. The pixels are an ImageBitmap or RGBA bytes, sent over a MessagePort.
- **Cache:** keyed by a hash of the image bytes or URL plus the settings, held in memory and in an LRU JSON file in userData. Nothing new goes into the database.
- **Models:** they stay out of git (48 MB of binaries).
  - `scripts/modesty-models/prepare.mjs` decrypts them from the 0.6.14 copy into `resources/modesty-models/` (git-ignored).
  - Packaging ships that folder.
  - The dev app reads them from there.

### 2. Feed Clean Reader and article lists (first deliverable)

- Pictures start blurred, as today, so nothing flashes.
- Each picture goes to the engine. `clear` unblurs it. `face` blurs only the face boxes, padded about 20% to cover the headscarf. `nsfw` keeps the whole picture blurred.
- Click to reveal stays.
- The current "blur everything" behaviour remains as a fallback setting.

### 3. Integrated browser and Coursera

- BagLib's own preload content script is registered on the Feed and Courses sessions. It replaces the HaramBlur extension, which frees its 74 MB and avoids the extension-runtime problems.
- It does what HaramBlur's content script does:
  - pre-blurs `img`, CSS backgrounds and `video`;
  - sends the pixels to the engine;
  - applies whole or region blur;
  - samples video frames about once a second.
- The HaramBlur extension stays usable until BagLib's filter has matched it in tests, then it is turned off by default.

### 4. PDFs

- In `PdfNativeViewer`, after pdf.js renders a page, the page bitmap goes to the engine. The female-face boxes are covered with a blurred overlay.
- Covering only the page's image areas is a later refinement.

### 5. Settings

- One "Modesty filter" page with:
  - on/off;
  - blur women / blur men;
  - nudity;
  - strictness;
  - blur amount;
  - whole picture or face only;
  - click to reveal.
- Arabic and English.

## Phases

1. Engine plus model preparation, then a live accuracy check against HaramBlur's own verdicts on the same pictures.
2. Feed reader and lists.
3. Browser and Coursera content script.
4. PDFs.
5. Settings page, and removing the HaramBlur extension dependency.

Each phase is tested in Arabic and English with real files, then committed and tracked in Jira.

## Decision needed (hard gate: new dependency)

- Add `@litertjs/core` 2.6.0 (Google, Apache-2.0, about 47 MB unpacked, mostly WASM). It is the official LiteRT.js runtime, the same one HaramBlur 0.6 runs.
- Alternative: pull LiteRT's WASM out of the extension. Its JS wrapper is minified into `offscreen.js`, so this would be brittle.

## Per-book default in the reader (KEY-654, the user, 2026-12-12)

- **The user's decision:** Arabic books seldom have pictures of people, so the filter is **off by default for Arabic books**. English books, and magazines in any language, keep it on as before.
- **What counts as Arabic:** the book's recorded language (`ar`, `ar-…`, `ara`, "Arabic", "عربي…"); with no language recorded, a title written mostly in Arabic letters. A magazine is a work of type *periodical*.
- **The switch:** while the filter is on in Settings, the reader's ⋯ menu shows "Blur pictures of people in this book" / "Stop blurring pictures in this book". The choice is kept per book in the settings key `modesty.books.v1` (`{ [bookId]: boolean }`). There is no database field.
- **Effect:** with the filter off for a book, its pages and thumbnails in the reader are neither checked nor covered, and no background checking starts. Until the choices are read, the filter stays on, so a page is never shown uncovered by mistake.
- **Why it matters for reading:** a page whose pictures are not yet checked is covered whole by a blur. On scanned Arabic books, where each page is one picture, every page turn began blurred (part of KEY-650).
- **Not changed:** saving or exporting with covers (FileSaveUi) and the filter in other places (feed, browser, lectures).
- **Verified:** `scripts/reader-page-turn-live/` passes in Arabic and English UI. On the Arabic books the item offers "turn on" and no page turn is covered. On the English magazine it offers "turn off" and faces stay blurred. Switching saves the choice. Unit tests are in `tests/shared/modesty.test.ts`.
