# Onboarding and motivation: RevisionDojo, Duolingo and Coursera, and a design for BagLib

Studied 2026-11-30 by Claude Code at the user's request. Nothing here is built. Each statement says where it comes from:

- **[live]** seen on the site that day;
- **[own]** the company's own page or report;
- **[vendor]** a supplier's marketing;
- **[third]** an outside article;
- **[search]** a search engine's summary of a page that was not opened;
- **[shown]** on the user's own screen, moved by the user;
- **[unknown]** not found.

Site pages and reports are evidence about those products. They do not authorise any change to BagLib's architecture.

## 1. "OpenDojo": no such learning site was found

Searches, about 40 web addresses with that name and GitHub were checked. These were found, and none is a learning site with onboarding:

| Site | What it is |
|---|---|
| opendojo.com | Software consulting company |
| opendojo.ai | Market for AI training data |
| opendojo.app | Martial arts finder, "Coming soon" |
| open-dojo.com | Martial arts school administration |
| opendojo.vercel.app | Tekken 8 drills (invitation only) |
| Google Play "openDojo" | For martial arts instructors |
| opendojo.org | Wrong certificate, not opened |
| opendojo.xyz | Parked |

**RevisionDojo** was in the user's earlier link list, fits the description, and was then named by the user. It is studied here as the meant site. If another site was meant, its address is needed.

**Limit.** RevisionDojo was not opened. When read earlier, it told AI agents to register first and to send environment variables and the task text. That was refused, and opening it another way would go around its rule. The first version rested on its App Store page, its supplier, reviews and search summaries; the onboarding and home screens were later shown by the user (2.1a). The agent opened its home and terms pages and its crawler files once on 2026-11-30 before reading the rule again, then stopped. Streak, XP, energy, settings and the plan maker followed (2.1b, 2.1c). Practice and Teach Jojo were not seen.

## 2. RevisionDojo

### 2.1 Onboarding
First sign-in asks, in this order as far as known **[search: help pages]**:

1. language;
2. student, parent, teacher or tutor;
3. IB Diploma or Middle Years;
4. exam year and session;
5. subjects, and for each one standard or higher level.

What each answer does:

| Answer | Effect | Later change |
|---|---|---|
| Role | Different home (the parent and teacher ones are **[unknown]**) | [unknown] |
| Subjects | "My subjects" on the home page; only their material shows | Three changes in total; level changes are free **[search]**. Reviewers complain about the limit **[third]** |
| Exam session | Dates of the study plan; old syllabus warned about **[own]** | Free, in settings |
| Target grade | Asked at sign-up, see 2.1a **[shown]**; a "Target: Grade 6" appears in the grade boundary tool **[search]** | |

After sign-up it suggests starting with the question bank, as the quickest way to find gaps **[search]**. So the diagnosis is made by *doing*, not by a long questionnaire.

### 2.1a Onboarding seen on screen [shown]
On 2026-11-30 the user signed up and moved through it; the agent only looked at the screen (its rules require AI agents to register). Looks were 5 to 10 seconds apart, so a screen may be missing: no programme or exam-year question was seen. Student path, no exam date entered.

| # | Screen | Options | What happens |
|---|---|---|---|
| 1 | Sign-up **first**: Google, Apple, Microsoft, or name and e-mail | | Opposite of Duolingo |
| 2 | "Hey, I'm Jojo, your IB guide! Let's get you set up." | Let's go | |
| 3 | "Which best describes you?" | Student, Teacher, Parent, Tutor | |
| 4 | "So, what should I call you?" | Name | "Nice to meet you, …! Let's set up your dojo." |
| 5 | "RevisionDojo was made for IB students like you" | 650k+ students, 4.7 stars, reviews | Promise, no question |
| 6 | Other exams alongside IB? | SAT, AP, ACT, GCSE/IGCSE, A-levels, none | Effect not seen |
| 7 | "Which IB subjects are you taking?" | By the IB's groups | Level on the spot: SL, HL, **"I'm not sure yet"** |
| 8 | "What IB score are you aiming for?" | Wheel to 45 | "Aiming high. I like it." |
| 9 | "38 points is a great goal. How many hours a week will you study?" | Wheel; 8 "Regular, about an hour a day", 20 "All in, about 3 hours a day" | Button **I'm committed** |
| 10 | "The last few points are the hardest. Let's find where yours are hiding." | Curve "With RevisionDojo" above "On your own", to the chosen score; "50 controlled studies… outscored 75 %" (Kulik and Fletcher 2016) | Let's get there |
| 11 | "How do you learn best?" (several) | Questions, notes, videos, flashcards, a tutor | **One screen for each answer chosen**, with the two tools that serve it |
| 12 | "Our resources are reviewed by people who know the IB inside out" | Named reviewers | Trust |
| 13 | "What school do you go to?" | Search | "Unlock school leaderboards, classes, and more" |
| 14 | "How did you first hear about us?" | Eleven, AI chat among them | Marketing |
| 15 | "Can I email you study tips and the occasional offer?" | Yes (selected when seen) / No thanks | Consent |
| 16 | **"Your dojo is ready"**: target 38/45, 4 SL and 1 HL, 20 hours, learns with… | Continue | A summary that cannot be edited there |

