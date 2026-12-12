# 40C3 Planner

[![NPM](https://github.com/thomasleplus/ccc-2026/actions/workflows/npm.yml/badge.svg?branch=main)](https://github.com/thomasleplus/ccc-2026/actions?query=workflow:"NPM"+branch:main)

> [!WARNING]
> **Use at your own risk.** This app was coded with AI. It comes with no guarantee of any kind: it may not work, the
> schedule may be inaccurate or incomplete, and your picks and notes may be lost. Always check the official schedule.

Personal, offline-capable planner for the
[40th Chaos Communication Congress](https://events.ccc.de/congress/2026/) (40C3, 27–30 December 2026, Hamburg Messe).

**Open the app: <https://thomasleplus.github.io/ccc-2026/>**

- Day timelines grouped by time slot, with Must / Maybe / Skip picks and private notes
- "My picks" view, all or only Musts or Maybes, with gaps and overlapping Musts flagged, plus a Now / Next banner
- Search, track filter and language filter (English or German talks)
- Room directory: which hall each stage is in, what is on now and next, and your picks there
- Generic `.ics` export (with optional reminders) to open in any calendar app
- Backup file or `#import=` link to move picks between devices
- Share links: send friends your name and your Must and Maybe picks, and see theirs on the session cards
- Installable on Android and usable offline

As in the official Fahrplan, a congress day runs from 06:00 to 06:00: a talk at 00:25 is listed under the day before.

## Privacy

Picks, notes and friends' shared picks are stored only in the browser's `localStorage`. The app has no backend, no analytics,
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

## Import and export formats

These formats are stable for the life of the app, so scripts can produce or read them. Every format identifies a
session by its `id`: the Fahrplan session code, such as `9YJPRF`, which does not change when the schedule is
refreshed. The sessions, with their IDs, times, rooms and official URLs, are in `data/sessions.json`, which is also
served at <https://thomasleplus.github.io/ccc-2026/data/sessions.json>. Its fields are described in step 3 of
[NEW_CONFERENCE.md](NEW_CONFERENCE.md).

### Backup file

"Download backup" in the Data view saves `40c3-picks.json`; "Import backup…" reads the same format back:

```json
{
  "picks": { "9YJPRF": "must", "WGRWLH": "maybe", "V7EXWG": "skip" },
  "notes": { "9YJPRF": "Sit near the front" }
}
```

- `picks` maps a session ID to `"must"`, `"maybe"` or `"skip"`. Sessions without a pick are absent.
- `notes` maps a session ID to the private note, as plain text.
- On import, other top-level fields are ignored, and entries are dropped without warning when the ID is not a session
  of `data/sessions.json` (or does not match `^[\w-]{1,40}$`), the pick is not one of the three values, or the note is
  empty. Notes are cut at 4000 characters.
- Nothing changes until the user chooses "Merge into mine", where the imported entry wins for each session in both
  files, or "Replace mine".
- The file has no version field. It is the same object as the app keeps in `localStorage` under `40c3-planner.v1`.

### Transfer link

"Copy transfer link" makes a link that carries the same object as the backup file:

```text
https://thomasleplus.github.io/ccc-2026/#import=<payload>
```

`<payload>` is the JSON object, encoded in UTF-8 and then in base64url (RFC 4648, section 5) without `=` padding.
The payload sits after the `#`, which browsers never send to the server. Opening the link shows the same Merge /
Replace choice as a backup file, then removes the payload from the address bar. For example, to make a link:

```sh
node -e 'const state = { picks: { "9YJPRF": "must" }, notes: {} };
console.log("https://thomasleplus.github.io/ccc-2026/#import=" + Buffer.from(JSON.stringify(state)).toString("base64url"))'
```

And to read the payload of a link back:

```sh
python3 -c 'import base64, json, sys; p = sys.argv[1]; print(json.loads(base64.urlsafe_b64decode(p + "=" * (-len(p) % 4))))' '<payload>'
```

The link includes the notes, so anyone who gets it can read them. With many long notes, the backup file is the safer
way to move picks, because some apps cut very long links.

### Share link

"Share my picks" in the Data view makes a link for friends, in the same encoding as the transfer link:

```text
https://thomasleplus.github.io/ccc-2026/#share=<payload>
```

The payload is this object, with the Must and Maybe IDs only. Notes and Skips are never shared:

```json
{
  "name": "Alice",
  "from": "q3Vt0x9LmA2b",
  "must": ["9YJPRF"],
  "maybe": ["WGRWLH", "V7EXWG"]
}
```

- `from` identifies the sender's device: it is random, made on the first share and kept in `localStorage` under
  `40c3-planner.profile.v1` with the name. It must match `^[\w-]{1,40}$`, or the link is rejected.
- `name` is trimmed, cut at 40 characters, and becomes `Friend` when empty.
- Unknown IDs are dropped, and an ID in both lists counts as a Must.
- After the recipient confirms, the share is stored apart from their own picks, under `40c3-planner.friends.v1`, as
  `{ "<from>": { "name": "Alice", "picks": { "9YJPRF": "must", "WGRWLH": "maybe" } } }`. A new link with the same
  `from` replaces the earlier one and keeps the name the recipient gave the friend. A link with a new `from` but the
  name of a known friend (a new phone) offers to replace that friend.
- Friends' picks are not part of the backup file or the transfer link.

The link is a snapshot: to update it, the sender shares again.

### Calendar file

"Download .ics" saves `40c3.ics`, an RFC 5545 calendar for any calendar app. It is export only: the app cannot import
it back. It has one `VEVENT` per timed session picked Must, and per Maybe unless "Include Maybe" is unchecked:

- `UID` is `<id>@ccc-2026`, so a script can map an event back to its session.
- `DTSTART` and `DTEND` are in UTC.
- `SUMMARY` is the title, prefixed with `[Maybe]` for Maybes, which also have `STATUS:TENTATIVE` (Musts have
  `CONFIRMED`).
- `LOCATION` is the room followed by `Hamburg Messe`.
- `DESCRIPTION` has the speakers, the tracks, the note and the official URL, which is also in `URL`.
- A `VALARM` reminder is added when one is chosen (5, 10 or 15 minutes before).

## Deploy

GitHub Pages, "Deploy from a branch", branch `main`, folder `/`. The service worker serves cached files first and
refreshes them in the background, so a new deploy shows up on the second load. Files refreshed that way update one by
one, so after changing any code, bump `CACHE` in `sw.js`: the new version is then downloaded as a whole, and a phone
never runs a new `app.js` with an old `store.js`. After changing the list of files, also update `FILES`. A schedule
refresh, which only changes `data/sessions.json`, needs neither.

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
