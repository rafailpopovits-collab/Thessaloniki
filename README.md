# Thessaloniki Trip 🌌

Offline-first mobile web app (PWA) for the school trip on **Thursday 17 Dec 2026** (bus 08:00, back ~14:00, Europe/Athens time).

Plain HTML + CSS + vanilla JS. No frameworks, no build step, no external requests.

## Features
- **Countdown** to the bus. Switches to *Trip mode* on 17 Dec and shows *Trip done ✅* after 16:00.
- **Today card**: shows the checklist for the current day automatically.
- **Checklists**: tick items, see progress per group and overall %, and add, edit, reorder or delete items.
- **Cash tracker**: set your starting cash, log purchases (comma decimals OK), delete with undo. "Cash left" turns red if you go over.
- **Meet-up timer**: big countdown. Turns orange at 15 min and red at 5 min, with sound, vibration and notification alerts at 15, 5 and 0 min.
- **Gift list**: max € per gift, a bought toggle, and an x/y counter.
- **Camera cheat-sheet**.
- **Settings**: export (copy JSON), import, and reset.

All data stays in `localStorage` under `thessaloniki-trip:v1`.

## Run locally
```sh
python3 -m http.server 8080
# open http://localhost:8080
```
To preview trip mode, add `?now=2026-12-17T10:00` to the URL. It simulates the Athens clock.

## Add to home screen
- **iPhone (Safari):** open the link → Share button → *Add to Home Screen* → *Add*.
- **Android (Chrome):** open the link → ⋮ menu → *Add to Home screen* / *Install app*.

Open it once while online. After that it works fully offline.

## Updating
After changing any file, bump `VERSION` in `sw.js` so phones pick up the new version.