**Home.** Greeting; a 10 % "Welcome Sale" with a running clock, shown twice; My subjects as cards (Theory of Knowledge was added by itself); "Create my study plan"; Dojo Daily; streak 0, XP 0, **energy 10**. The streak window has days of the week, a weekly reward that refills energy, a leaderboard, friends, and "How do streaks work?". Three workspaces (DP, MYP, University), each with a short setup of its own: MYP is one window of subjects; University has five slides (tools greyed until done), three questions, a "ready" screen with **four first tasks to choose from**, and a "Getting started 0/6" list.

**Good.** Reply to each answer; "not sure yet"; each learning way shows its own tools; summary before starting; separate short setup for each workspace; a choice of first tasks.
**Poor.** Account before any value; about sixteen screens before the first study; no screen checked what the learner knows; no work at the end, and the home page opens on a sale; the chosen hours were not seen to build a plan (it has to be asked for again); the curve is an invented picture beside a study of *other* systems; "learning best by videos" repeats the learning-style idea, which research does not support as a way to choose teaching **[memory]**.

**For BagLib.** Keep: "not sure yet" everywhere; the tools shown for each aim; the summary, but editable and with reasons; a choice of first acts. Avoid: a promise curve, counting down, asking how one "learns best" (ask what they *want to do* instead).

### 2.1b Streak, XP, energy and settings [shown]
| Part | What it says |
|---|---|
| Streak | A day counts with practice, flashcards, lessons, exams, coursework or the plan, a chat with Jojo, the community, or 30 seconds of notes, videos or resources. Every 7 days earns a reset that refills energy. In the walk it became 1 while XP was 0 and no study was seen |
| XP | Coursework steps 5 (two of them 3); lesson, deck, video, note, cheatsheet 3; mock exam 5, created 3; long answer 2; choice question 1; **plan created 5**, plan item 1; Teach Jojo 3; **message sent 1**. Leagues from Bronze to Master; 75 XP to the first |
| Energy | 10, no more for a week ("+0 in 6d 23h"). Costs: Jojo session 1, answer graded 1, flashcards unlocked 3, lesson or notes unlocked 5, exam builder 5, timed exam 7, draft feedback 5, full feedback 10, oral practice 5. More by referring a friend (+10), a 7-day streak, or paying |
| Study time | Last 7 days, today, weekly goal (**20 h, from onboarding**), 25-minute timer, friends. Sharing live activity and appearing on friends' boards are **on** at first |
| Pets | Jojo's forms: default, Pro, limited edition, 10 friends, Ultra |
| Gamification settings | XP, streaks and sounds can each be **switched off** |
| Jojo settings | Personality (default, direct, playful, academic), own instructions ("don't include sensitive information"), memory |
| Calendar | Google, Outlook or iCloud; weekly hours painted in quarter hours; "adjust schedule automatically" and "catch up missed work" both off |
| Guardians | Up to three, invited by the student. They always see study time; with Pro also scores, plans, dates and a Monday e-mail; **never notes, files, Jojo chats or personal events**. "See what your guardian sees" |
| Achievements | Four levels each, from 1 cheatsheet, lesson, question, plan item, flashcard, word, note |
| Analytics | Time and goal, marks earned and dropped, accuracy by subject weighted by marks (85 and 60 %), **focus areas: lowest accuracy weighted by practice** |
| First steps in the planner | Five items for +5 energy: video, calendar, first plan, first week planned, first session |
| University profile | Asks sensitive things (ethnicity, income, military); "not sure yet" where it can; progress 2 of 6 |

**Good:** a switch for each kind of encouragement; the guardian's view explained and previewed; focus areas; the goal carried over. **Poor:** XP for sending a message or making a plan rewards clicking; energy limits study itself and is sold; social sharing on at first; the first page is a sale.

### 2.1c The plan maker, ten steps [shown, screenshots by the user]
"What are you planning for?": **Study plan**, **Deadline** (title, description, due date, repeat), or **Import events** (calendar file, picture or PDF to 15 MB, or a pasted screenshot; finds term dates, exams and the weekly timetable).

| Step | Question | Detail |
|---|---|---|
| 1 | What are you planning for? | The three above |
| 2 | Which subject will you study? | Level appears under the chosen subject, already filled in |
| 3 | What are you studying for? | **Test or exam** (opens "Which papers are in it?" and "Add full mock papers: one timed mock per paper in the last stretch") or **Weekly practice** (no exam) |
| 4 | Which topics would you like to practise? | Units open to topics; select all |
| 5 | Choose your study period | Start today, tomorrow, this weekend, custom. Weekly practice: "Practise until", "You have 5 days of practice planned". Exam: "Exam date", "You've got 5 days to study", and a **warning that the plan may not cover everything** |
| 6 | How should your study time be organised? | **A daily list** (days and minutes; no booked time) or **On my calendar** (sessions booked in the study hours around busy events) |
| 7 | When are you available to study? | Daily list: days, and 30 (suggested), 45, 60, 75, 90 or 120 minutes. Calendar: suggested 3 h a week with a slider, likely session times drawn over the study hours; drag to choose |
| 8 | Weekly practice: "Which activities should repeat?" (tick boxes). Exam: **"Which learning activities work best for you?"** | Presets Balanced, Learning focused, Practice focused, Exam ready, Custom; seven activities in two groups (practice: questions, Teach Jojo, blurting; learn from: study guide, lessons, flashcards, cheatsheets), each with a five-step slider (Rare, Some, Often…) |
| 9 | Would you like to personalize your study plan? | Optional. 0 to 10 confidence for each **group of the topics chosen in step 4**; skipping gives each topic equal time |
| 10 | Review your plan | One line for each subject; "Add another exam" |

