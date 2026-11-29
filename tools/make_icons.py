#!/usr/bin/env python3
"""Generate the extension icons (no external assets, no PIL).

Design: rounded square in the kind color with a white glyph (dot / ring / bar / !).
All icons are original, produced by this script (spec: REQ-6.4 forbids reusing
third-party sound assets; the same principle is applied to icons).
"""
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")

KINDS = {
    "icon": (37, 99, 235),           # base: blue
    "icon-reply": (37, 99, 235),     # reply: blue
    "icon-approval": (217, 119, 6),  # approval: amber
    "icon-background": (22, 163, 74),# background: green
    "icon-failure": (220, 38, 38),   # failure: red
}
SIZES = [16, 32, 48, 128]


def png_chunk(tag, data):
    chunk = struct.pack(">I", len(data)) + tag + data
    return chunk + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path, size, pixels):
    raw = b""
    for y in range(size):
        raw += b"\x00"
        for x in range(size):
            r, g, b, a = pixels[y][x]
            raw += bytes((r, g, b, a))
    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    data = b"\x89PNG\r\n\x1a\n"
    data += png_chunk(b"IHDR", header)
    data += png_chunk(b"IDAT", zlib.compress(raw, 9))
    data += png_chunk(b"IEND", b"")
    with open(path, "wb") as fh:
        fh.write(data)


def blend(dst, src, alpha):
    r = int(dst[0] * (1 - alpha) + src[0] * alpha)
    g = int(dst[1] * (1 - alpha) + src[1] * alpha)
    b = int(dst[2] * (1 - alpha) + src[2] * alpha)
    a = int(dst[3] * (1 - alpha) + src[3] * alpha)
    return (r, g, b, a)


def rounded_square(x, y, size, radius):
    r = radius
    if x < r and y < r:
        return (x - r) ** 2 + (y - r) ** 2 <= r * r
    if x > size - 1 - r and y < r:
        return (x - (size - 1 - r)) ** 2 + (y - r) ** 2 <= r * r
    if x < r and y > size - 1 - r:
        return (x - r) ** 2 + (y - (size - 1 - r)) ** 2 <= r * r
    if x > size - 1 - r and y > size - 1 - r:
        return (x - (size - 1 - r)) ** 2 + (y - (size - 1 - r)) ** 2 <= r * r
    return True


def render(size, color, glyph):
    radius = max(2, int(round(size * 0.22)))
    cx = cy = (size - 1) / 2.0
    pixels = []
    for y in range(size):
        row = []
        for x in range(size):
            if rounded_square(x, y, size, radius):
                base = (color[0], color[1], color[2], 255)
            else:
                base = (0, 0, 0, 0)
            inside = False
            dx = x - cx
            dy = y - cy
            if glyph == "dot":
                inside = dx * dx + dy * dy <= (size * 0.20) ** 2
            elif glyph == "ring":
                d = (dx * dx + dy * dy) ** 0.5
                inside = size * 0.15 <= d <= size * 0.28
            elif glyph == "bars":
                inside = abs(dx) <= size * 0.07 and size * 0.10 <= abs(dy) <= size * 0.30
            elif glyph == "bang":
                inside = abs(dx) <= size * 0.07 and dy <= size * 0.14 and dy >= -size * 0.26
                if dy >= size * 0.18 and dy <= size * 0.30 and abs(dx) <= size * 0.07:
                    inside = True
            if inside:
                base = blend(base, (255, 255, 255, 255), 0.95)
            row.append(base)
        pixels.append(row)
    return pixels


def main():
    os.makedirs(OUT, exist_ok=True)
    glyphs = {
        "icon": "dot",
        "icon-reply": "dot",
        "icon-approval": "ring",
        "icon-background": "bars",
        "icon-failure": "bang",
    }
    for name, color in KINDS.items():
        for size in SIZES:
            path = os.path.join(OUT, f"{name}-{size}.png")
            write_png(path, size, render(size, color, glyphs[name]))
    print(f"wrote {len(KINDS) * len(SIZES)} icons to {OUT}")


if __name__ == "__main__":
    main()
