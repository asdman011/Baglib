# Learning platform: courses, tutors and Quran teaching

Studied 2026-11-30 by Claude Code at the user's request. Nothing here is built. Marks: **[live]** seen that day; **[own]** the body's own page; **[third]** outside article (Wikipedia included); **[search]** a search engine's summary of a page not opened; **[memory]** not checked; **[unknown]**. Nothing here approves a database, server, dependency or purchase.

Epics: KEY-524 Quran teaching, KEY-525 courses, KEY-526 premade courses, KEY-527 tutor-tailored courses. Onboarding is KEY-523.

## 1. Three different things with one name

| Model | What it sells or gives | Who teaches | What BagLib would copy |
|---|---|---|---|
| **IB** | A curriculum standard, exams and the right to teach it | Schools it authorises | How a course is *specified* and judged fairly |
| **Khan Academy** | Free content with mastery practice | The content; a teacher may assign it | How a learner *practises* to mastery |
| **Tutoring services** (Qutor, Maqraa, Preply) | A person, live | Vetted tutors | How a teacher and student *work together* |

They join well: the IB's way to describe a course, Khan's way to learn it, and a tutor's way to follow one student.

## 2. The International Baccalaureate
ibo.org asks visitors to prove they are not a bot, in the reader and in the browser. It was not passed. This part rests on Wikipedia and search summaries.

### 2.1 How it works
- A nonprofit foundation in Geneva (1968). Four programmes: Primary (3 to 12), Middle (about 11 to 16), Diploma (16 to 19), Career-related **[third]**.
- **Schools apply.** Consideration, candidacy (a consultant is assigned, then a visit), then authorisation; a yearly fee per programme; re-evaluation, about every five years **[search]**. Examples of the IB's fees in its UK list: candidacy application £2,510, Diploma £7,930 a year **[search]**.
- **Diploma:** six subjects from groups, three or four at Higher Level (240 hours) and the rest at Standard Level (150); and a core: Extended Essay (4,000 words), Theory of Knowledge (essay 67 %, exhibition 33 %), and Creativity, Activity, Service **[third]**.
- **Grading:** 1 to 7 per subject, up to 3 points for the core, 45 in all; the diploma needs 24 and several other conditions **[third]**.
- **Internal and external assessment.** Teachers mark 20 to 50 %; a moderator re-marks a sample (at least five per subject and level) and the school's marks may move **[third]**. Written exams in May and November are marked by IB examiners.
- **Middle Years:** four criteria per subject, each out of 8, summed to 32 and turned into 1 to 7; a personal project with a report on planning, skills and reflection **[third]**.
- **A subject brief** has the same shape everywhere: description and aims, curriculum outline, assessment model with objectives, assessment at a glance with weights **[search]**.
- One short learner profile of ten qualities for all programmes **[third]**.

### 2.2 What to take
1. **A one-page course brief** in a fixed shape: for whom, aims, what is needed first, outline with hours, objectives, how it is assessed with weights. Required before a course can be published.
2. **Objectives first**, each tied to lessons and to assessments, so gaps can be seen.
3. **Criteria with described bands**, instead of one mark.
4. **Two sources of judgment:** the tutor's, and a moderated sample by a second teacher for courses that give a certificate.
5. **A project with a journal.** BagLib's research editor and notes fit this.
6. Two levels (a common core and an extension) in one course.
7. A character aim for every course. In BagLib this is adab, intention and acting on knowledge, and it is never marked.

### 2.3 What not to do
The IB's names, logos and look-alike marks may not be used, its publications may not be reused commercially without its licence, and independent work must say that it is not endorsed by it **[search: its rules]**. So BagLib makes its *own* programme. It must not be called IB or say that it leads to the IB diploma.

## 3. Khan Academy

### 3.1 Structure [live: Arithmetic, 2026-11-30]
- Course (203 skills, 19 units) → unit (7 skills, "About this unit") → lesson with **Learn** (videos, articles) and **Practice** (exercises).
- "Up next for you", and one line of what is needed: "Get 5 of 7 questions to level up!", "Get 3 of 4…".
- A quiz after every two or three lessons ("Level up on the above skills and collect up to 240 Mastery points": three skills at 80), a unit test, and one **Course challenge** which can be taken at any time.
- Five states: not started, attempted, familiar, proficient, mastered. The whole course is one grid of skills.
- Everything can be read without an account; sign-up is offered for teacher, student or family.