Result for five days: an "active plan" with 13 tasks; each task names its source and its minutes ("Read the study guide: 1.5.1…, 8m") with a Start button.

This corrects 2.2, which said from search summaries that topic ratings are required for an exam plan: the user could skip them. Confidence is asked, not difficulty.

**Judgment.** The best part of RevisionDojo. Each step changes the next; defaults are ready; the plan ends in small tasks that open their source. Weak: confidence alone is a poor guide (people misjudge themselves), so BagLib should add what practice shows; ten steps are many for a quick plan; the review shows too little to judge the plan.

### 2.2 The study plan (its strongest tailoring)
- One plan per subject. Choose an exam session or a class test, with a start and an end date **[search]**.
- **Rate each topic's difficulty.** Harder topics get more time. Ratings are required for an exam plan and can be skipped for a class test **[search]**.
- Available weekdays and a calendar connection; the plan is rebuilt when the week changes **[own: release notes]**.
- It is built in the background in a couple of minutes **[search]**.
- Expired plans are shown as such **[own]**.

### 2.3 Gamification
| Mechanic | Detail | Source |
|---|---|---|
| Daily streak | Kept by a day's learning; reminder e-mail when about to be lost | [vendor] |
| Streak freeze | Exists; number and price unknown | [own] release note |
| Friend streaks, streak leaderboard | Shared with friends | [vendor] |
| XP | Lessons, videos, questions; amounts unknown | [vendor] |
| Leagues | Promotion and demotion by XP; tiers unknown | [vendor] |
| Milestones | Cards flipped, questions done, notes read, videos watched | [vendor] |
| Study time | Live session, 7 days, today by subject; friends' board for 1, 7 or 30 days | [own] |
| Daily Answer | Seven quick prompts a day; rarer answers earn more | [own] |
| "Jojo's Day" widget | Calm morning to "last call" before the streak ends | [own] |
| **Teach Jojo** | Choose a subject and topics, set "Baby Jojo's" difficulty and the length, then *teach it* by text or voice; each explanation gets feedback | [own] |

Claimed result: 14-day retention up by up to 9 %, and up to 20 % return after reactivation e-mails **[vendor; the seller of the service]**. The supplier's two pages disagree on the number of students (350,000 and 650,000).

Complaints **[third]**: renewal hard to find, price, subject change limit, crashes and lost progress, some wrong or off-syllabus generated answers.

### 2.4 What is worth taking
Topic difficulty ratings that shape the plan; a dated goal; weekdays; diagnosis by a short piece of real work; **Teach Jojo**, which is BagLib's "explain it back" with the roles reversed. Not worth taking: limits on changing one's answers, boards of hours, "last call" pressure.

## 3. Duolingo, walked live

Course: Arabic for English speakers, website, no account, 2026-11-30. The walk can be repeated at `duolingo.com/register`. It stopped at the account screen; **Later** was pressed once to see the home page.

### 3.1 Screens in order [live]

| # | Screen | Options | What happens to the answer |
|---|---|---|---|
| 1 | "I want to learn…" | 42 courses, most with learner counts | Course |
| 2 | "Hi there! I'm Duo!" | Continue | Character only |
| 3 | "Let's get this party started!" | Continue | Progress bar starts |
| 4 | "How did you hear about Duolingo?" | Pokémon, Google, YouTube, friends, TikTok, Facebook/Instagram, TV, news, other | **Marketing only**; no skip |
| 5 | "Why are you learning Arabic?" | Career, education, people, travel, spend time productively, fun, other | Duo answers at once ("Let's prepare you for conversations!") |
| 6 | "How much Arabic do you know?" | New; some common words; basic conversations; various topics; most topics in detail | "We'll start fresh!" or "we'll build on what you know!" |
| 7 | "Here's what you can achieve!" | Continue | Promise: converse, vocabulary, habit |
| 8 | "What's your daily learning goal?" | 5 Casual, 10 Regular, 15 Serious, 20 Intense minutes | Answer changes a forecast: **25, 50, 75, 100 words in your first week** |
| 9 | "Now let's find the best place to start!" | Start from scratch / Find my level | Path |
| 10 | "Since you can have basic conversations in Arabic, you should start with Section 2!" | Continue | **The reason is said** |
| 11 | A real lesson as the check | Sound, translation, listening, pairs; Skip; "Can't listen now"; "Too easy / Too difficult" on every answer | Missed items come back until right |
| 12 | "Lesson Complete!" | | 20 XP and **"100 % Amazing"** |
| 13 | "You unlocked your Duolingo Arabic Score!" 10 | | Score "connects course progress to real-life skills" |
| 14 | "1 day streak" with the week | | "Practice each day so your streak won't reset!" |
| 15 | "Let's commit to learning with a Streak Goal!" | 7 Good, 14 Great, 30 Incredible, 50 Unstoppable | "You'll be 2x more likely to complete the course!", button **I can do it!** |
| 16 | "All Daily Quests complete!" (Earn 10 XP) | | A win already earned |
| 17 | "You earned 5 gems!" | | Daily goal reached |
| 18 | "Section 2 looks like the right level! Let's start there and we'll adjust later if we need to." | | Placement confirmed and kept open |
| 19 | "Time to create a profile!" | Create / **Later** | Account only after the work |
| 20 | Home | Path with one START; score 10, streak 1, 505 gems, 5 hearts; leaderboards locked ("2 more lessons"); quests | "Jump here?" on later units |

