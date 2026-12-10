# Notification Center (KEY-599)

## Research (Gemini 4 Neon High, 2026-12-10; links checked where marked)
- Toasts: auto-dismiss after about 5 s is accepted for plain toasts; newest goes on top; toasts with action buttons should persist. **Verified** by Claude on https://carbondesignsystem.com/components/notification/usage/
- Atlassian flags: no auto-dismiss for critical items, newest on top: https://atlassian.design/components/flag/usage (not opened by Claude)
- WCAG 2.2.1 / 2.2.2 timing: https://www.w3.org/WAI/WCAG21/Understanding/timing-adjustable.html (not opened)
- role="status" = polite live region; keep the live region mounted: https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/status_role (not opened)
- Windows Do Not Disturb sends notifications quietly to the center: https://support.microsoft.com/en-us/windows/experience/notifications-and-do-not-disturb-in-windows (not opened)
- Patterns (no dependency added): sonner, react-hot-toast (MIT), react-toastify (MIT), notistack (MIT), Novu (MIT + enterprise), Knock (unconfirmed licence).
- Hypotheses not adopted: per-priority durations, Athan breaking through focus (the user asked for no sound and no pop-up in focus), tiered retention, Today/Earlier sections.

## Decisions
- Source is derived from `kind` + `key` (deck-sync → cards), no stored field.
- Core `notifications:*` IPC + `electronAPI.notifications`; works with any add-on off; turned-off add-ons publish nothing and their records are hidden.
- Pop-ups: top start corner under the launcher, slide from the start side (mirrored in RTL), 5 s, pause on hover/focus/background, max 3, reduced motion respected; none in focus (Zen) mode, one "arrived while focusing" summary after.
- OS banner only when no BagLib window has focus.

## Settings > Notifications (KEY-603, 2026-12-10)

Verified (implemented and live-checked in Arabic and English):
- One JSON preference value, `notifications.preferences.v1`, in the settings store (no schema change):
  - pop-up length: 5, 8 or 12 s;
  - notification sound: none (default), a short soft tone generated in the app (one note, no melody), or the operating system's alert sound;
  - volume, with a test button;
  - per source: show pop-ups, play sound, and during focus mode (silent / pop-up / pop-up with sound).
- Focus exceptions apply to every source, not only prayer times. The main process publishes an allowed record as `new` while focused; everything else stays `suppressed`. Quiet hours always win.
- Prayer times: the Athan has its own sound, and the notification tone never doubles it. "Pop-up with sound" there means the Athan sound. The KEY-601 Prayer times choice is the fallback until the user sets prayer times on this page.
- Add-ons that are turned off are not listed on the page.
- The notification center has a settings button that opens this page. The OS banner (while BagLib is in the background) follows the same pop-up and sound choices.

Open: OS banners while BagLib is in the background are still not live-tested (the harness fakes window focus).

## Quiet times and the prayer-time lock (KEY-606, 2026-12-10)

Verified (implemented, unit-tested and live-checked in Arabic and English):
- **Quiet times:** a list of daily time windows (up to 12), stored in `notifications.preferences.v1` under `quiet`. Each window has a name, on/off, start and end (may cross midnight), and "lock BagLib during this time" (for example a Quran wird).
  - None by default.
  - The old single quiet window from Prayer times carries over until the user edits the list.
  - A quiet time silences every notification, with no focus exceptions.
- **Prayer-time lock:** off by default. It starts at the Athan or 5/10 min before it, ends 10/15/20/30 min after the Iqamah (default 15), and can be set per prayer.
  - The Athan still plays during it. Notifications are stored silently.
  - There is no prayer lock when the Athan add-on is off.
- **Lock screen:** shown in every BagLib window, with everything behind it inert. It shows the minutes left.
  - "Bypass the lock now" is allowed by default. A bypass lasts until that lock ends.
  - After a bypass, a note links to Settings, where bypass can be turned off.
  - With bypass off, the main process refuses to unlock.
- The quiet-hours box was removed from Prayer times, which now points to Settings > Notifications.

Assumptions / limits:
- Times follow the prayer-location clock, like the Athan.
- An Isha lock that runs past midnight can end early, because the next day's times replace it at midnight.
- The real prayer-time lock was checked only in unit tests (live tests cannot wait for a real prayer time); the quiet-time lock was checked live.
