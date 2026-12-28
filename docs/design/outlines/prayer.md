# 19 · Prayer and Islamic studies

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

The prayer times and their place, the athan and its messages, the lock at prayer, dhikr times, and the Islamic studies page with the daily wird.

- **State:** drawn; suggestions wait · Jira KEY-934
- **Design:** https://claude.ai/artifact/RsT5XGnnjyQdKBaGqAF4fz (private to the user) · saved 2026-12-29, version 1798496462-2f7b
- **The app has changed since; not shown here yet:** the town is chosen from a list and its times are shown at once; the right times for every town; plain messages (KEY-939)
- **Pictures:** 99. A name in `this form` is a picture: `docs/design/previews/prayer/<name>.webp`. Its page is `docs/design/canvases/prayer/<name>.dc.html`, and online it is `<design>#artboard-<name>`.
- **Names:** `…-now` is the app as it is, `…-better` the drawn suggestion, `ar-…` the Arabic interface.
- **Not tried:** How the athan sounds, a message while BagLib is closed, finding the place through the internet, a touch screen, everything with the keyboard alone

## Suggestions

### PRA-01 · It says Cairo and shows the times of Makkah

Broken · Medium work · **Repaired on 29 December 2026 (KEY-939)** · `pra-city-03-now` `ar-pra-city-03-now`

- Now: The card names “Cairo, Saudi Arabia”, and Fajr stands at 5:36. In Cairo it is 5:18, and Maghrib comes three quarters of an hour earlier. The athan and the reminders follow the wrong times too.
- Change: A town you type brings its own place, time zone and method. A town BagLib does not know is never kept with the times of another.
- Gain: You can trust the times.

### PRA-05 · Maghrib is three minutes late, sunrise three minutes early

Broken · Small work · **Repaired on 29 December 2026 (KEY-939)** · `pra-city-05-now` `ar-pra-city-05-now`

- Now: BagLib adds the height of Makkah above the sea, 277 metres, also to Cairo, and shows it nowhere. In Makkah itself Maghrib stands at 5:51, where the calendar gives 5:48.
- Change: The times are calculated without the height, as the printed calendars do it.
- Gain: Maghrib is the same as in the mosque.

### PRA-02 · To get right times you must know numbers

Confusing · Medium work · **Partly built on 29 December 2026 (KEY-939): the town is chosen from a list, the times are shown at once; numbers only for a town that is not in the list** · `pra-set-02-now` `pra-set-02-better` `ar-pra-set-02-now` `ar-pra-set-02-better`

- Now: It asks for your time zone in English, for latitude and longitude, and for the method of calculation. Hardly anybody knows these.
- Change: You type your town and choose it from a list, which works without internet. “Find my place” is there as well. The rest follows by itself and can still be changed.
- Gain: Right prayer times in a few seconds.

### PRA-03 · One window, seven screens long

Confusing · Medium work · **Waiting for the user** · `pra-set-02-now` `pra-set-02-better` `ar-pra-set-02-now` `ar-pra-set-02-better`

- Now: Every prayer and every dhikr has its own box with all its choices open. “Save” stands at the very end, and nothing says so.
- Change: One line for each prayer with its time, reminder and athan. The dhikr times are one step further. Changes are kept at once.
- Gain: You see everything about the five prayers at one glance.

### PRA-06 · Four finished things that nobody can reach

Confusing · Medium work · **Waiting for the user** · `pra-alert-02-now` `pra-alert-02-better` `ar-pra-alert-02-now` `ar-pra-alert-02-better`

- Now: BagLib can correct the Hijri day by one or two, let you hear the athan before you choose it, bring more athan recordings, and take the times from your mosque. The buttons for this are on a part of Home that is never shown.
- Change: The Hijri day and “listen” come into the window of the prayer times. More recordings follow there. I would leave out the times from a mosque for now: they need internet and a name that is hard to find.
- Gain: What was built can be used.

### PRA-07 · “Custom angles” can be chosen, but not written

Confusing · Small work · **Waiting for the user** · `pra-city-06-now` `pra-city-06-better` `ar-pra-city-06-now` `ar-pra-city-06-better`

- Now: There is no field for the angles anywhere. BagLib then quietly uses 18.5 and 17 degrees.
- Change: Two fields appear, and below them the times they give today.
- Gain: Who follows a special calendar can set it.

### PRA-08 · Your wird stands here twice, or stands here without existing

Confusing · Medium work · **Waiting for the user** · `pra-isl-01-now` `pra-isl-01-better` `ar-pra-isl-01-now` `ar-pra-isl-01-better`