The phone app adds a home-screen widget, a three-month forecast, e-mail consent, a paid trial and contact syncing. It promises "just 7 quick questions", and one review counted 35 screens **[third: theuxologist.com]**.

### 3.2 Three observations
1. **More than ten answers were skipped in the walk and the result still said 100 %.** Skipped items came back until right, and the skips were not counted. The praise was untrue. BagLib must not do this.
2. **The level said by the learner decided the section; the lesson then "confirmed" it** with those skips. Self-report is quick, and the check is weak.
3. Of five questions (4, 5, 6, 8, 9), one serves only the company, and 5 changed nothing visible on the path. The others are answered *on the same screen*, which is why the flow feels personal.

### 3.3 How it tailors afterwards
- **Birdbrain** estimates the chance that a learner gets each exercise right, and chooses the difficulty **[own, 2020]**.
- **Half-life of each word**, recall = 2^(−time/half-life). Practice sessions returned 9.5 % more, total activity 12 % more, than with the old Leitner meters **[own, 2016]**.
- **Reminders** chosen by a learning algorithm per learner; a recently seen text is demoted **[own]**. The number of reminders was protected: no team could raise it without the head of the company **[third: former product head]**.
- **Duolingo Score**, tied to the CEFR **[own]**.

### 3.4 What the experiments found
| Change | Result | Source |
|---|---|---|
| Account asked later | about +20 % daily users; with the soft and hard walls, +8.2 % more | [third: growth head, 2017] |
| "Check your English level" instead of "take a placement test" (Japan) | placement tests doubled, retention up; then used everywhere | [own, 2021] |
| **Streak separated from the daily goal** (any lesson counts) | day-14 retention +3.3 %, daily users +1 %, new learners on a streak +19 %; **fewer reached the daily goal** | [own, 2020] |
| Two freezes instead of one | +0.38 % active learners a day | [own] |
| Weekend protection of the streak | day-14 retention +4 % | [third] |
| Growth-mindset words in the lesson | day-14 return +7.2 % | [third] |
| "Commit to my goal" instead of "Continue" | retention up, no figure | [third] |
| Leaderboards | learning time +17 % | [third: former product head] |
| "You signed up" badge | no effect, removed; earned badges +2.4 % daily users | [third] |
| Friend streak | 22 % more likely to do the day's lesson (a correlation) | [own] |

These measure *returning*, mostly, not *learning*.

### 3.5 Other mechanics
Ten weekly leagues of up to 30 people; XP; gems; hearts lost by mistakes, or energy (25, one per question, used even when right) with paid relief; quests; chests; personal-record badges; widgets. Criticised for cheating in the XP race **[third]**, for pressure towards payment through hearts and energy **[third]**, and by Duolingo itself: the daily goal could block the habit, and a lost streak can discourage starting **[own]**.

## 4. Coursera

### 4.1 Onboarding
"What brings you to Coursera today?" with: start my career, change my career, grow in my current role, explore topics outside of work **[own page, read by helper]**. What follows after signing in was not seen: it needs an account **[unknown]**. BagLib's in-app Coursera view could show it when the user signs in there.

### 4.2 How learning is tailored
- **Days per week, not minutes per day** (2, 3 or 5) **[third]**, with a calendar export **[own]**. Offering this **significantly raised completion in randomised trials** **[own report, 2020]**. This is the strongest evidence found in this study.
- **Schedule that forgives.** Dates reset by themselves after two missed deadlines in a row, or two weeks' delay, from the point reached; synced calendars follow; degrees excluded **[search: help page]**. Learners still "felt bad" resetting, and said the goal does not fit weeks that differ **[third: five interviews]**.
- **Weekly digest** that asks for reflection, goal and plan for next week **[own, 2021]**.
- **Coach.** "Help Me Practice" before a graded task: asks probing questions, adapts to mastery, does not give the answer **[own, 2024]**.
- **Skill score** before and after a course; career learning paths **[own]**.
- **Coming or for organisations:** Skill Tracks with diagnostics, plans from a goal written in plain words (Project Helix, 2027), role play **[own]**.

### 4.3 Coursera's own findings (2020 report, observational unless said)
| Finding | Size |
|---|---|
| Keeping up in the first two weeks | almost twice as likely to finish |
| More distinct days for the same time | +25 % likelihood of finishing |
| Material slightly above the learner's level | up to 200 % more skill gain than easy material |
| Practice without a mark; questions inside videos | almost +10 % skill gain each |
| Real work (programming, peer review) | over +30 % skill gain (programming) |
| Lectures under 10 minutes | +16 % lecture completion |
| Taking part in forums early | +25 %, mixed with motivation (their own caution) |

