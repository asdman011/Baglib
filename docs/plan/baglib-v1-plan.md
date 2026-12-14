# Baglib version one: three weeks to ship

Dec 13, 2026 · @Ammar

**Status: plan agreed with Ammar on 13 December 2026.**

Ship Baglib version one on **Wednesday 30 December**, with Thursday 31 December kept free as a spare day. Version one is the calm daily loop from the roadmap: open the app, read today's pages, review today's cards, with the Quran always on the main screen.

The shape is the one you set: build this week, use it yourself every morning, then fix and ship. From 14 December, any new idea goes into Jira as "later" and doesn't get built this month.

## 1. What ships this month

1. **Setup, onboarding, then your first books:** the normal setup the app already has (language, folder, packs), a few short screens on what Baglib does for you, then importing what you need now (books, and courses, lectures or other material if you have them), ending on the Today screen with the Quran and the Sunnah beside it (KEY-669). The first time you open the Quran, Sunnah, reader or review, a short guide explains it (KEY-670). While the library is empty, Today asks you to add books to start reading, build the habit and organise your day (KEY-671). No account, and onboarding doesn't ask how much time to give each item: you can set that in the to-do list if you want.
2. **Today screen:** the fixed Quran card (KEY-644, done on 12 Dec), the stack of books to read today with your top-priority book on top, and the cards due today.
3. **Hadith of today card:** the card only, on Today, from one collection of authenticated hadith. The daily notification waits.
4. **Paginated reader for PDF and EPUB:** the blurry page flash is fixed (KEY-650, done 12 Dec). The errors when scrolling fast (KEY-652) still need fixing.
5. **Highlight to card:** highlights save quietly. A small button or the three-dot menu on a highlight opens a small popup: what you selected goes on the back and you write the front, or you pick a cloze card that hides a few words (KEY-651).
6. **Daily review of due cards:** the memorisation screen works again (KEY-653, fixed and reviewed on 12 Dec, 3498 of 3499 tests passing).
7. **Everything already built ships too:** Feed, Book Scanner, research editor, notes and graph views, the full Anki deck screens, poetry and the other panels stay visible in version one as they are. Only new work on them waits.
8. **An installer a friend can run on their own,** in Arabic and English, tested on a fresh profile.

**Cut first if a week runs late:** the two bars per book (Read and Retained) and the roadmap's "one open question" block on Today, then the first-use guides for Sunnah and review (keep the Quran and reader guides). Ship without them unless they already work.

**Not in version one:** AI-made cards (you set these for a later phase), automatic cards from highlights, highlights resurfacing on the dashboard, a "Just save / Ask me each time" setting, and any notifications.

**Design rule for every screen (13 Dec):** each screen gets one standout element, and the rest stays quiet around it, so Baglib feels distinctive instead of crammed. Clear spacing and a strong heading carry it; your current colours and fonts stay. The standout element on each version-one screen: the Quran card on Today, the page on the reader, the card being reviewed, the selected text in the highlight popup, and one message per onboarding screen.

## 2. Open tickets: ship now or later

The Baglib Jira project has about 145 open tickets. Nine belong to version one, plus three new onboarding tickets. The rest wait.

### Ship now

- **KEY-651, what highlights do:** decide it this week, as the version-one behaviour above, because highlight to card can't be built until it's settled.
- **KEY-652, errors when scrolling fast:** the reader is the heart of the daily loop. Capture the error text first, then fix.
- **KEY-645, hadith of today:** the card only, since the notification needs a time setting and a choice of collection.
- **KEY-646, dashboard as the starting point:** only the Quran, book stack and due-cards parts. The courses and feed cards wait.
- **KEY-591, smaller installer (about 160 MB lighter):** a friend downloads it, so size matters. The ticket waits on your yes.
- **KEY-546, hidden window when started from Antigravity:** it's built and in review, and the one failing test in the suite is the window-visibility test, so close it out.
- **KEY-621, 4.6-second freeze at start:** only if it shows in the packaged build, because a frozen first screen breaks the first minute.
- **Reader and review work already in review (KEY-513, KEY-514, KEY-515, KEY-519, KEY-520, KEY-521, KEY-535):** these are already in the code you ship. Check them as you use the app each morning, and hide any that get in the way.
- **KEY-230, PDF and OCR tools in the installer:** only the check that the packaged reader opens PDFs without those tools. The full engine bundling waits.
- **KEY-669 to KEY-671, setup, onboarding and the empty-library prompt (new, 13 Dec):** a new user needs to know what Baglib does and to add books before the daily loop works. They build on the first-run guide that already exists (KEY-307) and sit under the Onboarding Epic (KEY-523), whose tailored questions and plan wait.

### Later