### 3.2 Mastery [search: help centre]
| Result | Level |
|---|---|
| Exercise under 70 % | Attempted |
| 70 to 99 % | Familiar |
| 100 %, or a familiar skill right in a mixed quiz or test | Proficient |
| A proficient skill right in a later mixed test | Mastered |
| A miss on a mixed test | Down |

Course mastery is the share of skills proficient or mastered. Hence *mastered needs time and mixture*, not one good day. BagLib's mastery levels have the same names and are stricter.

### 3.3 Teachers, families, tutor
- A class with a code; assignments; mastery goals; reports; suggested content. Pupils under 13 are added by the teacher's class or with a parent **[search]**.
- **Khanmigo:** guides instead of answering; account holder 18 or over in the US, up to ten children enabled by a parent; teachers get lesson plans, rubrics, exit tickets **[own]**. Early calculation errors were reported **[third]**.
- Evidence: its own SAT figure only (20 hours, 115 points), an association **[third]**.

### 3.4 Open parts
- **Perseus**, its question format, editor and renderer, is MIT **[own]**: a dependency decision, not needed at first.
- Content is CC BY-NC-SA **[memory]**: non-commercial. Check before any use.
- **Kolibri** (MIT **[search]**) is the nearest relative to BagLib: offline first; *channels* of material imported by a token; lessons and quizzes by a coach; learners synchronise over a local network with Morango **[search, own]**. Worth reading in depth before writing a synchronisation of our own.

## 4. Similar platforms
| Platform | Idea worth taking | Caution |
|---|---|---|
| Math Academy **[own]** | Placement of 30 to 45 minutes on a knowledge graph; a worked example, then up to 5 problems, on after two right in a row; missed topics return as review; timed closed-book quizzes | XP, leagues |
| Brilliant **[own]** | One idea per lesson, solved by touching it | Streaks, leagues |
| MIT OpenCourseWare **[own]** | No account, no dates; offline copy; CC BY-NC-SA 4.0 | No credit |
| Oak National Academy **[own]** | Curriculum plans, slides, worksheets, quizzes as separate reusable parts | Licence not read |
| Edraak, Rwaq **[own, third]** | Arabic courses of 3 to 8 weeks; programmes of several courses; certificate that can be checked by a link | Licence not stated |
| Zad Academy **[own]** | A religious curriculum: 4 levels, 12 weeks each, two years | Closed registration windows |
| SeekersGuidance **[own]** | Five-level path with on-demand and live courses | |
| Google Classroom **[own]** | Classes, feedback while working, e-mail summary to guardians | Accounts |
| Moodle | Restriction by earlier activity **[memory]**; backup as one archive with or without student data **[search]** | Server; GPL |
| Teachable, Nafham, CK-12, OpenStax | Not readable | |

**Evidence for tutors.** Experiments pooled: 0.29 standard deviations (89 trials, 2024; an earlier working paper said 0.37). Best with trained teachers, young learners and *three or more sessions a week* **[search]**. Bloom's famous "2 sigma" came from two dissertations **[third]** and should not be promised. Mastery with feedback was 1.0 in the same paper.

## 5. Quran teaching