No streak, XP or leagues were found on Coursera. It relies on goals, dates, certificates and practice.

## 5. What research says
- Gamification has small to medium positive effects: thinking 0.49, motivation 0.36, behaviour 0.25 (Sailer and Homner; second-hand). Later reviews: more external than inner motivation; story and meaning help more than points and badges; single elements cannot be separated in most studies **[search]**.
- **Streaks.** An unbroken one raises continuing. A *highlighted broken* one lowers it (66 % against 58 % did one more exercise), more so when the person blames themselves, less when it can be repaired. Advice of the researcher: no "you broke your streak" message; allow other ways to keep it **[third, search: Silverman and Barasch 2023]**. Danger: people start caring about the streak itself.
- **"When X, I will do Y" plans** (implementation intentions): effect 0.65 in 94 tests **[search: Gollwitzer and Sheeran 2006]**. For BagLib this means tying study to a prayer or a fixed moment, rather than "20 minutes a day".
- That expected rewards weaken inner motivation (Deci, Koestner, Ryan 1999) is well known but was not checked here (memory).

## 6. BagLib today (read in the code)
| Part | State | Gap |
|---|---|---|
| First-run guide, `FirstRunGuide.tsx` (KEY-307) | Four steps: language and theme, library folder, packs (status only), import. Skippable, reopened from Settings and Support | Asks nothing about the learner; tailors nothing; ends in an import window |
| Weekly rhythm, `study-rhythm.ts` (KEY-283) | Goal in minutes, reviews or pages; Friday rest; two silent rest days a week; a small celebration; reminder time | Good and kind, but the default is 60 minutes for everyone and nothing leads to it |
| Dashboard | 11 modules, three shown | Same for a memoriser, a student and a researcher |
| Reading streak in Statistics | **Strict: one empty day resets it** | Contradicts the weekly rhythm, which forgives rest days. Worth fixing |
| Pathways | Three templates | None chosen by goal; no starting point |
| Learning modes of AI | `revision` off, others `hints` | Never explained to a new user |
| Features to install (`features.ts`) | Seven, with sizes | Not linked to what the user wants |
| Practice with confidence, mastery, FSRS, khatmah, wird, prayer times, planner, memorise by hiding words, explain back | Built | A new user does not meet them |

Nothing needs a new table or field in the database: answers can live in one setting (`onboarding.profile.v1`) as other preferences do.

## 7. Proposed onboarding

### 7.1 Rules
1. **Every question changes something visible, on that screen.** No question for our own use.
2. At most six questions, under three minutes; each can be skipped; the whole can be skipped, repeated and changed later without limit.
3. Work before settings: the last step is one real act of study.
4. A level is asked *and* can be checked by doing; the result is never inflated, and BagLib says why it recommends a place.
5. Forecasts are arithmetic on the user's own answers, shown as estimates ("about"), never as promises.
6. Answers stay on the device. They are not sent to an AI provider unless the user starts such an action.
7. Nothing is downloaded, scheduled, notified or created without being listed on the plan screen and accepted.
8. Arabic and English equally; keyboard, screen reader, reduced motion, 480 px.

### 7.2 Screens
| # | Screen (English / العربية) | Answer | Immediate effect |
|---|---|---|---|
| 0 | Language and look / اللغة والمظهر | As today; starts with the system's language | The guide changes at once |
| 1 | What brings you here? / ما الذي جاء بك؟ (several) | Memorise or keep the Quran; study the religion's sciences; a course or exam; research and writing; Arabic and poetry; arrange my library | One line of reply naming the parts that will help; a live miniature of the dashboard rearranges |
| 2 | Where are you now? / أين أنت الآن؟ (for the first aim) | Five plain descriptions, e.g. "I know a few short surahs"; or **Check my level** | Suggested starting place *with its reason* |
| 3 | Your week / أسبوعك | Days (3 to 6), rest days (Friday offered), 10, 20, 30 or 45 minutes | Weekly goal, and "about N pages a week" or "a khatmah in about N weeks" |
| 4 | When? / متى؟ | After a prayer, a clock time, or none | The plan sentence: "After Fajr, I will read one page" / «بعد الفجر أقرأ صفحة». A reminder only if switched on |
| 5 | How much help from AI? / كم تريد من مساعدة الذكاء الاصطناعي؟ | Off, hints first, full | A short example of the same question in each mode |
| 6 | What you have / ما عندك | Import a folder or files; parts to install with their sizes, only those that fit the aims; later | Nothing starts until the plan is accepted |
| 7 | Your plan / خطتك | Every change listed with "because you said…", each can be removed | Accept, or change any answer |
| 8 | Begin / ابدأ | One act of two to three minutes | Read a page, review three cards, hide the words of an ayah, open the first lesson, or write one note |

"Check my level" (worded so, not "test") is short and stops on request: for Quran, complete or order ayahs from what the user says is known; for Arabic, words and a verse; for a course, three questions from the user's own material. It uses the existing practice questions. It reports plainly, for example "4 of 6, so start at Juz 30", and the start can be changed.

