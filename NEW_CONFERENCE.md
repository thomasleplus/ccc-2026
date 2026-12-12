# Starting the planner for a new conference

This guide is for whoever builds the next planner from this repository, developer or coding agent. It explains why
the repository is the way it is, then lists every step, with the places in the code that need to change.

## Spirit

Each planner is a short-lived, single-developer repository. It is created in the weeks before a conference, used on a
phone during the conference, and archived soon after. Everything follows from that:

- **As few dependencies as possible.** The app is plain HTML, CSS and ES modules: no framework, no npm packages, no
  build step, no lockfile. The scripts in `scripts/` use the Python standard library only. Tests use the Node.js
  built-in test runner. Do not add a dependency to save a few lines of code; write the few lines.
- **Safe to use at the conference.** No backend, no analytics, no third-party code, fonts, images or requests. The
  Content Security Policy in `index.html` allows the app's own origin only, and session abstracts are rebuilt from
  an allowlist of tags (`richText` in `js/app.js`). Picks and notes never leave the browser.
- **Pinned at a point in time.** GitHub Actions are pinned by commit SHA, and the Super-Linter image and the Node.js
  version by tag. They are brought up to date once, when the repository is created (see
  [Update the pinned versions](#7-update-the-pinned-versions)), and then left alone.
- **No long-term maintenance.** Once the conference is over the repository is archived. Dependency updates, new
  linter rules or new Node.js releases after that do not matter, so there is no need to keep Dependabot happy for
  months: it only helps during the few weeks before the conference.
- **Works offline.** Conference Wi-Fi is unreliable. The service worker caches every file, and the schedule is a
  static JSON file committed to the repository, not fetched from the organizers at runtime.
- **Permanent links.** The archived repository should still make sense years later. Prefer URLs with the year or
  edition in them, which keep pointing at this conference (`https://events.ccc.de/congress/2026/`,
  `https://bsides.london/2026`, `https://www.blackhat.com/eu-26/briefings/schedule/`), to generic ones that the
  organizers reuse for the next edition (`https://bsides.london/`). This applies to the official link in the app and
  the `README.md`, and to the session and speaker URLs in the data.
- **Simple over general.** Each copy is adapted to its conference: remove what does not apply (floor plans, all-day
  activities, a filter) rather than keeping options for every possible conference.

## Previous planners

Start from the planner whose conference looks most like the new one, and copy ideas from the others.

| Repository                                                               | Schedule source                               | Notable features                                                                                     |
| ------------------------------------------------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [bsides-london-2026](https://github.com/thomasleplus/bsides-london-2026) | pretalx JSON export                           | One day, all-day villages in their own view, Map view with official floor plans (WebP)               |
| [blackhat-eu-2026](https://github.com/thomasleplus/blackhat-eu-2026)     | JSON saved by hand from the site              | Rooms view, keynotes added by hand and flagged as unconfirmed, on-demand sessions in their own view  |
| [ccc-2026](https://github.com/thomasleplus/ccc-2026)                     | Fahrplan JSON (frab format) from a public API | Four days that run from 06:00 to 06:00, language filter, Markdown abstracts, halls in the Rooms view |

## Steps

### 1. Create the repository

- Create an empty GitHub repository (for example `<conference>-<year>`). Copy the files of the previous planner
  into it, or use the previous one as a template. Do not fork it: GitHub does not turn on Dependabot version updates
  for forks automatically.
- Leave out the old conference's data: `data/sessions.json` is regenerated, and venue files such as
  `data/floor-*.webp` only make sense for their venue.
- Work directly on `main`: there is one developer and the repository is short-lived, so branches and pull requests
  are overhead. Commits follow [Conventional Commits](https://www.conventionalcommits.org) (commitlint checks them)
  and are signed.

### 2. Get the schedule

- Find the official machine-readable schedule: a pretalx export (`/schedule/export/schedule.json`), a frab or
  Fahrplan JSON, an API, or as a last resort the JSON the schedule page loads, saved from a browser. Prefer a source
  that can be downloaded again with `curl`, since the schedule changes until the last day.
- Save it under `raw/` (gitignored) and note the URL in the `README.md` and at the top of `scripts/build_data.py`.
- When the source offers several URLs for a session or a speaker, keep the permanent one, with the year or edition
  in it (see [Spirit](#spirit)).
- Check the data before writing code: time zone, number of days, rooms, events that cross midnight, events without
  an end time, very long events (all-day activities), the format of abstracts (plain text, Markdown, HTML), extra
  fields worth showing (language, track, format), and rooms or events the official schedule does not show.

### 3. Rewrite the build script

`scripts/build_data.py` turns the raw export into `data/sessions.json`, the only data the app reads. Keep the
script standard-library only, and make it print what it left out, so that a schedule refresh shows surprises.
The app and the tests expect this shape:

```json
{
  "event": "Conference name",
  "timezone": "Europe/Berlin",
  "rooms": [{ "room": "access", "about": "Hall A4" }],
  "sessions": [
    {
      "id": "9YJPRF",
      "kind": "talk",
      "format": "Ceremony",
      "title": "Opening",
      "subtitle": "",
      "start": "2026-12-27T11:00:00+01:00",
      "end": "2026-12-27T11:30:00+01:00",
      "room": "access",
      "tracks": ["Chaos Community Creations"],
      "language": "Deutsch",
      "speakers": [{ "name": "Speaker", "url": "https://example.org/profile" }],
      "description": "<p>Abstract</p>",
      "details": "<p>Longer description</p>",
      "url": "https://example.org/official/session/page"
    }
  ]
}
```

- `id` must be stable across schedule refreshes, because picks and notes are stored against it, and must match
  `^[\w-]{1,40}$` (see `js/store.js`). Use the official session code, not a list position.
- `start` and `end` are ISO 8601 with an offset. Compute `end` from the duration when the source has none.
- `kind` is `"all-day"` for activities that stay out of the timeline, the overlap checks and the calendar export;
  any other value is a timed session. The "All day" tab only shows up when there are all-day activities.
- `description` and `details` are HTML limited to the tags in `RICH_TAGS` in `js/app.js`, plus `<a href>` links.
  Anything else is flattened to text by the app, but convert the source format properly in the build script.
- `format`, `subtitle` and `language` are optional and shown as badges or under the title when not empty.
- `rooms` (a directory, as in this repository) or `floors` (floor plans, as in bsides-london-2026) describe the venue
  for the venue view; keep whichever fits and remove the other from the app.

### 4. Rename everything

Search the whole repository for the old names (conference name, acronym, year, venue, repository name and the old
schedule host) and replace them. The places to check:

| File                             | What to change                                                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`                     | `<title>`, the official link in the disclaimer (a permanent URL with the year), and the repository link and copyright year in the footer |
| `manifest.webmanifest`           | `name`, `short_name`, `description`                                                                                                      |
| `sw.js`                          | `CACHE` name, and `FILES` (add or remove data files such as floor plans)                                                                 |
| `js/store.js`                    | `STORAGE_ITEM`, so picks from another planner on the same origin never mix                                                               |
| `js/ics.js`                      | `VENUE`, `PRODID`, `X-WR-CALNAME`, the `UID` domain                                                                                      |
| `js/app.js`                      | Download filenames, the data credit at the bottom of the Data view, "is over" text                                                       |
| `js/schedule.js`                 | `TZ` and `DAY_START_HOUR` (see below)                                                                                                    |
| `package.json`                   | `name`, `description`                                                                                                                    |
| `scripts/make_icons.py`          | The SVG title, then run it to redraw the icons                                                                                           |
| `CONTRIBUTING.md`, `SECURITY.md` | Links to the repository                                                                                                                  |
| `README.md`                      | All of it: conference, dates, venue, app URL, schedule source, examples                                                                  |
| `tests/`                         | Fixtures and assertions (see step 6)                                                                                                     |

GitHub Pages serves every planner from the same origin (`thomasleplus.github.io`), which is why the storage key and
the service worker cache name must be unique to each conference.

### 5. Adapt the app to the conference

- **Time zone.** Set `TZ` in `js/schedule.js`, and the offset that `?now=` assumes when none is given in
  `js/app.js`. Check that times show in local conference time with a test in another zone or season.
- **Days.** `DAY_START_HOUR` is the hour a conference day starts. Use `0` for a conference that ends in the evening;
  use the organizers' cutoff (6 for the Congress) when sessions run past midnight, so that a late-night session
  stays on the day it belongs to.
- **Venue view.** A Map view with official floor plans (exported as WebP, since the Content Security Policy blocks
  embedded PDFs) or a Rooms view with a short description of each room. Never embed or link third-party maps from
  the app's own pages; a plain external link is fine.
- **Filters and badges.** Keep the track filter if there are tracks, add a filter when the data has a useful field
  (like languages here), and drop what the conference does not have.
- Keep the UI text and the `README.md` in sync with what the app really does.

### 6. Test

- `npm test` runs the unit tests. `tests/schedule.test.js` checks the real `data/sessions.json` (days, first slot,
  rooms, a few known sessions), so rewrite its assertions for the new data; they catch build script mistakes.
- Run the formatters and linters that Super-Linter uses on the files you changed, for example
  `npx @biomejs/biome check --config-path=.biome.json .`, `npx prettier --check .`, `black --check scripts`,
  `isort --check scripts`, `flake8 scripts` and `codespell`, or the whole Super-Linter with Docker (see "Before
  archiving" in the `README.md`).
  Super-Linter also runs textlint with a terminology rule, which for example wants "repository" spelled out.
- Serve the app locally (`python3 -m http.server 8026`), try it with `?now=` set during the conference, and check
  the browser console for Content Security Policy errors. Then install it on a phone and try it offline.

### 7. Update the pinned versions

Do this once, while creating the repository, then leave the versions alone until the repository is archived.

- Committing `.github/dependabot.yml` starts a Dependabot check, which opens one `all-actions` pull request for
  every outdated action (at least 7 days old). Read the release notes of major bumps. `automerge.yml` approves
  grouped pull requests and turns on auto-merge, so review them before the checks pass.
- For a read-only report of outdated dependencies: `npx renovate --platform=local`.
- For known CVEs in the pinned actions: `zizmor .github/workflows` with a GitHub token (`GH_TOKEN`), which turns on
  its `known-vulnerable-actions` audit.
- No tool tracks these, so check them by hand:
  - The Super-Linter image tag, and anything else pulled inside actions
  - `node-version` in `npm.yml`, against the [Node.js release schedule](https://nodejs.org/en/about/previous-releases)
  - The schema versions in `.biome.json` and the other linter configurations
  - Whether each workflow is still needed

### 8. Deploy

Turn on GitHub Pages: "Deploy from a branch", branch `main`, folder `/`. The app URL is
`https://thomasleplus.github.io/<repository>/`.

## During the conference

- Refresh the schedule with the commands in the `README.md`, run the tests and commit the new `data/sessions.json`.
  Users get it on their second load. A data refresh needs no `CACHE` bump, but any code change does (see "Deploy"
  in the `README.md`).
- Keep changes small: people rely on the app on the day.

## After the conference

Follow "Before archiving" in the `README.md`: one last lint run, then archive the repository. Do not spend time on
dependency updates first.