- Now: Before you set a wird it already says “Surah 1 · Ayah 1, daily reading and revision cycle”. After you set one, the same wird is in two boxes with different words, and only the lower one is right.
- Change: One box: first “Set my wird”, later today’s pages, how far you are, and one button.
- Gain: You see what to read today.

### PRA-11 · The button that stops the athan is hard to find

Confusing · Small work · **Waiting for the user** · `pra-al-lib-now` `pra-al-lib-better` `ar-pra-al-lib-now` `ar-pra-al-lib-better`

- Now: A bare underlined “Stop audio” lies in the other corner, on top of the button of the assistant.
- Change: “Stop the athan” stands in the message itself.
- Gain: One look, one press.

### PRA-04 · Question marks where a sign was lost

Untidy · Small work · **Repaired on 29 December 2026 (KEY-939)** · `pra-set-02-3-now` `pra-set-02-3-better` `ar-pra-set-02-3-now` `ar-pra-set-02-3-better`

- Now: “Minutes from prayer (?)”, “After-prayer adhkar ? Dhuhr”, and in the message “Upcoming Maghrib prayer ? 15 minutes”.
- Change: The right signs come back.
- Gain: It reads as it was meant.

### PRA-09 · A grey bar, and digits of two kinds

Untidy · Small work · **Waiting for the user** · `pra-wird-04-now` `pra-wird-04-better` `ar-pra-wird-04-now` `ar-pra-wird-04-better`

- Now: The bar of your progress looks like part of another program. In Arabic it says «0 / ٦٠٤».
- Change: The bar in the colours of BagLib, one kind of digits.
- Gain: Easier to read.

### PRA-10 · The same day in two ways of writing the hour

Untidy · Small work · **Waiting for the user** · `pra-lock-03-now` `ar-pra-lock-03-now`

- Now: Here the lock ends at “01:48”, on Home the prayer is at “1:13 AM”. In Arabic the digits are mixed as well.
- Change: One way of writing the hour everywhere.
- Gain: No doubt whether it is morning or afternoon.

## Scenarios

### Your place and the times

- **The way there** · `pra-set-01-now` `ar-pra-set-01-now` · PRA-02
  - PRA-02 here: On Home itself nothing leads here, and nobody asks where you live. The times are those of Makkah until you find this button.
  - The prayer times have a place of their own in the settings.
- **The window** · `pra-set-02-now` `pra-set-02-better` `ar-pra-set-02-now` `ar-pra-set-02-better` · PRA-02, PRA-03
- **Another town** · `pra-city-01-now` `pra-city-01-better` `ar-pra-city-01-now` `ar-pra-city-01-better` · PRA-01
  - PRA-01 here: You type “Cairo”, as anybody would.
- **It says: saved** · `pra-city-02-now` `ar-pra-city-02-now` · PRA-01
  - PRA-01 here: “Schedule saved”. The numbers below still belong to Makkah.
- **Home with the wrong times** · `pra-city-03-now` `ar-pra-city-03-now` · PRA-01
- **Everything typed by hand** · `pra-city-04-now` `ar-pra-city-04-now`
  - With the right numbers in all five fields the times are right.
- **Then Home is right** · `pra-city-05-now` `ar-pra-city-05-now` · PRA-01, PRA-05
  - PRA-01 here: The country is still “Saudi Arabia”.
  - Fajr, Dhuhr, Asr and Isha are right. Compared with a second calculation for ten cities on three days of the year: never more than a minute apart.
- **A time zone it does not know** · `pra-tz-01-now` `ar-pra-tz-01-now` · PRA-01
  - PRA-01 here: “Could not complete the action. Retry and check that the reference is available.” Nobody can guess from this that the time zone is meant. It belongs to the same repair.
- **Your own angles** · `pra-city-06-now` `pra-city-06-better` `ar-pra-city-06-now` `ar-pra-city-06-better` · PRA-07

### Athan and reminders

- **Each prayer** · `pra-set-02-1-now` `ar-pra-set-02-1-now` · PRA-03
  - PRA-03 here: The same box five times.
- **Dhikr times** · `pra-set-02-3-now` `pra-set-02-3-better` `ar-pra-set-02-3-now` `ar-pra-set-02-3-better` · PRA-03, PRA-04
  - PRA-03 here: Seven more boxes, all switched off.
- **The end of the window** · `pra-set-02-5-now` `ar-pra-set-02-5-now` · PRA-03
  - PRA-03 here: “Save” is only here, six screens below the town.