### 5.1 How services work
| Service | How |
|---|---|
| **Maqraa** (Saudi nonprofit, free) **[own]** | Men's, women's and children's circles, each shown only to its group; circles of 1 to 4 hours by riwayah (mostly Hafs; Warsh, Qalun, Shu'bah); plans of half, one or two faces a day to memorise or recite; separate ijazah circles in the ten readings "with a connected chain"; teacher corrects in the live room and writes notes; 14 days' absence without excuse closes the place |
| **Qutor** (market) **[own]** | Tracks: Qaida, recitation, tajweed, hifz, Arabic; male or female tutor; 30 free minutes to meet a tutor; own classroom with video, whiteboard, homework, reminders; recording to replay; **parental watch**; tutor sets the rate, fee 20 % (at least $1); time charged by the minute; tutors checked for online skill, recitation or memorisation and experience |
| **Hifz tools** (MarkTrack, Tehfīz, Manzil, MadrasahSync, HifzLink) **[search: vendors]** | Daily *sabaq* (new), *sabqi* (recent), *manzil* (old); mistakes and hesitations **marked on the mushaf page** and sent to the student; pass or repeat; parent signs; forecast by juz |
| **Tarteel**, **Quran.com plans**, **Quranic** **[own]** | Apps without a teacher |
| **Preply** (languages) **[own]** | 25 or 50 minute trial; then 1 to 5 hours a week, every 28 days; free cancellation up to 12 hours; change of tutor after trial. Its marketing and its terms differ on background checks **[search]** |
| **Outschool** **[search]** | Teachers verify identity and pass a background check; recorded classes |

**Ijazah** is given by a person to a person, after hearing. No software may give it or suggest that it does **[third; principle]**.

### 5.2 A lesson in BagLib (design)
1. **Placement** by a teacher: reading level, tajweed, what is kept and how firmly.
2. **Track:** Qaida; correct reading; tajweed; memorising; revision; a reading for ijazah; understanding (tafsir, words).
3. **The three portions** every day: new (سبق / الجديد), recent (السبقي / القريب), old (المنزل / البعيد). Arabic names to be settled with a teacher.
4. **The lesson page** is the mushaf. The teacher presses a word and chooses: forgotten, wrong word, vowel, stop, tajweed rule, hesitation, similar ayah. A mark belongs to the *student's* copy; the text never changes.
5. **Judgment by the teacher:** pass, repeat, with a note. BagLib shows patterns (ayahs often missed, look-alikes) and proposes revision; it does not judge recitation.
6. **Homework:** listen to the reciter the teacher chose, hide the words (KEY-521), record and send.
7. **Report** to student and guardian in plain words. No public rank, no points for recitation.

Already in BagLib: mushaf and layouts, Hafs and Warsh, recorded recitation with repeat controls (KEY-160, 175), wird and revision portions, khatmah, hiding words, decks from ayah ranges with FSRS, planner, prayer times, comments on a place. Missing: teacher and student roles, marks of mistakes, recording and sending, live lesson.

## 6. What BagLib already has for courses
| Need | Present | Missing |
|---|---|---|
| Course outline | Pathway of kind *curriculum*, sections, resources, steps, prerequisites, exam date and replanning | Objectives, units, course brief |
| Material | Books, PDF, EPUB, notes, lectures, ordered lecture series with progress and transcripts | A lesson that joins them in order |
| Practice | Six question kinds, attempts with confidence and kind of mistake, explain-back | Question sets per lesson; mixed quizzes; hints in steps |
| Mastery | Five levels | Per objective; course map |
| Review | FSRS | Cards that come with a course |
| Assignment and project | Notes, manuscripts, comment threads | Submission, criteria, feedback, grade |
| Sharing | Export and import, decks, Drive backup | Course package; classes; identity |
| Outside courses | Coursera in the app | |

The research editor's collaborative epic (KEY-374) already says that accounts and sharing do not exist and are decided separately. The same holds here.

## 7. The proposed shape

### 7.1 One course model, three ways to fill it
- **Course engine** (KEY-525): brief, units, lessons, practice, quizzes, mastery map, assignments. Works for one learner, offline.
- **Premade** (KEY-526): courses BagLib publishes, with rights and review recorded.
- **Tutor-made** (KEY-527): the same course, written by a tutor for their students, with classes, submissions and feedback.
- **Quran teaching** (KEY-524): a track of its own, because its unit is the portion and the mushaf, not the lesson and the quiz. It uses the same people, classes and reports.

### 7.2 A course package
One file (`.baglibcourse`, a zip with a readable manifest and a list of checks): brief, units, lessons, questions, objectives, references, licence of each item, languages, version, author's signature. Books the student owns are *referred to* (edition and page), not copied, unless the rights allow it. Nothing in a package runs as code. A new version keeps the student's progress by stable ids. Later exports: Common Cartridge, H5P or xAPI, all open and documented; none is needed at first.

