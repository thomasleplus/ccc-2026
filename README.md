# 40C3 Planner

[![NPM](https://github.com/thomasleplus/ccc-2026/actions/workflows/npm.yml/badge.svg?branch=main)](https://github.com/thomasleplus/ccc-2026/actions?query=workflow:"NPM"+branch:main)

> [!WARNING]
> **Use at your own risk.** This app was coded with AI. It comes with no guarantee of any kind: it may not work, the
> schedule may be inaccurate or incomplete, and your picks and notes may be lost. Always check the official schedule.

Personal, offline-capable planner for the
[40th Chaos Communication Congress](https://events.ccc.de/congress/2026/) (40C3, 27–30 December 2026, Hamburg Messe).

**Open the app: <https://thomasleplus.github.io/ccc-2026/>**

- Day timelines grouped by time slot, with Must / Maybe / Skip picks and private notes
- "My picks" view with gaps and overlapping Musts flagged, plus a Now / Next banner
- Search, track filter and language filter (English or German talks)
- Room directory: which hall each stage is in, what is on now and next, and your picks there
- Generic `.ics` export (with optional reminders) to open in any calendar app
- Backup file or `#import=` link to move picks between devices
- Installable on Android and usable offline

As in the official Fahrplan, a congress day runs from 06:00 to 06:00: a talk at 00:25 is listed under the day before.

## Privacy

Picks and notes are stored only in the browser's `localStorage`. The app has no backend, no analytics,
no third-party code and no third-party requests; a Content Security Policy restricts it to its own origin.
The repository contains only public schedule data.

## Spirit of this repository

This repository lives for a few weeks: it is built before the conference, used during it, and archived after it.
So the app has no runtime dependencies, no build step and no third-party requests, and everything it does use is
pinned to versions picked when the repository was created. Nothing needs updating after the conference. See
[NEW_CONFERENCE.md](NEW_CONFERENCE.md) for the full rationale and for how to start the next planner from this one.

## Layout

| Path                                      | Purpose                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------ |
| `index.html`, `app.css`, `js/`            | The app (vanilla ES modules, no dependencies, no build step)                   |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline support and installation                                               |
| `data/sessions.json`                      | Schedule data and room list, generated                                         |
| `scripts/build_data.py`                   | Builds `data/sessions.json` from the Fahrplan export in `raw/` (gitignored)    |
| `scripts/make_icons.py`                   | Draws the icons (standard library only)                                        |
| `tests/`                                  | Unit tests for the schedule, storage and `.ics` logic, partly on the real data |
| `NEW_CONFERENCE.md`                       | Guide for starting the planner of the next conference from this repository     |

## Commands

```sh
node --test tests/*.test.js     # run the tests
python3 scripts/build_data.py   # rebuild data/sessions.json after saving raw/schedule.json
python3 scripts/make_icons.py   # redraw the icons
python3 -m http.server 8026     # serve locally on http://localhost:8026
```

To refresh the schedule, download the official Fahrplan export and run the build script:

```sh
curl -o raw/schedule.json https://api.events.ccc.de/congress/2026/schedule.json
python3 scripts/build_data.py
```

Only the five curated stages of the Fahrplan are kept; the community events of assembly rooms that the export also
carries are left out, and the script lists them. Hall names come from the room descriptions of the export. Abstracts
are Markdown, turned into the few HTML tags the app allows.

Add `?now=2026-12-28T11:30` to the URL to freeze the clock (Hamburg time) and check the Now / Next banner.

## Deploy

GitHub Pages, "Deploy from a branch", branch `main`, folder `/`. The service worker serves cached files first and
refreshes them in the background, so a new deploy shows up on the second load. After changing the list of files,
update `FILES` in `sw.js` and bump `CACHE`.

## Before archiving

1. Run the lint workflow (`super-linter.yml`) once from the Actions tab: it only runs by hand. Or run Super-Linter
   locally with Docker, adding the rest of the workflow's `env` block (all but the tokens) as more `-e` flags:

   ```sh
   docker run --rm -v "$PWD":/tmp/lint -e RUN_LOCAL=true -e DEFAULT_BRANCH=main -e LINTER_RULES_PATH=. \
     -e FILTER_REGEX_EXCLUDE='(data/sessions\.json)$' -e VALIDATE_GIT_COMMITLINT=false \
     ghcr.io/super-linter/super-linter:v9.0.0
   ```

2. Archive the repository (Settings, General, Danger Zone).

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) for details on our code of conduct and the process for submitting pull requests.

## Security

Please read [SECURITY.md](SECURITY.md) for details on our security policy and how to report security vulnerabilities.

## Code of Conduct

Please read [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for details on our code of conduct.

## License

This project is licensed under the terms of the [LICENSE](LICENSE) file.
