# Rich note editor library research (KEY-243)

2026-11-14, Claude Code. This is research only: no dependency was added. Choosing a library is a major dependency, so the user must approve it before any work starts.

## What BagLib needs

Requirements from KEY-243 and the Notes epic (KEY-223):

- **Content:** rich text, images, tables, code, footnotes, links, references, cross-links, tags, aliases, backlinks, transclusion, nested blocks, callouts, embedded media, and search inside notes (`/Notes keyword`).
- **Direction:** mixed Arabic and Latin text, with the correct direction for each block.
- **Open formats (KEY-223):** notes are stored as Markdown text in `study_note_detail.content`. A library that needs JSON storage would need a schema change, which is a separate gate.
- **Existing editor features:** the current editor is CodeMirror 6 (`StudyNoteEditor.tsx`, about 540 lines). Everything below is built on it and would have to be ported to a new engine:
  - study-link autocompletion and relations;
  - paragraph anchors;
  - slash commands and slash search;
  - honorific expansion;
  - cards from lines;
  - the KEY-243 basics (`markdown-table.ts`, `text-direction.ts`).
- **Platform:** offline Electron, React 19, and a Next 16 static export.

## Candidates

All npm facts were checked on 2026-11-14 against registry.npmjs.org.

| Library | Engine | License | Latest npm release | Storage | Direction per block | Fit |
|---|---|---|---|---|---|---|
| **BlockSuite** (AFFiNE) | Web components, Yjs | MPL-2.0 (`@blocksuite/affine` lists MIT) | `@blocksuite/affine` 0.22.4 on 2025-07-01; `@blocksuite/presets` 0.19.5 on 2024-12-19 | Yjs snapshot; Markdown through a transformer | Not documented | **No** |
| **Editor.js** | Own engine | Apache-2.0 | 2.31.7 on 2026-09-17 | JSON blocks, no Markdown | One global `i18n.direction` setting | **No** |
| **BlockNote** | Tiptap / ProseMirror | Core MPL-2.0. XL packages (multi-column, PDF/DOCX/ODT export, AI) are GPL-3.0 or commercial (Business tier $195/month) | 0.57.0 on 2026-10-30 | JSON. Its docs call Markdown export "lossy" | RTL work in progress: PRs #3333 and #3334 opened 2026-11-11 | Possible, but would need JSON storage |
| **Milkdown** (+ Crepe UI) | ProseMirror + remark | MIT | 7.23.0 on 2026-10-27 | **Markdown-native** | None built in (feature request #1438 closed 2024-07-22); needs a `dir` plugin | Best true WYSIWYG for Markdown |
| **Tiptap v3** | ProseMirror | MIT (Pro extensions paid) | 3.34.0 on 2026-11-13; official `@tiptap/markdown` 3.34.0 (since 2025-10) | JSON or HTML; Markdown through an extension | **Built in since 3.11**: `textDirection: 'auto'` plus per-node `setTextDirection` | Strong toolkit; the block UI is assembled by hand |
| **Lexical / MDXEditor** | Lexical | MIT | lexical 0.53.0 on 2026-10-28; MDXEditor 4.5.0 on 2026-11-02 | Lexical JSON; MDXEditor is Markdown-native | Not verified here | Possible, less proven for this case |
| **Plate**, **Yoopta** | Slate | MIT | Plate 53.5.2 on 2026-10-30; Yoopta 6.0.5 on 2026-05-11 | JSON | Not verified | No clear advantage |
| **CodeMirror 6 live preview** (current engine) | CodeMirror 6 | MIT (already installed) | `@codemirror/view` 6.43.15 (installed) | **Markdown is the source** | Built in: `EditorView.perLineTextDirection` plus BagLib's `text-direction.ts` | **Recommended** |

## Findings

### Verified
- **BlockSuite's npm releases stopped:** the last was in July 2025. The GitHub repo is still active (last push 2026-11-11, not archived) but describes itself as early stage. AFFiNE builds it from source, so using BlockSuite outside AFFiNE means an old package or vendoring a moving codebase. It is also not Markdown-native, and its RTL handling is not documented.
- **Editor.js** stores JSON blocks, has no Markdown storage, and sets direction once for the whole editor.
- **BlockNote:**
  - Its own docs mark Markdown export as lossy and recommend JSON for storage.
  - Multi-column and the document exporters are GPL-3.0 or commercial.
  - Its RTL layout fixes are still open PRs.
- **Milkdown** reads and writes Markdown through remark, so the stored format stays the same. Direction per block is not built in.
- **Tiptap 3.11+** has built-in direction control (global `auto` plus per-node commands) and an official Markdown extension.
- **The CodeMirror ecosystem** already has MIT live-preview and table pieces: `codemirror-live-markdown` 0.5.1-alpha and `@markwhen/codemirror-tables` 0.1.1. Both are young, so they are reference material rather than dependencies.

### Hypotheses (not tested)
- A CodeMirror live preview can cover everything on the KEY-243 list with decorations and widgets. Widgets would render tables, images, callouts, embeds and transclusion, and syntax would hide away from the cursor line.
  - Risk: editing inside a table. Obsidian's own preview shows the table's source when the cursor enters it.
- Milkdown plus a ProseMirror `dir` attribute plugin can give the right direction per block. A Tiptap `textDirection` pattern could be ported.
  - Risk: every CodeMirror feature listed above must be rewritten as a ProseMirror plugin, and Markdown round-tripping of BagLib's own syntax (study links, paragraph anchors) must be proven with tests.

## Recommendation

1. **Preferred: CodeMirror 6 live preview, with no new major dependency.**
   - Markdown stays the stored format, so there is no schema change and the open-formats goal holds.
   - All existing editor features keep working.
   - Direction per line is already supported by CodeMirror and BagLib.
   - Build it in slices: headings, emphasis, links and lists; then tables (using `markdown-table.ts`); images and embeds; callouts; footnotes; transclusion widgets.
2. **If the user wants a Notion-style block editor (drag handles, block menus):** use **Milkdown (Crepe)**, not BlockNote. It is MIT and Markdown-native.
   - It needs a direction plugin and a port of the CodeMirror features.
   - Approval needed: one major dependency family (`@milkdown/*`, which brings in ProseMirror and remark).
3. **Rejected:**
   - BlockSuite: stale npm releases, not Markdown-native.
   - Editor.js: JSON only, one direction for the whole editor.
   - BlockNote: lossy Markdown means a JSON storage change, its key features are GPL or commercial, and its RTL work is unfinished.

## Open questions
- Does the user want true WYSIWYG blocks (drag handles), or is Obsidian-style live preview enough?
- If Milkdown: run a one-day spike in a worktree to prove the Markdown round trip of BagLib's syntax and the per-block `dir` with real Arabic notes, before approving the dependency.

## Sources
- BlockSuite: https://github.com/toeverything/blocksuite
- Editor.js: https://github.com/codex-team/editor.js and https://editorjs.io/i18n
- BlockNote: https://www.blocknotejs.org/pricing, https://www.blocknotejs.org/docs/features/export/markdown and https://github.com/TypeCellOS/BlockNote/issues?q=rtl
- Milkdown: https://github.com/Milkdown/milkdown/issues?q=rtl
- Tiptap: https://tiptap.dev/docs/examples/basics/text-direction
- CodeMirror live preview: https://github.com/segphault/codemirror-rich-markdoc, `codemirror-live-markdown` and `@markwhen/codemirror-tables` on npm
- npm registry metadata for every package in the table, read on 2026-11-14

---

# Part 2: a research and book-writing editor (2026-11-14, Claude Code)

## What changed

The user clarified the goal: two editors, not one.

1. **Quick notes:** stay simple, and keep the CodeMirror editor (Part 1's recommendation stands for notes only).
2. **Research and book writing:** a full editor with Word's depth and Notion's ease, for researchers, editors and authors, with every BagLib source available inside it. The user is leaning towards AFFiNE, BlockNote and Editor.js for their layout. AFFiNE is the favourite, partly for its AI.

Figma board references: Obsidian, Maktabook, Zotero, Logseq, OneNote, NotebookLM, Word & Excel, Figma. The user marked Maktabook and Logseq as favourites. Earlier research notes for each are in `docs/features/<name>.md`.

## What an author or researcher needs (from those references)

| Need | Comes from | BagLib today |
|---|---|---|
| Blocks: slash menu, drag handles, nested blocks, callouts, toggles | Notion, Logseq | Missing (notes are plain Markdown) |
| Insert an ayah, ayah range or hadith with its reference; honorifics expand as you type | Maktabook | Typed `quran:` / `sunnah:` links, honorific expansion |
| Citations from any library book, with page, and a bibliography in a chosen style | Zotero, Word | `book:` links, Work → Edition → Source metadata |
| Drag a highlight or annotation from the reader into the text, with a link back | Zotero | Study annotations in the database |
| Footnotes and endnotes, table of contents, heading numbering, styles | Word | Missing |
| Page layout (A4/B5), headers, footers, page numbers, page breaks, print and PDF | Word | Electron `printToPDF` is available |
| Comments, suggestions and track changes, version history | Word, Notion | Note history and comment threads |
| Block references and embeds, backlinks, graph | Logseq, Obsidian | Backlinks, `![[…]]` embeds, knowledge graph |
| Canvas or whiteboard beside the text | AFFiNE, Figma, OneNote | Study boards (KEY-244) |
| AI grounded in your own sources, with citations | NotebookLM | BYOK AI plan (`feature - BYOK AI Research Assistant and Translation.md`) |
| Export to DOCX, PDF and Markdown | Word, Maktabook | Partial |
| Arabic and English mixed, right direction per block, Arabic book typography | all | Per-line direction helpers |

## AFFiNE, checked in detail

- **Licence:** the community edition is MIT; BlockSuite is MPL-2.0. Fine for BagLib.
- **Embedding its editor:**
  - BlockSuite's guide installs `@blocksuite/presets@canary`, `blocks@canary` and `store@canary`, which are daily builds. The guide warns it is "still under rapid development".
  - The last stable npm releases are old: `@blocksuite/affine` 0.22.4 on 2025-07-01 and `presets` 0.19.5 on 2024-12-19.
  - AFFiNE builds a copy of BlockSuite inside its own monorepo.
  - So BagLib would either pin a daily build or vendor a fast-moving codebase.
- **RTL:**
  - Issue #8966 "RTL Text Direction Support" has been open since 2024-11-29.
  - The first groundwork landed on 2026-11-08 (a Radix `DirectionProvider`, PR #15214).
  - Per-block `dir=auto` (PR #15215) is not confirmed merged.
  - A May 2026 report says Arabic typed in AFFiNE stays left-aligned (issue #14955, closed as a duplicate).
- **AI is not unlimited, and it does not come with the editor:**
  - AFFiNE AI is a cloud service: 10 free tries, then $8.9 a month billed yearly.
  - "Unlimited" applies to early subscribers only, and the page says "Restrictions will be adjusted later on".
  - It runs on AFFiNE's servers through third-party AI vendors.
  - Self-hosted AFFiNE says AI is "not ready for selfhost" and needs your own provider API key.
  - Embedding BlockSuite in BagLib brings none of that AI. BagLib's own planned BYOK AI (local Ollama or any key) is the way to get unmetered AI.
- **Authoring depth:** excellent documents plus an edgeless whiteboard and databases. No Word-level page layout or track changes was found (not exhaustively checked).

## Options for the research and book editor

| | BlockNote | AFFiNE / BlockSuite | Tiptap v3 (+ Pages) | Editor.js |
|---|---|---|---|---|
| Notion-style ease out of the box | Yes | Yes, the most polished | Assembled by hand | Partly |
| Engine and extensibility | Tiptap/ProseMirror, so any Tiptap extension can be added | Own block engine, web components | ProseMirror | Own |
| Stable releases | 0.57.0, 2026-10-30 | Daily canary only | 3.34.0, 2026-11-13 | 2.31.7, 2026-09 |
| RTL / mixed direction | Core RTL PRs #3333 and #3334 opened 2026-11-11; Tiptap 3.11+ has `textDirection: auto` | Groundwork only (see above) | Built in | One direction for the whole editor |
| Word features (footnotes, pages, DOCX) | Page-break block. DOCX/PDF/ODT exporters are GPL-3.0 or commercial. Footnotes and TOC not built in | Not found | Tiptap Pages (Pro, paid from $49/month) has pages, headers, footers, footnotes and DOCX | No |
| Licence | Core MPL-2.0; "XL" packages GPL or $195/month | MIT / MPL-2.0 | Core MIT, Pro paid | Apache-2.0 |
| Whiteboard | No | Yes | No | No |

## Recommendation

- **Two editors on two engines:**
  - **Notes** stay on CodeMirror. They are light, Markdown-based and already work.
  - **Research and books** get a block editor that stores structured JSON per manuscript and exports to Markdown, DOCX and PDF.
- **Engine for research and books: BlockNote.**
  - It is the only candidate that gives Notion-style ease now, on a stable, released engine.
  - Because it sits on Tiptap, Word features can be added as normal Tiptap extensions:
    - footnotes, citations with bibliography, table of contents, heading numbering;
    - BagLib blocks: ayah, hadith, poetry verse, book citation and reader highlight.
  - PDF comes from Electron's `printToPDF`. DOCX can come from the MIT `docx` library, so the GPL or paid XL exporters are not needed.
- **AFFiNE:**
  - Take it as the design reference for layout, page and whiteboard modes, and how its AI panel behaves.
  - Don't embed it yet: there are no stable releases and RTL is unfinished.
  - Re-check when BlockSuite publishes stable releases and #8966 closes.
- **AI:** build the BYOK AI plan into the editor (summarise, rewrite, cite from BagLib sources, NotebookLM-style answers grounded in your library). Local models make it free with no limits.

## Gates before any code

1. **New entity:** a manuscript or research project (with chapters or documents) stored as editor JSON. This is a schema approval.
2. **New dependency:** `@blocknote/core` and `@blocknote/react`, plus a UI package (they bring in Tiptap and ProseMirror). This is a dependency approval and a download.
3. **Spike first:** 2 days in a throwaway worktree, with nothing committed. Run BlockNote and BlockSuite side by side on real Arabic and English text and check:
   - direction per block;
   - an ayah block;
   - a footnote;
   - DOCX and PDF output.

   Decide from what the spike shows.

## Sources (Part 2)
- AFFiNE: https://github.com/toeverything/AFFiNE, https://affine.pro/pricing and https://affine.pro/ai
- AFFiNE self-hosted AI: https://docs.affine.pro/self-host-affine/administer/ai
- AFFiNE RTL: https://github.com/toeverything/AFFiNE/issues/8966 and https://github.com/toeverything/AFFiNE/issues/14955
- BlockSuite quick start: https://blocksuite.io/guide/quick-start.html
- BlockNote: https://www.blocknotejs.org/pricing and https://www.blocknotejs.org/docs/features/export/odt
- Tiptap Pages: https://tiptap.dev/docs/pages/getting-started/overview and https://tiptap.dev/pricing
- npm registry metadata, read on 2026-11-14

---

# Part 3: can AFFiNE be the main research editor? (2026-11-14, Claude Code)

## Why the user prefers AFFiNE

- **Page and edgeless canvas on the same document.** One use: BagLib could lay out a page's sources automatically, with ayahs in one area, hadith in another and poems in a third.
- **Kanban** through the database block.
- **A Figma-like whiteboard** for brainstorming and organising sources.
- **AI:** the user will bring their own key.
- **RTL:** the user expects Ctrl+Shift to switch direction, and since the code is open source, anything can be changed.
- **Maintenance:** the user pointed to v0.27.4 as proof the project is maintained.

## Verified (GitHub API and the AFFiNE canary source, read on 2026-11-14)

### Maintenance and releases
- **v0.27.4 was published on 2026-08-18.** The October release the user remembers is `v0.27.5-beta.2`, published on 2026-10-26.
- **Canary builds** come out every few days (latest: 2026-11-13). The repo has 74.5k stars and was last pushed on 2026-11-13.
- **Conclusion:** AFFiNE itself is actively maintained.

### How the editor can be embedded
- The editor now lives inside the AFFiNE monorepo under `blocksuite/`. The `@blocksuite/affine` package there is at version 0.27.5.
- **npm is stale:** the newest published version of every `@blocksuite/*` package is 0.22.4, from 2025-07-01.
- So a current editor means building from AFFiNE's source at a pinned tag, either as a vendored subtree or a fork.
- `@blocksuite/affine` has 69 dependencies (including Lit and Yjs). The whole repo is about 450 MB of git history.

### Licences
- **`blocksuite/` (the editor):** MIT. Free to use and change.
- **`packages/backend` (the server):** AFFiNE's Enterprise Edition licence, which is not open source for production use. This is where AFFiNE's AI and BYOK live.
- **What that means for AI:** BYOK is a server feature, and the v0.27.4 notes call it "experimental". BagLib cannot reuse AFFiNE's AI code. It would use its own BYOK AI with the user's key, which fits the user's plan.

### What the editor already has (from the folder layout)
- **Blocks:** attachment, bookmark, callout, code, database (table and kanban views via data-view), divider, edgeless text, linked-doc embed, embeds, frame, image, latex, list, note, paragraph, surface (whiteboard), surface reference, table.
- **Inline elements:** comment, **footnote**, latex, link, mention, reference.
- **Panels and widgets:**
  - outline (a table-of-contents side panel) and frame panel;
  - slash menu, drag handle and linked-doc picker;
  - edgeless toolbar, auto-connect and note slicer.
- **Modes:** `DocMode = 'edgeless' | 'page'`.

### Word-level features compared with BlockNote

| Feature | AFFiNE (BlockSuite) | BlockNote |
|---|---|---|
| Footnotes | **Partly.** An inline footnote exists, but it is a numbered *reference chip* whose reference is a doc, URL or attachment (built for AI-answer citations). It has no footnote text at the bottom of the page and no endnotes. | None built in |
| Citations with bibliography | **The footnote chip is a good base for citations.** It could gain a new reference type for `quran:`, `sunnah:` or `book:`. No bibliography block exists. | None built in |
| Table of contents | **Outline side panel exists.** There is no TOC block to insert inside the document. | None built in |
| Ayah / hadith insert from the slash menu | Not built in. The slash menu can be extended and custom blocks can be added (Lit component, model schema and adapters). | Not built in. Custom slash items and blocks are supported (React). |
| Page layout and pagination, DOCX | Not found | Page-break block only; DOCX is GPL or paid |
| Whiteboard, page/edgeless switch, kanban | **Yes** | No |

**Conclusion on features:** for footnotes, citations and table of contents, AFFiNE is level with or ahead of BlockNote. The footnote chip and outline panel already exist, and BlockNote has neither. Neither editor has Word-style page footnotes, a bibliography, or ayah and hadith insertion, so BagLib builds those either way.

### RTL
- **The fix for direction per block is small and ready:**
  - PR #15215 "per-block automatic text direction (dir=auto)" adds `dir="auto"` to the paragraph and list block containers and switches their CSS to logical properties.
  - It touches 4 files with 12 additions.
  - It is **open, not merged** (created 2026-07-10, updated 2026-11-02).
- **Other RTL work:**
  - #15214 (Radix DirectionProvider) was merged on 2026-11-08.
  - #15216 (logical-properties codemod) was closed without merging.
- **Known gaps** listed in PR #15215 itself:
  - horizontal auto-scroll assumes left-to-right;
  - the heading collapse icon needs an RTL override.
- **Why Ctrl+Shift alone is not enough** (inferred, to be confirmed in the spike):
  - Chromium's Ctrl+Shift sets `dir` on the contenteditable element. That change is not saved in the document model, so it is lost when the block re-renders and does not reach exports.
  - PR #15215's notes say `dir` on the contenteditable gives the wrong result. It has to go on the block container.
  - The right fix: apply #15215, then add a saved per-block direction override (a block property) that Ctrl+Shift sets. This is a change in BagLib's copy of the editor.

## Revised recommendation

**AFFiNE's editor (BlockSuite) can be the main research and book editor.** The user's priorities (page and edgeless on one document, whiteboard, kanban, auto-arranged source groups) are things only BlockSuite has. It also overlaps with study boards (KEY-244). The trade-offs:

- **Building from source:** BagLib builds BlockSuite from a pinned AFFiNE tag (v0.27.4, or v0.27.5 once stable), carries its own patches (RTL, BagLib blocks) and updates them by hand at each tag.
- **Unstable APIs:** the APIs change between versions ("rapid development").
- **Size and stack:** a large dependency set, and Lit web components inside the React app.
- **Storage:** documents are Yjs. A manuscript would be stored as a Yjs snapshot, which needs a new entity (schema approval). Markdown, HTML and DOCX export would go through adapters.

**BlockNote stays the fallback** if the spike shows the BlockSuite build or RTL is too costly.

## Spike plan (needs approval: a download of about 450 MB of git history or a tag tarball, plus a dependency install)

Work in a throwaway worktree, with nothing committed:

1. Build `blocksuite/` from tag v0.27.4 and mount the page/edgeless editor in a BagLib Electron page, offline.
2. Apply PR #15215 and check Arabic, English and mixed paragraphs, lists and headings, including caret movement and selection.
3. Add one custom block (an ayah card from `quran:hafs:2:255`) and one slash item that searches ayahs.
4. Extend the footnote chip with a `quran:` reference type.
5. In edgeless mode, place three groups automatically (Quran, Sunnah, poetry).
6. Export to Markdown and HTML, and save and reload a Yjs snapshot.

Each step records pass or fail. Then decide between BlockSuite and BlockNote.

## Sources (Part 3)
- AFFiNE v0.27.4 release notes: https://github.com/toeverything/AFFiNE/releases/tag/v0.27.4
- GitHub API: AFFiNE releases list, repository metadata, PRs #15214, #15215 and #15216
- Raw source on the canary branch: `LICENSE`, `packages/backend/server/LICENSE`, `blocksuite/affine/{blocks,inlines,fragments,widgets}`, `inlines/footnote/src/footnote-node/footnote-node.ts` and `model/src/consts/doc.ts`
- npm registry: `@blocksuite/*` dist-tags (newest 0.22.4 on 2025-07-01)

---

# Part 4: AFFiNE (BlockSuite) spike results (2026-11-14, Claude Code)

The user approved the spike ("Yes, run the spike"). Midway they added: **the research editor should be an optional component of the BagLib installation.**

## Setup (all outside the BagLib repo; nothing committed)

- **Source:** the AFFiNE v0.27.4 tag tarball (73 MB, 12,644 files), extracted to `D:\Ammar\Projects\Baglib\spike\affine-src\AFFiNE-0.27.4`.
- **Install:** only the playground workspace, using the repo's bundled Yarn 4.18.0 with install scripts disabled (`enableScripts: false`) and the Yarn cache kept in `spike\yarn-global`.
  - Result: 559 packages, an 86 MB download, 316 MB of `node_modules`, 45 seconds.
  - Node 24 worked even though AFFiNE asks for Node 22.
- **Build:**
  - A spike Vite config (`vite.spike.config.ts`) and entry page (`baglib.html`, with the Google Fonts links removed). The hot-reload plugin was left out because it needs a root dev dependency.
  - `react/jsx-runtime` points to a stub, because `@blocksuite/icons` ships React icons the editor never uses.
  - Build time: 23 seconds. Output: a 27 MB folder with a 6.8 MB main script (1.9 MB gzip). **That size suits an optional install component that loads on demand.**
- **Runner:** `spike\runner\main.cjs`, run by BagLib's own Electron.
  - It serves the build from a custom `spike://` protocol and **cancels every network request**.
  - It runs a scenario script and saves screenshots and `result.json`.
- **Spike app:** `blocksuite/playground/apps/baglib`, a copy of the starter app with BagLib's additions in `apps/baglib/baglib/`.

## Results

| Step | Result | Evidence |
|---|---|---|
| 1. Editor runs offline in BagLib's Electron, in page and edgeless modes | **Pass.** 0 console errors. | `spike\shots\s1-page.png` and `s1-edgeless.png` |
| 2. Arabic/English direction with PR #15215 applied | **Pass.** Before the patch every block was `ltr`, with Arabic stuck to the left. After it, Arabic h1, paragraphs, quote, mixed Arabic-first text and the bulleted list are `rtl` and right-aligned, with the quote bar and bullet on the right. English and English-first mixed text stay `ltr`. Home/End and typing land at the logical start and end of an Arabic line. | `shots\before\`, `shots\after\s2-typed.png` |
| 3. Ayah block plus slash search | **Pass.** `/ayah` and `/quran` show the BagLib item. The search box finds `2:255` by reference and «قل هو الله احد» by words without diacritics. Enter inserts `baglib:ayah` cards that are RTL and carry `quran:hafs:2:255` and `quran:hafs:112:1`. | `shots\s3\s3-inserted.png` |
| 4. Quran citation as a footnote | **Pass.** `/cite` inserts numbered footnote **1**, stored as `{type:'url', url:'quran:hafs:2:255', title:'البقرة ٢٥٥', description:<ayah>}`. Hovering shows the popup with the ayah. Clicking passes `quran:hafs:2:255` to BagLib's handler (`FootNoteNodeConfigExtension.onPopupClick`). **No change to AFFiNE's schema was needed.** | `shots\s4\s4-popup.png` |
| 5. Automatic arrangement on the canvas | **Pass.** One call classifies the page's blocks and moves them into three notes inside titled frames: السنة on the left, الشعر in the middle, القرآن on the right. Page mode keeps the same blocks, so it is one document in two views. | `shots\s5\s5-edgeless.png` |
| 6. Export and save/reload | **Pass, with gaps.** A JSON snapshot (1,768 bytes) reloads into a new document with identical blocks, the `quran:` footnote and the ayah block. Markdown export carries the heading, the mixed paragraph, the citation as `[^1]`, the list, and (after adding an exporter) the ayah as `> ﴿…﴾ [[البقرة: ٢٥٥]](quran:hafs:2:255)`. | `shots\s6\result.json` |

## Gaps found (all fixable inside BagLib's copy)

1. **Fonts load from a CDN.** Edgeless text loads Inter, Poppins and Kalam from `fonts.cdnfonts.com`, and these requests were blocked. BagLib must bundle them and point the font config at local files. The playground's debug toolbar also loads Shoelace icons from jsDelivr, but that toolbar is not part of the editor.
2. **Saved direction override.** PR #15215 sets the direction from the first strong letter, so an Arabic paragraph that starts with an English word comes out LTR. Add a saved per-block direction property, set by Ctrl+Shift.
3. **HTML export has no `dir` attributes.** Arabic would render LTR in exported HTML. Patch the HTML exporter to write `dir="auto"` or `dir="rtl"`.
4. **Exporters for BagLib blocks.** The ayah block is dropped from Markdown and HTML until it has an exporter; the Markdown one is proven to work. Footnote definitions export as raw JSON, so BagLib needs its own readable footnote format (for example "البقرة ٢٥٥ — quran:hafs:2:255").
5. **Small RTL polish:**
   - frame titles sit at the frame's left corner;
   - in an RTL paragraph the slash menu opens at the left edge;
   - PR #15215's own notes list horizontal auto-scroll and the heading collapse icon.
6. **Synthetic typing in tests.** Electron's `sendInputEvent` cannot produce keydown for Arabic characters, and the slash menu filters on keydown. So `/آية` could not be automated. A real Arabic keyboard fires keydown; check by hand in the build.
7. **Moving blocks:** `moveBlocks` needs contiguous blocks, so arrange moves one block at a time.

## Conclusion

AFFiNE's editor (BlockSuite v0.27.4) **works as BagLib's research and book editor**:

- it runs offline in BagLib's Electron;
- Arabic direction is fixed by a 12-line patch;
- BagLib blocks, slash commands and Quran citations plug in through public extension points, with no fork of AFFiNE's schema;
- the page and canvas views stay one document;
- documents save and reload as JSON.

The remaining work is integration, not feasibility:

- bundle the fonts;
- add the direction override;
- add HTML `dir`;
- write exporters for BagLib blocks;
- add hadith, poetry-verse and book-citation blocks;
- connect the search boxes to BagLib's real Quran, Sunnah, poetry and library IPC.

## How it would ship as an optional component

- **Separate bundle:** the editor is its own Vite build (about 27 MB), loaded only when the research editor is opened. It is not part of the main Next.js bundle.
- **Optional installer component:** the NSIS installer offers it as an optional section (or a later in-app download).
- **When it isn't installed:** BagLib hides the research editor entry, and quick notes keep using CodeMirror.

## Gates still open

1. **Storage:** a new manuscript entity holding the editor's JSON snapshot. This is a schema approval.
2. **Build path:** vendor AFFiNE's `blocksuite/` at a pinned tag (MIT) with BagLib's patches, or keep an external build step. This is a dependency and architecture approval.
3. **Installer:** the NSIS optional component.

## Spike files (local, not committed)

- AFFiNE source, the spike app and the patch: `D:\Ammar\Projects\Baglib\spike\affine-src\AFFiNE-0.27.4` (PR #15215 applied).
- Scenario scripts: `D:\Ammar\Projects\Baglib\spike\runner\s1-mount.cjs`, `s2-rtl.cjs`, `s3-ayah.cjs`, `s4-cite.cjs`, `s5-layout.cjs`, `s6-export.cjs`.
- Screenshots and results: `D:\Ammar\Projects\Baglib\spike\shots`.
- Logs: `D:\Ammar\Projects\Baglib\spike\install.log` and `build.log`.

---

# Part 3: Can quick notes reuse AFFiNE's rich text? (2026-11-26, Claude Code, KEY-472)

**Question (user):** take the rich-text part of the AFFiNE editor BagLib already has, without downloading or duplicating any dependency, and say if that is harder or needs running it from the start.

**Verified findings:**
- BagLib's research editor is a separately built, static BlockSuite v0.27.4 bundle (`research-editor/dist/`, 9.7 MB). Its own Yarn and Vite toolchain lives outside the root app.
  - It is served through the `editor://` protocol in its own page.
  - It is an optional install component (gate R4).
- Its documents are BlockSuite (Yjs) documents, not markdown. Quick notes and every other BagLib note are markdown (`study_note.content`).
- BlockSuite's rich text is built from Lit web components and Yjs. None of these packages is a dependency of the root renderer (Next.js and React 19).

**Conclusion:** reuse is not possible within the user's condition.
- **Option 1, embed the research editor page in each quick note.**
  - Every note box would start a full BlockSuite editor.
  - It works only where the optional component is installed.
  - It needs a markdown ⇄ BlockSuite conversion that loses information.
- **Option 2, import BlockSuite's rich-text packages into the main app.**
  - This adds `lit`, `yjs` and `@blocksuite/*` to the root dependencies. That is a new dependency family, duplicating the research editor's copy.

**What was done instead (no new dependency):** quick notes now use a "never" reveal mode in the CodeMirror live preview.
- Marks are always hidden and are atomic: the cursor steps over them, and Backspace removes a whole mark.
- Formatting is applied from the toolbar, the selection bubble, the Format menu or typed Markdown shortcuts, which hide as soon as they are complete.
- **Limit:** pressing Backspace against a hidden closing mark removes that mark only, so its opening mark then shows. Use the bubble or toolbar to remove formatting.
