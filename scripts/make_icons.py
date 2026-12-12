#!/usr/bin/env python3
"""Draw the app icons (a small calendar on a dark tile) with the standard library only.

Writes icons/icon.svg, icons/icon-192.png and icons/icon-512.png. The artwork stays inside
the central safe zone, so the PNGs also work as Android "maskable" icons.
"""

import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "icons"
BG = (0x14, 0x16, 0x1A)
PAPER = (0xF2, 0xF2, 0xF2)
RED = (0xE0, 0x31, 0x3A)

# Shapes in unit coordinates, painted in order: (kind, x0, y0, x1, y1, radius, colour).
BODY = (0.27, 0.28, 0.73, 0.72)
HEADER_BOTTOM = 0.39
COLS = (0.31, 0.4367, 0.5633, 0.69)
ROWS = (0.44, 0.565, 0.69)
GAP = 0.03
PICKED = (1, 0)  # column, row of the highlighted cell


def cells():
    for row in range(2):
        for col in range(3):
            x0 = COLS[col] + (GAP / 2 if col else 0)
            x1 = COLS[col + 1] - (GAP / 2 if col < 2 else 0)
            y0 = ROWS[row] + (GAP / 2 if row else 0)
            y1 = ROWS[row + 1] - (GAP / 2 if row < 1 else 0)
            yield x0, y0, x1, y1, RED if (col, row) == PICKED else BG


def in_round_rect(x, y, x0, y0, x1, y1, r):
    if not (x0 <= x <= x1 and y0 <= y <= y1):
        return False
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def colour_at(x, y):
    if not in_round_rect(x, y, *BODY, 0.05):
        return BG
    if y < HEADER_BOTTOM:
        return RED
    for x0, y0, x1, y1, colour in cells():
        if in_round_rect(x, y, x0, y0, x1, y1, 0.012):
            return colour
    return PAPER


def png(size, samples=4):
    rows = bytearray()
    step = 1 / (size * samples)
    for py in range(size):
        rows.append(0)  # filter type: none
        for px in range(size):
            acc = [0, 0, 0]
            for sy in range(samples):
                for sx in range(samples):
                    c = colour_at(
                        (px * samples + sx + 0.5) * step,
                        (py * samples + sy + 0.5) * step,
                    )
                    acc[0] += c[0]
                    acc[1] += c[1]
                    acc[2] += c[2]
            rows.extend(round(v / samples**2) for v in acc)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)  # 8-bit RGB
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(bytes(rows), 9))
        + chunk(b"IEND", b"")
    )


def hexc(colour):
    r, g, b = colour
    return f"#{r:02x}{g:02x}{b:02x}"


def svg():
    x0, y0, x1, y1 = BODY
    body = f'x="{x0}" y="{y0}" width="{x1 - x0:.4f}"'
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">',
        "<title>40C3 planner</title>",
        f'<rect width="1" height="1" fill="{hexc(BG)}"/>',
        f'<clipPath id="b"><rect {body} height="{y1 - y0:.4f}" rx="0.05"/></clipPath>',
        f'<g clip-path="url(#b)"><rect {body} height="{y1 - y0:.4f}" fill="{hexc(PAPER)}"/>',
        f'<rect {body} height="{HEADER_BOTTOM - y0:.4f}" fill="{hexc(RED)}"/></g>',
    ]
    for cx0, cy0, cx1, cy1, colour in cells():
        size = f'width="{cx1 - cx0:.4f}" height="{cy1 - cy0:.4f}"'
        parts.append(f'<rect x="{cx0:.4f}" y="{cy0:.4f}" {size} rx="0.012" fill="{hexc(colour)}"/>')
    parts.append("</svg>")
    return "\n".join(parts) + "\n"


def main():
    OUT.mkdir(exist_ok=True)
    (OUT / "icon.svg").write_text(svg(), encoding="utf-8")
    for size in (192, 512):
        (OUT / f"icon-{size}.png").write_bytes(png(size))
    print("wrote", ", ".join(sorted(p.name for p in OUT.iterdir())))


if __name__ == "__main__":
    main()