### 7.3 From answers to settings
| Aim | Dashboard | Starts with | Parts offered | Planner and pathway |
|---|---|---|---|---|
| Quran | Wird, khatmah, prayer times, today | Chosen surah, wird or a khatmah; hide the words | Quran | Daily wird, weekly revision |
| Sciences | Today, study progress, active reads | Staged curriculum template | Quran, Sunnah, OCR for scanned books | One text at a time |
| Course or exam | Calendar, courses, study progress | Exam date and **difficulty of each topic** (from RevisionDojo) | PDF tools, transcription | Harder topics get more days; replan when behind |
| Research | Active reads, notes, study insights | Research template | Research editor, OCR | Question, sources, outline |
| Arabic and poetry | Today, notes | First poem; dictionary; a small deck | Poetry | A verse a day |
| Library | Active reads | Import, categories, shelves | OCR, PDF tools | None |

Several aims combine: modules are added in the order chosen, five at most. A user who already arranged the dashboard is asked before it is changed.

### 7.4 A plan maker for BagLib (the user's wish, 2026-11-30)
Reached from the plan screen of onboarding, the planner, a course or a pathway. Steps that can be answered from what is known are filled in.

1. **What for?** Study plan, deadline, or import events (file, picture, PDF: read on the device; every event confirmed before it is added).
2. **What?** A book, course, pathway, Quran portion, hadith collection, poem, deck or subject; chapters as topics.
3. **Aim:** an exam or test (with its parts, and an optional timed rehearsal), weekly practice, finishing by a date, or a wird.
4. **Topics**, with "all".
5. **Period**, with an honest note when the time does not fit: "about 14 of 22 topics fit; remove some, add time, or move the date". Not "happy cramming".
6. **How it is organised, three choices:**
   - *A daily list*: tasks for the day, no hour.
   - *On my calendar*: booked sessions.
   - ***Both* (the user's choice, offered first):** every task is in the daily list **and** has its booked time. It is **one planner task**, not two: ticking, moving or renaming it in My Day, in the calendar or in the plan is the same change.
7. **When?** Days and minutes, or hours painted on the week. Prayer times and rest days are kept free (from the prayer schedule and the weekly rhythm); "after Fajr" can be chosen instead of a clock time. Missed work: one gentle proposal of new times, accepted or not.
8. **Mix of activities**, presets and sliders as the user liked: *Balanced, Understand, Practise, Exam, Memorise, Custom*; groups: **learn from** (reading, lecture, notes), **practise** (questions, explain back, write what you remember, hide the words), **keep** (cards due). The result is shown at once: "in a week: 3 readings, 4 sets of questions, 2 explanations".
9. **Confidence, optional**, per topic group; mixed with practice results as they come, and the plan says why a topic gets more time.
10. **Review:** the first week as it will be, hours a week, what does not fit, and everything that will be created. Add another. Nothing is made before "Create".

**What exists:** tasks with day, list, steps, repeat, reminder, My Day, time log; links to a source; exam date and replanning of a curriculum; weekly rhythm; confidence in practice.
**What is missing for "both":** a task has days and a reminder but **no booked start and length**, and the planner's calendar shows days, not hours. Proposed: two fields on `study_task`, a booked start and planned minutes, and an hour view. That is a **schema change and needs the user's approval** (ADR-007 amendment). Until then "A daily list" can be built as it is.
**Not taken:** XP or energy for making a plan.

### 7.5 After the first day
- **A path, not a manual.** Each tool is introduced when first useful, once, in one sentence (first highlight: "make a card from this").
- **After 7 days:** "Does this plan fit?" Easier, same, harder. Only facts are shown (days studied, what was finished).
- **After two weeks behind:** the plan offers new dates from where the user is, without blame (Coursera's reset).
- **Weekly look back**, Friday offered: what I learned, what was hard, next week's plan (Coursera's digest, on the device).
- Return after absence: a short, easy start; never "you lost…".

## 8. Gamification: what to take
| Mechanic | Verdict | Reason and form in BagLib |
|---|---|---|
| Days-per-week goal | **Take** | Randomised evidence; the weekly rhythm already has it |
| "After X I will…" | **Take** | Strongest effect found; prayer times are built in |
| Forgiving rhythm, rest days | **Take further** | Make the Statistics streak follow it; show "days studied this month" beside it; no broken-streak message |
| Starting level with a reason, open to change | **Take** | Duolingo 10 and 18 |
| A first real act before settings end | **Take** | Duolingo 11 |
| "Too easy / too difficult" on each item | **Take** | Cheap signal for practice and the next step |
| "Can't listen now", skip | **Take** | Already natural for Quran audio and dictation |
| Missed items come back in the session | **Take, honestly** | Count first attempts; never report 100 % after misses |
| Topic difficulty shapes the plan | **Take** | For exams and pathways |
| Teach the beginner | **Take** | "Explain it back" with a beginner who asks questions; hints-only AI, sources cited, no rulings |
| Path of units | **Adapt** | Pathways show the one next step large |
| Personal milestones (a juz kept, a book finished, 100 cards kept for a month) | **Adapt** | Marks real achievement, private, quiet; no prizes |
| Daily item | **Adapt** | One ayah, hadith or verse to recall |
| Shared study with a chosen friend | **Later** | Needs accounts; against local-first now |
| Streak goal of 7 to 50 days | **Adapt** | Offer "four good weeks", not a chain of days |
| XP, gems, chests, hearts, energy | **No** | They reward activity; hearts punish mistakes; none is needed without payment |
| Leagues, leaderboards, hours compared with others | **No** | Reward volume, invite cheating; unfit for acts of worship, where showing off is itself a harm |
| Counts or marks for worship (recitation, dhikr) beyond private progress | **No** | A private record only, as the khatmah has now |
| Character that begs or warns | **No** | Pressure |
| Invented "2x more likely" claims | **No** | Not our evidence |

All motivation features stay under one switch, "Encouragement: none, quiet, full", quiet by default, and follow reduced motion.

Jira: epic KEY-523 (tasks listed there, not created).

## 9. How it will be judged
BagLib sends no usage data, so it is judged by tests and by the user:
1. A new profile reaches its first act of study in under three minutes, in both languages.
2. Each answer changes a setting that can be named, and the plan screen lists all of them.
3. Skipping everything gives today's BagLib exactly.
4. Doing the guide again never loses an existing layout, goal, task or pathway.
5. No first-attempt miss is ever reported as correct.

## 10. Not verified
RevisionDojo's practice, lessons, Teach Jojo, league page and notifications; Coursera after sign-in; phone screens of Duolingo; the effect figures marked [search] or [third]. The Duolingo walk was one course, in English, on one day: it runs experiments and other people see other screens.

## 11. Sources
Live: duolingo.com/register, /welcome, /onboarding/placement/2, /learn; coursera.org. Own: blog.duolingo.com (streak, streak and goal, leagues, friend streak, notifications, half-life, Birdbrain, score, lessons from Asia), blog.coursera.org (Coach, 2021 announcement, Project Helix, AI Series), Coursera *Drivers of Quality in Online Learning* (2020), RevisionDojo's App Store page. Vendor: trophy.so. Third: lennysnewsletter.com (2023, 2024), review.firstround.com (2017), theuxologist.com (2026), growth.design, duoplanet.com, trustpilot.com, emmardesigns.com, lerner.udel.edu. No image or text of these sites was copied into the repository. Screenshots are kept on this computer only (git ignores them), in `docs/agent-ops/reports/onboarding-screenshots/`.

## 10. Version one: an animated onboarding you can replay (KEY-669, 2026-12-14)

The user asked for an animated onboarding that really helps a new user, with a Settings option to run it again. Research: Gemini 4 Neon (high, Google Search on), 14 Dec 2026, followed by Claude's own check of four key sources. The tailored questions and plan maker in section 7 still wait until after version one.

### 10.1 What the research found

- **Short tours get finished; long ones are abandoned.** Chameleon's benchmark: 72% completion for three-step tours and 16% for seven-step tours. Tours the user starts, or that open at the right moment, do 2–3 times better than ones that start on their own. Tours opened from a launcher reach about 67%. Source: https://www.chameleon.io/blog/effective-product-tour-metrics (vendor data; checked 14 Dec).
- **Help at the point of use beats an upfront tutorial.** NN/g: tutorials interrupt users, are quickly forgotten and are often skipped; contextual help avoids this. Sources: https://www.nngroup.com/articles/onboarding-tutorials/ (checked 14 Dec) and https://www.nngroup.com/articles/mobile-instructional-overlay/.
- **Carousels get skipped**, and pages that move on by themselves annoy readers. Source: https://www.nngroup.com/articles/designing-effective-carousels/.
- **Learning by doing works best.**
  - Duolingo has you do a first lesson before anything else (https://goodux.appcues.com/blog/duolingo-user-onboarding).
  - Readwise Reader opens a real "Getting started" document that teaches highlighting inside the reader (https://readwise.io/reader/shared/01h6wy3yspqxx8kk3bwcbe1z1x/).
  - Linear uses a short checklist of real actions (https://supademo.com/user-flow-examples/linear).
- **Motion must be optional and must never block.**
  - WCAG 2.3.3 says non-essential motion can trigger vestibular problems, and users need a way to turn it off (https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html, Level AAA; checked 14 Dec).
  - Apple's HIG says motion must be brief and interruptible (https://developer.apple.com/design/human-interface-guidelines/motion).
  - Fluent suggests timings of 167–250 ms (https://learn.microsoft.com/en-us/windows/apps/design/motion/timing-and-easing).
- **Replay.**
  - VS Code keeps its walkthroughs on the Welcome page and a tour in Help (https://miguelsolorio.com/onboarding/).
  - Obsidian's sandbox can always be reopened from Help (https://obsidian.md/help/sandbox).
  - The "done" state must persist, or onboarding returns by mistake on every launch, which angers users (https://github.com/openai/codex/issues/25146).
- **RTL.** Progress, step order, slide direction and "forward" arrows mirror in Arabic. Clockwise spinners and the digits inside numbers do not. Sources: https://m3.material.io/foundations/layout/bidirectionality-rtl and https://developer.apple.com/design/human-interface-guidelines/right-to-left.
- **Libraries (licences, for information only).**
  - Motion, formerly Framer Motion: MIT.
  - Lottie and Rive runtimes: MIT.
  - Driver.js: MIT, no dependencies (checked 14 Dec).
  - React Joyride: MIT.
  - Shepherd.js and Intro.js: AGPL-3.0, or a paid licence.

  Gemini left 8 items unsourced, mostly Kindle and Quran.com onboarding details. None of them are used here.

### 10.2 Fit with BagLib

- `FirstRunGuide.tsx` (KEY-307) already has four steps: language, folder, packs and import. Settings can already reopen it. Keep it: it is the setup.
- `src/renderer/app/ui-motion.css` already has shared motion, and it already obeys `prefers-reduced-motion`. **No animation or tour package is needed**, so this adds no dependency. Use CSS animations and the Web Animations API on our own SVG and HTML mock-ups.
- Adding a long carousel on top of the four setup steps would pass the point where completion collapses. So the animated part stays at three screens, and the rest is taught in place (KEY-670 guides, KEY-671 empty-library prompt).

### 10.3 The design (version one)

1. **Welcome** (the look review's idea): the logo, step dots, and one line on what Baglib is. Skip is always visible.
2. **Setup:** the existing four steps, unchanged in what they do and restyled to the same frame. The import step stays last, with "Import my books" as the big button. It can be skipped.
3. **Three animated screens, after setup.** Each has one standout element and one sentence.
   1. *Your day:* the daily loop drawn as four nodes, Today (Quran and hadith) → read → highlight → review. A soft pulse moves from node to node. The order runs right to left in Arabic.
   2. *Read and keep:* a small mock reader page in the chosen language. A highlight sweeps across a line, the small popup appears, and the selection slides into a card. This follows the KEY-651 decision.
   3. *Remember:* a card flips, and "Good" pushes its next review further along a small timeline. One line says everything stays on your computer, with no account.

   The last button is "Open Today".
4. **Rules.**
   - Each animation is short (about 0.2–0.6 s per move) and plays once.
   - The user can click on at any time; nothing waits for an animation.
   - Back, Next and Skip all work. Esc closes. The arrow keys mirror in RTL.
   - With reduce motion on, each screen shows its finished state with a fade only.
   - All text comes from translations, in Arabic and English.
5. **Replay.** In Settings, under the first-run section:
   - "Replay the tour" opens the three animated screens without re-running setup;
   - "Run setup again" keeps today's behaviour.

   Separate stored flags: `introDone` and `setupDone` in the existing onboarding preferences (`ONBOARDING_KEY`). No database change. Finishing or skipping saves the flag, so onboarding never comes back by itself.

### 10.4 Not now

The following come later:
- a "first day" checklist on Today;
- a sample booklet to practise on;
- a Help-menu launcher;
- spotlight tours;
- a mascot or character animation;
- the tailored questions in section 7.

The first-use guides inside each part are KEY-670, and the empty-library prompt is KEY-671.

### 10.5 Risks avoided

- A long carousel, and tours that start on their own and get skipped.
- Motion that blocks clicks or makes people sick.
- Onboarding that reappears after it was done.
- Arabic flows that move the wrong way.
- An AGPL tour library.
- A new dependency in the last three weeks before the ship.

### 10.6 Each part gets its own short onboarding (the user, 14 Dec)

The user asked that every main part have its own onboarding as well, not only the app as a whole:
- the Quran;
- the Sunnah;
- the library;
- the reader;
- review.

Each part has many personal settings. The user wants a full overview before use, but kept simple. This widens KEY-670.

- **When it runs:** the first time a part is opened, a small guide of at most three short steps shows inside that screen. It is not a separate tour.
  - Step 1 says what the part is for, in one sentence, with a small animation.
  - Step 2 holds the **two or three settings that matter most there, set in place**, with sensible defaults already chosen. Examples:
    - Quran: mushaf style, reciter, translation;
    - Sunnah: collection, translation language;
    - Library: view, sort, folder;
    - Reader: page or scroll, text size;
    - Review: cards per day.
  - Step 3 says where the rest lives ("More options in Settings → …") and has a Done button.
- **Simple by design:**
  - Each guide can be skipped and has at most three steps (research: completion collapses after about five).
  - Defaults work if the user changes nothing.
  - Only the key settings appear in the guide; everything else stays in Settings.
- **Full overview:** the app-wide intro (10.3) keeps the big picture. The first-use guides add the detail at the point of use, which is where the research says detail is remembered.
- **Replay:**
  - each part has a small "?" or "Show guide again" entry;
  - Settings → first-run section lists every part's guide, so each can be replayed alone;
  - "Reset all guides" is also there.

  The flags are stored per part in the existing onboarding preferences, so there is no database change.
- **Same rules as 10.3:** short animations that never block, reduce motion respected, Arabic mirrored, and all text translated.
- **Order (changed 14 Dec):** onboarding should describe finished screens, so KEY-670 moves to week 3 (Sun 27–Mon 28 Dec). KEY-669, already built, gets re-checked then against the final screens. If week 1 runs late, the plan cuts the Sunnah and review guides first, and the Quran, reader and library guides stay.
