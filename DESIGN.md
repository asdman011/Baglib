---
version: alpha
name: BagLib
description: A calm study library in Arabic and English. Ink on parchment by day, parchment on night blue in the dark.
colors:
  primary: "#1e3e2b"
  light:
    canvas: "#efece4"
    surface: "#f8f6f0"
    surface-raised: "#ffffff"
    border: "#dcd4c3"
    text: "#2c221a"
    text-muted: "#6e5e4f"
    primary: "#1e3e2b"
    primary-text: "#1e3e2b"
    primary-contrast: "#ffffff"
    accent: "#b45309"
    citation: "#9a4508"
    here: "#e3ebe2"
    success: "#166534"
    warning: "#92400e"
    danger: "#991b1b"
    focus: "#2a576f"
  dark:
    canvas: "#0e161b"
    surface: "#141f26"
    surface-raised: "#1c2a33"
    border: "#223440"
    text: "#efece4"
    text-muted: "#95a8b5"
    primary: "#2d5a3f"
    primary-text: "#8fd0a8"
    primary-contrast: "#ffffff"
    accent: "#fbbf24"
    citation: "#e6ac63"
    here: "#1e3427"
    success: "#4ade80"
    warning: "#fbbf24"
    danger: "#f87171"
    focus: "#6ba7c7"
typography:
  title:
    fontFamily: Reem Kufi
    fontSize: 20px
  window-title:
    fontFamily: Reem Kufi
    fontSize: 18px
  body:
    fontFamily: Tajawal
    fontSize: 16px
  control:
    fontFamily: Tajawal
    fontSize: 14px
  hint:
    fontFamily: Tajawal
    fontSize: 12px
  source:
    fontFamily: Amiri
    fontSize: 22px
rounded:
  control: 8px
  field: 10px
  card: 12px
  window: 16px
  chip: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  xxl: 32px
omitted:
  - section: motion
    reason: No design decision about movement has been recorded yet
---

# The look of BagLib

The values above are those of the app (`src/renderer/app/globals.css`). `node docs/design/tools/design.mjs check` compares the colours. In code always use the names (`bg-surface`, `text-text-muted`, `bg-primary`), never a colour by its number. All designs, with pictures, are in [docs/design](docs/design/README.md).

## Overview

BagLib feels like a quiet reading room: parchment, ink, one green. The page the user studies is the loudest thing on the screen. Arabic and English are equal: everything works from right to left and from left to right, in the light and in the dark theme.

## Colors

- **Canvas, surface, raised:** the floor, a sheet on it, and what lies on the sheet.
- **Evergreen (`primary`):** the one main action of a screen. In the dark theme green words use `primary-text`; `primary` is only for what stands behind white words. Mixing them up makes words unreadable.
- **Amber (`citation`):** says where a text is from, and nothing else.
- **Danger, warning, success:** only for what they say. **Focus:** the ring of the keyboard.

## Typography

Three voices: **Amiri** for texts (ayahs, hadith, poems), **Tajawal** for the user's own words and every control, **Reem Kufi** for the names of screens and windows. Nothing under 12 pixels in new work. Arabic needs room above and below for its vowel signs: never cut a line of it.

## Layout

The top of the window is 48 high, the bar of a screen 56. Buttons are 32, 36 or 38 high. A screen has one bar: its name, search, sort and filter, one action, the rest. Use logical directions (`start`, `end`), never left and right.

## Elevation & Depth

Edges are lines, not shadows. A menu has a soft shadow and a window the deepest one.

## Shapes

8 for small buttons and chosen rows, 10 for fields and the action in a bar, 12 for cards and menus, 16 for windows, round for chips.

## Voice & Content Strategy

Plain words, in the user's language, that say what happens. A fault says what happened, whether anything is lost, and what to do; never a technical message. Every word comes from the two language files.

## Components

- **One bar:** `ScreenBar`, with `FilterMenu`.
- **One menu, always in four groups:** open, keep, take, the rest. `oneMenu`.
- **A source:** a dash and a name in amber, `— Al-Fatihah 1:4`. `citation`.
- **One note box** on every screen: write, speak or colour from the same small box.
- Buttons, windows, tabs, messages and empty states are in `src/renderer/components/ui/`; examples in [DesignSystem.md](docs/design/DesignSystem.md).

## Do's and Don'ts

- Do look at the picture of a design before building it, in both languages.
- Do keep one green button on a screen and leave everything else quiet.
- Don't repeat an action in a second place, and don't stack bars.
- Don't bring back what the user removed: see [decisions](docs/design/decisions.md).
- Don't use amber for "new", "featured" or decoration.
