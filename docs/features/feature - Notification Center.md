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
