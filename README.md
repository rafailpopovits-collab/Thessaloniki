# Thessaloniki Trip

Offline-first web app (PWA) for the school trip on **Thursday 17 Dec 2026**: bus at 08:00, back around 14:00, Europe/Athens time.

Plain HTML, CSS and vanilla JS. No frameworks, no build step, and no network requests at runtime. Fonts, icons and data all live in the app.

## Screens
- **Home**: the countdown to the bus as four split-flap tiles (days, hours, minutes, seconds), with today's checklist below it. On trip day it counts down to 08:00, then to getting back at 14:00. After 16:00 it says *Trip done*.
- **Checklist**: seven lists (Sunday, Mon–Tue, Wednesday night, Thursday morning, and three packing lists). Each has its own progress, plus an overall %. Tap *Edit* to rename, reorder, delete or add items.
- **Cash**: a budget list (starts with food and shoes/clothes, editable), your starting cash, and a purchase log (`3,50` and `3.50` both work). Delete has an undo. *Cash left* turns red if you go over.
- **Gifts**: who it's for, a max price, a bought toggle, an x-of-y tally and a budget line.
- **Devices**: what each device is for, the shot list and camera settings.
- **Meet-up** (clock button, top right): pick a time, or tap 15/30/45 min or 1 hour. It turns orange at 15 minutes and red at 5, with a beep, a buzz and a notification at 15, 5 and 0. Anything a phone doesn't support is skipped. The top-bar button shows the time left on every screen.
- **Settings** (sliders button, top right): install help, backup (copy or save a file), restore (paste or choose a file), trip-day preview, reset, about.

All data stays in `localStorage` under one key, `thessaloniki-trip:v1`.

## Design rules
- Type: **Fraunces** for headings and digits, **Atkinson Hyperlegible** for everything else.
- Day plan, bus spot, phone numbers and shot list are all kept on the phone. The repo is public, so never put real numbers in the code.
- Themes: six flat palettes, picked in Settings (`theme.js` + the `[data-theme]` blocks in `style.css`), saved on the phone and not part of the backup.
- Colour: the default is flat colours from *The Starry Night*: ground `#14213d`, ink `#f4ecd8`, accent `#e9b949` (at most one gold thing per screen), support `#3d6b8f`.
  - Tints of these colours are used for dividers and secondary text.
  - Orange and red are only for the meet-up warnings and overspending.
- No gradients, shadows, blur or emoji. The icons are inline SVG line icons with a 1.5px stroke.
- Every corner is 6px. Lists are plain sections divided by a 1px line, never cards inside cards.
- Motion: only the digit flip, and none when *Reduce motion* is on.

## Fonts and licences
Both fonts are bundled in `fonts/` as latin subsets, so the app never contacts Google. Both are under the SIL Open Font License 1.1. The full licence texts are in `fonts/OFL-*.txt`.
- Fraunces: Copyright 2018 The Fraunces Project Authors.
- Atkinson Hyperlegible: Copyright 2020 Braille Institute of America, Inc.

## Run locally
```sh
python3 -m http.server 8080
# then open http://localhost:8080
```
**Preview mode:** add `?now=2026-12-17T10:30` to the URL to run the app on a simulated Athens clock. Nothing is saved while previewing. Settings has quick links for this.

## Add to home screen
- **iPhone (Safari):** open the link, tap the Share button, then *Add to Home Screen* and *Add*.
- **Android (Chrome):** open the link, open the menu (the three dots), then *Add to Home screen* or *Install app*.

Open the app once while online. After that it works with no internet.

## Updating
After changing any file, bump `VERSION` in `sw.js` (and `VERSION` in `app.js`, which Settings shows). Phones then fetch the new files and offer a *Reload* button.
