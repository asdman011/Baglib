# Idea: Ayah and Book Connection Galaxy

**Status:** idea only, recorded 2026-11-24 from the user's description. Nothing is designed or built. It needs a lot of work on layout and UX before any implementation.
**Jira:** KEY-459. **Recorded by:** Claude Code. **Related:** KEY-252 (munasabah: frequency by root and lemma, and source lines on connections), the research editor mind maps (KEY-364 / ADR-016), `docs/legal/Legal and Licensing Risks.md` §7.
**Called by the user:** a major feature for the Quran, and later for books too.

---

## 1. The picture in the user's head

The user's picture is a **galaxy of information**, like neurons. One item sits in the centre with many links going out to everything related to it.

**Visual reference shared by the user:** the Open Syllabus "Anthropology" map, a network of the 800 texts most often assigned together in anthropology syllabi. What the user wants from it:
- **Dark, space-like background** with glowing nodes. The overall shape looks like a galaxy or a brain.
- **Node size = importance** (how often a title is assigned). Large white circles for the central works, many small ones around them.
- **Position and line thickness = how strongly two items are connected** (how often they are assigned together). Closely related items cluster; thicker lines join stronger pairs.
- **Colour = subfield.** Red, purple, orange, blue, green and teal regions show groups that link strongly within themselves. Lines between regions keep their colours, so you can see how one field reaches into another.
- Labels sit on the nodes: title plus author, small for minor nodes.

The user wants this look, a **"galaxy of informations"**, inside BagLib.

## 2. For the Quran

### 2.1 Everything about one ayah
Focusing on an ayah shows it in the centre, linked to everything BagLib knows about it:
- tafsirs (each installed tafsir's comment on it);
- hadith related to it;
- the Arabic of the words: roots, lemmas, morphology and grammar (*i'rab*);
- themes and topics (QUL ayah themes and topics);
- similar ayahs (mutashabihat);
- the user's own notes, highlights and cards on it;
- anything else related to it.

The user called this a "magical view".

### 2.2 Ayah-to-ayah connections (munasabah and links across the Quran)
- Some ayahs connect to other ayahs across the Quran.
- The focused ayah is **"taken out"**: it leaves the page and moves to the centre. Lines then run from it to the ayahs it connects to, wherever they are in the Mushaf.
- **The change from normal reading to this view should be cinematic**: a smooth movement out of the page into the galaxy and back. It should not feel like opening a dialog.

### 2.3 Whose connections are shown
- **My insights only:** the links the user made ("I put a link between this ayah and this ayah").
- **Other people's insights**, later: seeing links that others have made.
- Also scholarly sources (a tafsir that cites another ayah, munasabah books) and automatic suggestions. Each must be clearly labelled by source.

### 2.4 The user's concern: misguidance ⚠️
The user is concerned that **some people will make very bad decisions about connecting ayahs**, and does **not want them to misguide others**. Any shared-insights feature must deal with this before it is built. Starting points to discuss (none decided):
- Personal links are private by default.
- Every link shows where it came from: the user, a named scholar or book with a citation, an automatic suggestion, or another user.
- Other people's links stay separate from scholarly ones and are never mixed in without a label.
- Possibly a review or curation step, trusted contributors, reporting, and hiding weak links.
- Automatic suggestions (shared roots, topics, similar wording) are suggestions, never presented as munasabah scholarship. KEY-252 already says munasabah needs a citable source.
- Legal side: hosting other people's content brings moderation and takedown duties (`docs/legal/Legal and Licensing Risks.md` §7).

## 3. For books

The same visual inside and between books:
- **Links between books** (one book cites, explains or answers another).
- **Automatic links inside a book**: "this author is talking about this part; he explained it earlier". BagLib finds earlier passages that explain the current one and links back to them.
- **A highlighted passage with resources in its comment:** when the user mentions several sources in a comment on a passage, switching from normal reading to the galaxy view puts **that passage in focus, with every mentioned resource connected to it**. The user described this as "a cinematic view".
- Like the research editor's mind maps, but **more advanced and automatic**. The user must still be able to **change it**: add, remove or re-link, and move nodes.

## 4. Principles taken from the user's words

1. **Automatic first, editable always.** BagLib builds the graph from what it knows; the user can change any part.
2. **Focus and transition.** One item in the centre; a smooth, cinematic move between reading and the galaxy.
3. **Clear sources.** Every link shows where it comes from.
4. **Personal by default.** Sharing comes later and only with safeguards against misguidance.
5. **Works for Arabic and English**, RTL and LTR (project rule).

## 5. Open questions for later

- Which data exists for each link type, and which still needs a source (munasabah)?
- How do we lay out hundreds of nodes and keep them readable (clusters, zoom levels, labels)? How does it work on a small window?
- Is it stored as a new link table? That needs approval (a new DB entity), or it could reuse the research editor's documents.
- Rendering technology: WebGL or canvas for large graphs. A new dependency needs approval.
- Fit with the AI principles (KEY-434): automatic links must support learning, not replace it.
