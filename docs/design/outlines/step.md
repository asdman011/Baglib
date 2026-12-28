# 14b · Pathway steps

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

Each step, its pages or minutes, and its circle.

- **State:** approved and built
- **Design:** https://claude.ai/artifact/TFQ3j3UPNtZiqyknZGA5HH (private to the user) · saved 2026-12-28, version 1798416874-412a
- **Pictures:** 39. A name in `this form` is a picture: `docs/design/previews/step/<name>.webp`. Its page is `docs/design/canvases/step/<name>.dc.html`, and online it is `<design>#artboard-<name>`.

## Pages

### Overview

- Overview · `Main`

### English

**Each step opens its own part, and a small circle shows what is left**

- A review and a course are steps too · `PathTasks` `ar-PathTasks`
- Choosing the pages for a step · `StepSet` `ar-StepSet`
- Choosing the minutes for a step · replaced by the built screen · `StepSetTime` `ar-StepSetTime`
- In the reader: a small circle in the top bar · `StepRead` `ar-StepRead`
- A click shows the pages left and the next step · `StepReadOpen` `ar-StepReadOpen`
- After page 31 the circle is full and the step ticks itself · `StepDone` `ar-StepDone`
- In a lecture: next to the Note button · `StepListen` `ar-StepListen`
- A click shows the minutes left and the next step · `StepListenOpen` `ar-StepListenOpen`
- In a review: beside More, with the cards left · `StepReview` `ar-StepReview`
- In a Coursera course: next to Note, with the parts left · `StepCourse` `ar-StepCourse`

**Add to pathway, in the three-dot menus**

- In the reader · `AddReader` `ar-AddReader`
- Added, and the pages can be chosen · `AddedReader` `ar-AddedReader`
- In a lecture · `AddLecture` `ar-AddLecture`
- In a Coursera course · `AddCourse` `ar-AddCourse`
- On a review deck · `AddDeck` `ar-AddDeck`
- While reviewing a deck · `AddReview` `ar-AddReview`

**A video step, as built after your try on 28 December**

- The whole video by default · `built-video-01-whole` `ar-built-video-01-whole`
- The small time menu · `built-video-02-time` `ar-built-video-02-time`
- Only a part is chosen · `built-video-03-part` `ar-built-video-03-part`
