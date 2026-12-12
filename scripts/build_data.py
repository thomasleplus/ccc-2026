#!/usr/bin/env python3
"""Build data/sessions.json from the 40C3 Fahrplan export saved into raw/.

Input (gitignored, downloaded manually, see README):
  raw/schedule.json - https://api.events.ccc.de/congress/2026/schedule.json

Output (committed): data/sessions.json - public schedule data only, no personal info.
"""

import html
import json
import re
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
OUT = ROOT / "data" / "sessions.json"

# The Fahrplan covers the curated stages only. The feed also carries a few assembly rooms
# (community events), which are left out like on the official Fahrplan.
ROOM_TYPES = {"stage"}
ROOM_OWNER = "CCC"

LANGUAGES = {"en": "English", "de": "Deutsch"}

URL = r"https?://[^\s<>()\[\]]+[^\s<>()\[\].,;:!?\"'’”]"
ESCAPED = re.compile(r"\\([!-/:-@\[-`{-~])")  # any escaped ASCII punctuation


def link(url, text):
    return f'<a href="{html.escape(url)}">{text}</a>'


def inline(text):
    """Escape a line and apply links, **bold**, _emphasis_ and `code`.

    Single asterisks are left alone: German gender stars ("Hacker*innen") would turn into emphasis.
    """
    codes = []

    def stash(markup):
        codes.append(markup)
        return f"\0{len(codes) - 1}\0"

    text = re.sub(r"`([^`]+)`", lambda m: stash(f"<code>{html.escape(m.group(1), quote=False)}</code>"), text)
    # Escaped characters are put aside too, so that "\*" or "\_" never become markup.
    text = ESCAPED.sub(lambda m: stash(html.escape(m.group(1), quote=False)), text)
    text = re.sub(
        rf"\[([^\]]+)\]\(({URL})\)",
        lambda m: stash(link(m.group(2), html.escape(m.group(1), quote=False))),
        text,
    )
    text = re.sub(rf"<({URL})>", lambda m: stash(link(m.group(1), html.escape(m.group(1)))), text)
    text = re.sub(URL, lambda m: stash(link(m.group(0), html.escape(m.group(0)))), text)
    text = html.escape(text, quote=False)
    text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"(?<![\w\\])_([^_\s](?:[^_]*[^_\s])?)_(?!\w)", r"<em>\1</em>", text)
    return re.sub(r"\0(\d+)\0", lambda m: codes[int(m.group(1))], text)


LIST_ITEM = {
    "ul": re.compile(r"\s*[-*+•]\s+(.*)"),
    "ol": re.compile(r"\s*\d+[.)]\s+(.*)"),
}
HEADING = re.compile(r"#{1,6}\s+(.*?)\s*#*")
QUOTE = re.compile(r">\s?(.*)")
CODE_LINE = re.compile(r"(?: {4}|\t)(.*)")


def markdown(text):
    """Turn the Markdown of Fahrplan abstracts into the app's allowlisted HTML tags.

    Headings become bold paragraphs, quotes plain paragraphs, and indented blocks preformatted code.
    """
    out = []
    for block in re.split(r"\n\s*\n", (text or "").replace("\r\n", "\n").strip("\n")):
        lines = [line.rstrip() for line in block.split("\n") if line.strip()]
        if not lines:
            continue
        if all(CODE_LINE.match(line) for line in lines):
            code = "\n".join(CODE_LINE.match(line).group(1) for line in lines)
            out.append(f"<pre><code>{html.escape(code, quote=False)}</code></pre>")
            continue
        runs = []  # [tag, [lines]]: consecutive paragraph lines or list items
        for line in lines:
            tag, content = "p", line.strip()
            if m := HEADING.fullmatch(content):
                tag, content = "h", m.group(1)
            elif m := QUOTE.fullmatch(content):
                content = m.group(1)
            for name, pattern in LIST_ITEM.items():
                if m := pattern.fullmatch(line):
                    tag, content = name, m.group(1)
            if runs and runs[-1][0] == tag and tag != "h":
                runs[-1][1].append(content)
            elif runs and runs[-1][0] in LIST_ITEM and tag == "p" and line[:1].isspace():
                # An indented line continues the previous list item.
                runs[-1][1][-1] += f" {content}"
            else:
                runs.append([tag, [content]])
        for tag, items in runs:
            if tag == "h":
                out.append(f"<p><strong>{inline(items[0])}</strong></p>")
            elif tag == "p":
                # Like Markdown, single line breaks only wrap the text.
                out.append(f"<p>{inline(' '.join(items))}</p>")
            else:
                out.append(f"<{tag}>{''.join(f'<li>{inline(x)}</li>' for x in items)}</{tag}>")
    return "".join(out)


def minutes(duration):
    hours, mins = duration.split(":")
    return int(hours) * 60 + int(mins)


def language(code):
    """ "en" -> "English", "de, en" -> "Deutsch / English"."""
    return " / ".join(LANGUAGES.get(c.strip(), c.strip()) for c in (code or "").split(",") if c.strip())


def main():
    feed = json.loads((RAW / "schedule.json").read_text(encoding="utf-8"))
    conference = feed["schedule"]["conference"]
    stages = {
        r["name"]: r
        for r in conference["rooms"]
        if r["type"] in ROOM_TYPES and (r.get("assembly") or {}).get("name") == ROOM_OWNER
    }
    events = [e for day in conference["days"] for room in day["rooms"].values() for e in room if e["room"] in stages]
    skipped = sorted({e["room"] for day in conference["days"] for e in sum(day["rooms"].values(), [])} - set(stages))

    sessions = []
    for e in events:
        title = e["title"].strip()
        abstract = (e["abstract"] or "").strip()
        details = (e["description"] or "").strip()
        start = datetime.fromisoformat(e["date"])
        end = e.get("end") or (start + timedelta(minutes=minutes(e["duration"]))).isoformat()
        sessions.append(
            {
                "id": e["code"],
                "kind": "talk",
                "format": "" if e["type"] == "Talk" else e["type"],
                "title": title,
                "subtitle": (e["subtitle"] or "").strip(),
                "start": e["date"],
                "end": end,
                "room": e["room"],
                "tracks": [e["track"]] if e["track"] else [],
                "language": language(e["language"]),
                "speakers": [{"name": p["public_name"].strip(), "url": p.get("url")} for p in e["persons"]],
                # The description sometimes repeats the abstract.
                "description": markdown(abstract) if abstract != title else "",
                "details": markdown(details) if details not in (abstract, title) else "",
                "url": e["url"],
            }
        )
    sessions.sort(key=lambda x: (x["start"], x["room"]))

    rooms = [
        {"room": name, "about": (r.get("description_en") or "").strip()}
        for name, r in sorted(stages.items(), key=lambda kv: -(kv[1].get("capacity") or 0))
    ]

    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(
        json.dumps(
            {
                "event": conference["title"],
                "timezone": conference["time_zone_name"],
                "rooms": rooms,
                "sessions": sessions,
            },
            ensure_ascii=False,
            indent=1,
        )
        + "\n",
        encoding="utf-8",
    )

    print(f"wrote {OUT.relative_to(ROOT)}: {len(sessions)} sessions in {len(rooms)} rooms")
    if skipped:
        print(f"rooms left out: {', '.join(skipped)}")


if __name__ == "__main__":
    main()