- **KEY-647, book phases and smart ordering:** it still has open questions. Version one orders the stack by your own priority only.
- **KEY-648 and KEY-649, heritage sayings:** every saying needs its exact Arabic wording and source checked first, which is more than three weeks allows.
- **KEY-658, drag dashboard cards:** an edit mode adds a step the first minute doesn't need.
- **Feed (KEY-641, KEY-642, KEY-660 to KEY-663, KEY-610 to KEY-612):** the Feed ships as it is in version one; new Feed work and its bug wait.
- **Book Scanner (KEY-625, KEY-630 to KEY-632, KEY-634):** ships as it is in version one; new scanner work waits.
- **Phase 2 and learning (KEY-655 to KEY-657, KEY-549, KEY-261, KEY-524 to KEY-527):** these come after the daily habit holds.
- **AI (KEY-434, KEY-447, KEY-489, KEY-516, KEY-542):** no AI in version one.
- **Add-ons and installer extras (KEY-583, KEY-584, KEY-592, KEY-604, KEY-470, KEY-260):** they don't change what a first user sees.
- **Long-running work in progress (KEY-461 Coursera, KEY-488, KEY-257, KEY-252, KEY-213, KEY-210, KEY-204, KEY-202, KEY-171, KEY-168, KEY-166, KEY-155):** it ships as it is; finishing it waits.
- **Other items in review (KEY-555 to KEY-557, KEY-554, KEY-547, KEY-543, KEY-528 to KEY-534, KEY-511, KEY-512, KEY-517, KEY-518, KEY-507, KEY-504, KEY-500, KEY-487, KEY-403, KEY-391, KEY-233, KEY-64):** Review them after the ship.
- **Locked epics (KEY-571 security, KEY-572 UI/UX):** you locked them, so they stay locked.
- **Everything marked FUTURE, IDEA, ON HOLD or BLOCKED,** plus the reader extras (KEY-537 to KEY-540), planner and focus mode (KEY-574, KEY-578), and research tools (KEY-573, KEY-575 to KEY-577, KEY-579, KEY-637).
- **KEY-673, editor toolbar polish (new, 13 Dec, low priority):** compare the editor's selection toolbar with the cleaner floating style from your screenshot, and adopt it only if it's clearly nicer.

## 3. The three weeks

Use Baglib yourself every morning from Monday 14 December, whatever the week. The roadmap's test is opening it on at least 15 of the 21 mornings.

### Week 1, Sun 13 to Sat 19 December: build

- **Sun 13:** agree this list and settle KEY-651. Both were agreed on 13 December.
- **Mon 14 and Tue 15:** build setup and onboarding, ending with the library import (KEY-669).
- **Wed 16 and Thu 17:** the highlight popup, and the Today screen with the book stack, due cards and hadith card beside the Quran card, plus the empty-library prompt (KEY-671). The Today layout follows the 14 Dec research (polish item 1 is built now, not in week 3): see [the research note](../features/research%20-%20Gemini%202026-12-14%20v1%20plan%20and%20Today%20screen.md).
- **Fri 18:** capture and fix the fast-scroll errors (KEY-652), and close KEY-546. Add a crash log kept on your own PC, with an "Open logs folder" button in Settings, so a tester's crash can be explained (added 14 Dec; BagLib had none). (The first-use guides, KEY-670, moved to week 3 on 14 Dec: onboarding explains finished screens, so it comes last.)
- **Sat 19:** first check that the code no longer holds your personal API key (KEY-643), then make the first packaged build and install it from scratch on your own PC.

**Done when** you can do the whole daily loop in the packaged build, and each screen you built this week has its one standout element.

### Week 2, Sun 20 to Sat 26 December: use it every day

- **Each morning:** do the full loop in the installed app and log anything you skipped, missed or had to look for.
- **Fix only what breaks the loop.** Anything else goes to Jira as later.
- **Mon 21:** line up three people who have never seen Baglib.
- **Tue 22 and Wed 23:** slim the installer (KEY-591, with your yes) and check that the package holds no API key.
- **Thu 24:** send the installer to the three testers, only after you have used the slimmed build yourself for at least one morning.

**Done when** a week of mornings runs with nothing that stops the loop.

### Week 3, Sun 27 to Thu 31 December: fix and ship

- **Sun 27 and Mon 28:** fix what the testers hit, build the per-part first-use guides (KEY-670), re-check the onboarding (KEY-669) against the finished screens, and walk every version-one screen to check it still has one clear focus and nothing crammed in.
- **Tue 29:** final build, then a clean install test in Arabic and in English.
- **Wed 30:** ship the installer with a short note on how to start, a known-issues list (always, even if short), and a "More info → Run anyway" guide with a screenshot, since the installer is not signed.
- **Thu 31:** spare day.