### 7.3 Stages, so that little depends on a server
| Stage | What works | Needs |
|---|---|---|
| **A. Alone** | Take and make courses on one computer; export and import packages | Schema approval |
| **B. By file** | Tutor gives a package; student returns a *work file* (answers, recordings, reflections); tutor gives back a *feedback file*. E-mail, USB or a shared folder | Identity keys on the device; signed files |
| **C. Local network or the user's own Drive** | Same files, carried automatically | Approval; read Kolibri's Morango first |
| **D. Online service** | Accounts, classes by code, live lessons, booking, payment | Server, running costs, law, moderation: a separate decision |

Stage B already gives a tutor-and-student loop and a Quran homework loop without accounts. It is the recommended first proof.

### 7.4 Rules
1. Attempt first; hints before answers; AI by KEY-434. No AI marks a certificate, an ijazah or recitation.
2. Religious content is reviewed by a named, qualified person before publishing; sources shown; differences of schools said; no rulings by AI.
3. Arabic and English equal; an Arabic course need not be translated.
4. No leagues, XP, public ranks; encouragement as in KEY-523.
5. The student owns their work and can take it out; a tutor sees only what the student sends or the class needs.
6. Certificates say exactly what was done, by whom it was judged, and that they are not an official qualification.

## 8. Children, safety, law and money (before stage D)
- **Minors:** guardian's account and consent; guardian can join or watch; no private messages outside the lesson; choice of teacher's gender; identity and background checks for teachers; a way to report, with a person who answers; recording only with consent, with a time limit. Women's and men's circles separated, as in Maqraa.
- **Egypt's personal data law 151 of 2020:** children's data is sensitive and needs the guardian's consent; transfer abroad needs a licence and a fitting country; executive regulations came out in 2025 **[search; sources differ on their number]**. A lawyer must be asked. Other countries' laws follow the students.
- **Money:** payments, refunds, tax and tutors' shares need a licensed provider. The ones in Egypt were not researched with a result **[unknown]**. Free teaching first avoids this.
- **Cost:** live video, storage of recordings and moderation are running costs; desktop BagLib has none today.
- **Recitation audio is personal data.** On the device by default.

## 9. Questions only the user can answer
1. Free service, paid, or both? Who pays the running costs?
2. Is the first audience the user's own students, or the public?
3. Children from the start, or adults first? (Recommended: adults first, or children through a guardian known to the tutor.)
4. May a server exist at all, given local-first? (Stages A to C need none.)
5. Which first premade course, and who reviews it?
6. Which qualified teachers advise on the Quran track?
7. An own programme name.

## 10. Suggested order
1. ADR for the course model and roles (schema gate). 2. Course engine, stage A, with one short real course. 3. Tutor editor and package. 4. Stage B loop with one tutor and two students. 5. Quran lesson page with marks and homework by file. 6. Three reviewed premade courses. 7. Decide on stage D with what was learned.

## 11. Not verified
ibo.org (bot check, not passed); Khan's help pages (403), so its rules are from search summaries, its course page was seen live; Moodle, Teachable, CK-12, OpenStax, Nafham, Bayyinah, QuranReflect, Tarteel's plans and prices. Hifz tools are known from vendors' words. No account was made anywhere.

## 12. Sources
Live: khanacademy.org/math/arithmetic and its unit 1. Own: khanmigo.ai, github.com/Khan/perseus, learningequality.org/kolibri, kolibri.readthedocs.io, kolibri-studio.readthedocs.io, qutor.com (home, evaluation, fees), maqraa.sa (home, info), zad-academy.com, seekersguidance.org, quran.com/learning-plans, getquranic.com, studioarabiyaeg.com, preply.com/how-it-works, mathacademy.com, brilliant.org, ocw.mit.edu, thenational.academy, rwaq.org, edraak.org, support.google.com (Classroom), h5p.org, 1edtech.org, xapi.com, adaptlearning.org. Third: Wikipedia (IB, its programmes, Khan Academy, Ijazah, Bloom's 2 sigma, Edraak, Preply). Search: support.khanacademy.org, ibo.org pages, journals.sagepub.com/doi/10.3102/00028312231208687, cms.law, andersen, docs.moodle.org, support.outschool.com.