- **A reminder of your own** · `pra-cus-01-now` `ar-pra-cus-01-now`
  - You name it and choose a prayer or an hour.
- **Saved** · `pra-cus-02-now` `ar-pra-cus-02-now`
  - It takes your name and says that it is saved.
- **The athan sounds** · `pra-al-lib-now` `pra-al-lib-better` `ar-pra-al-lib-now` `ar-pra-al-lib-better` · PRA-11
  - The message comes on every screen, with the name and the time of the prayer.
- **Stopped** · `pra-al-stop-now` `ar-pra-al-stop-now`
  - It is silent at once and the button is gone.
- **The list of messages** · `pra-al-list-now` `ar-pra-al-list-now` · PRA-04
  - PRA-04 here: Here the question mark stands in the message.
  - What came today, with “Snooze for 10 minutes”.
- **Before the prayer** · `pra-alert-02-now` `pra-alert-02-better` `ar-pra-alert-02-now` `ar-pra-alert-02-better` · PRA-06
  - Fifteen minutes before, without the athan.

### The lock at prayer time

- **The way there** · `pra-ntf-01-now` `ar-pra-ntf-01-now`
  - Under notifications.
- **Switched off** · `pra-lock-01-now` `ar-pra-lock-01-now`
  - Off until you want it, and well explained.
- **Switched on** · `pra-lock-02-now` `ar-pra-lock-02-now`
  - You choose from when, until when, and for which prayers.
- **The time has come** · `pra-lock-03-now` `ar-pra-lock-03-now` · PRA-10
  - Calm and clear: which prayer, until when, how many minutes. The athan can be stopped here.
- **Opened early** · `pra-lock-04-now` `ar-pra-lock-04-now`
  - It opens, and tells you kindly that you can make the lock firm.

### Islamic studies

- **The first time** · `pra-isl-01-now` `pra-isl-01-better` `ar-pra-isl-01-now` `ar-pra-isl-01-better` · PRA-08
  - Quran, Sunnah and poetry with one search above them.
- **Setting the wird** · `pra-isl-02-now` `ar-pra-isl-02-now`
  - Three plain questions. It says at once how many pages a day this means.
- **Over the five prayers** · `pra-wird-01-now` `ar-pra-wird-01-now`
  - Four or five pages with each prayer, and a reminder for each if you like.
- **Your own number of days** · `pra-wird-02-now` `ar-pra-wird-02-now`
  - The pages are calculated while you type.
- **With a wird** · `pra-wird-04-now` `pra-wird-04-better` `ar-pra-wird-04-now` `ar-pra-wird-04-better` · PRA-08, PRA-09
  - PRA-08 here: The upper box still says “Surah 1 · Ayah 1”, the lower one “Pages 1–21”.
- **Today’s pages** · `pra-wird-05-now` `ar-pra-wird-05-now`
  - The Quran opens at the right page, and the bar says how much is left today.
- **Did you finish?** · `pra-wird-06-now` `ar-pra-wird-06-now`
  - One question, one press.
- **Finished** · `pra-wird-07-now` `ar-pra-wird-07-now`
  - The bar turns green.
- **Back here** · `pra-wird-08-now` `pra-wird-08-better` `ar-pra-wird-08-now` `ar-pra-wird-08-better` · PRA-08
  - PRA-08 here: It says that today is complete, twice, and still offers “Read today’s target”. The lower box offers it too.
- **Going on where you were** · `pra-isl-06-now` `ar-pra-isl-06-now`
  - Each opens at the place where you stopped.
- **Searching** · `pra-isl-04-now` `ar-pra-isl-04-now` · SEA-02
  - Ayahs with their meaning, then hadiths.
- **Nothing found** · `pra-isl-05-now` `ar-pra-isl-05-now` · SEA-03
  - SEA-03 here: “No matching books found” for ayahs and hadiths. Repaired together with KEY-937.

### Sizes, themes, switched off

- **A small window** · `pra-isl-min-now` `ar-pra-isl-min-now`
  - Fits.
- **A large screen** · `pra-isl-fhd-now` `ar-pra-isl-fhd-now`
  - Keeps a good width.
- **The other theme** · `pra-isl-th-now` `ar-pra-isl-th-now`
  - Everything can be read.
- **Prayer times switched off** · `pra-off-01-now` `ar-pra-off-01-now`
  - The prayer times leave the list of the settings.
- **The wird without them** · `pra-off-02-now` `ar-pra-off-02-now`
  - Only the reminders that need no prayer times are offered.

## Other pages

### Overview

- Overview · `Main`