**Week 3 polish pass (13 Dec):** six layout ideas from the [look review](https://claude.ai/artifact/1QYk5J2zrdM5s4eTEhN5Jy), done alongside the fixes. They change layout and type size only, not colours, fonts or features.

1. **Today screen:** the Quran card first and full width, a larger greeting in Reem Kufi, the stats in a slimmer row below, and the four header buttons folded into one menu.
2. **Text sizes:** four sizes on the daily screens, from about 26px titles down to 12px notes, and nothing smaller.
3. **Review screen:** card text in Amiri one size larger, a thin progress line at the top, and taller rating buttons.
4. **Highlight popup:** the highlight colours plus one labelled "Make card" button, with the other icons behind More. This follows the KEY-651 decision.
5. **Onboarding:** a welcome screen with the logo and step dots, and "Import my books" as the big last button. It costs least if done while building KEY-669 in week 1.
6. **Spacing and corners:** one spacing rhythm and fewer corner styles. It touches many files, so cut it first if week 3 runs short.
7. **Settings screen (KEY-679, added 13 Dec; moved to after version one on 14 Dec, because it touches many files right before the ship):** a sidebar listing each settings section, with that section's options in the panel on the right, like Obsidian's settings window, so the screen no longer feels cramped. Your Obsidian screenshot is the reference for the layout only.

**Layout freeze (14 Dec):** from Thu 24, when testers have the app, only fixes; no new layout changes.

**Done when** the three testers installed it, added a book and finished a first review without asking you anything.

## 4. What could put the date at risk

1. **New ideas keep arriving.** On 12 December you said to stop adding features, and that evening about ten new tickets were opened and scanner work kept landing. One rule helps: from 14 December, new ideas go in Jira as later, and nothing new gets built before the ship.
2. **KEY-651's version-one behaviour was agreed on 13 December.** Highlights save quietly and become cards by hand through the popup, with no setting. The Jira ticket doesn't record it yet, so note it there before building the popup on Wednesday 16 December.
3. **The installer hasn't been tested from scratch.** Several tickets say "packaged build not verified". That's why week 1 ends with a packaged build, not week 3.
4. **A personal API key could ship by mistake.** On 12 December the code kept your own Gemini key (KEY-643). Check that the packaged app carries no key before anyone else installs it.
5. **Two reader problems have no known cause yet:** the fast-scroll errors (KEY-652) and the start-up freeze (KEY-621). If either has no fix by 26 December, ship with a known-issues line rather than move the date.
6. **Testers have to be lined up early.** Ask them by 21 December so the installer reaches them on 24 December.
7. **About 30 tickets sit in review, untested by you.** The reader and review ones get checked in your daily use, and the rest wait.
8. **Onboarding adds work to week 1.** Setup, onboarding, first-use guides and the empty-library prompt are about two more days of building. Keeping onboarding to a few static screens on top of the existing first-run guide holds the date; if week 1 runs late, cut the Sunnah and review guides first.
9. **Week 3 now holds a polish pass.** It is layout and type size on screens that already exist, not new features. Tester fixes come first; if time runs short, drop spacing and corners, then the text-size pass.
10. **Windows details on other PCs (14 Dec research):** an Arabic Windows user name, 125% or 150% display scaling, and missing fonts. Check them in the Tue 29 clean install.

## Decisions, agreed on 13 December

1. Is version-one highlight behaviour "save quietly, add to cards by hand with the popup", with no setting?
2. Is the hadith card in, without the notification?
3. Is 30 December the ship date, with 31 December spare?

## 5. New idea, parked for after version one: the daily time bar

On 13 December you asked to record this idea before planning went on. It is in Jira as five tickets, each labelled after-v1, so it doesn't compete with the ship date. Moving any of them into this month is your call.

- **KEY-665, daily time bar:** set today's hours across everything Baglib offers, not only books: Quran, Sunnah, poetry, books, lectures, courses and the feed (say 15 minutes to see what's happening in the world). A calm bar fills as each item is done. It sits under the Dashboard epic (KEY-221) and builds on the planner (KEY-578) and book phases (KEY-647).
- **KEY-666, empty and overloaded days:** a grey area with a gentle reminder when time is unplanned, and a red warning about burnout when the tasks need more hours than you set.
- **KEY-667, free-time suggestions:** ideas for an added hour, such as the next book once one is read, summarised and reviewed.
- **KEY-668, personal reminders:** you pick the sayings shown for empty time, an overloaded day or falling behind, and add your own. It sits under the Heritage epic (KEY-648), whose rule is exact Arabic and a checked source before anything ships.
- **KEY-672, AI feed summary:** one personalised article on what happened today from the sources you follow, instead of reading ten, with every point linked to its source. It sits under the AI epic (KEY-434), and both the Feed and AI are outside version one.

**Wording checks so far:** the hadith on health and free time (Bukhari 6412) and Quran 2:286 are verified. The hadith on lasting deeds is verified as «أَدْوَمُهَا وَإِنْ قَلَّ» (Bukhari 6465, Muslim 783), and the exact phrasing you used still needs checking word for word. «إن المنبت لا أرضا قطع ولا ظهرا أبقى» is not verified: its source and grading need checking before it is used.

No code and no existing Jira ticket was changed for this plan. The only Jira changes are new tickets made at your request: KEY-669 to KEY-671 for onboarding (version one) and the five in section 5 and KEY-673 in the later list (after version one).
