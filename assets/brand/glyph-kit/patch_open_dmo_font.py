#!/usr/bin/env python3
"""
Patch a TrueType monospace font with the Open-DMO glyph at U+E000.

Usage:
    python patch_open_dmo_font.py \
        --input /path/to/YourMonoFont.ttf \
        --output /path/to/YourMonoFont-OpenDMO.ttf

Dependency:
    pip install fonttools

Notes:
- Input must be a TrueType-flavoured font with a `glyf` table.
- The glyph is monochrome. Your TUI controls the glyph's foreground color.
- This script creates a new font family name so it can be installed alongside
  the original font.
"""

from __future__ import annotations

import argparse
import math
import re
from pathlib import Path

from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont


CODEPOINT = 0xE000
GLYPH_NAME = "openDMOLogo"


def add_polygon(pen: TTGlyphPen, points: list[tuple[float, float]]) -> None:
    pen.moveTo(points[0])
    for point in points[1:]:
        pen.lineTo(point)
    pen.closePath()


def circle_points(cx: float, cy: float, radius: float, count: int = 40):
    # Counter-clockwise polygon.
    return [
        (
            cx + radius * math.cos(2 * math.pi * i / count),
            cy + radius * math.sin(2 * math.pi * i / count),
        )
        for i in range(count)
    ]


def thick_line_polygon(x1, y1, x2, y2, thickness):
    dx, dy = x2 - x1, y2 - y1
    length = math.hypot(dx, dy)
    nx, ny = -dy / length, dx / length
    half = thickness / 2
    return [
        (x1 + nx * half, y1 + ny * half),
        (x2 + nx * half, y2 + ny * half),
        (x2 - nx * half, y2 - ny * half),
        (x1 - nx * half, y1 - ny * half),
    ]


def get_name(font: TTFont, name_id: int, fallback: str) -> str:
    name_table = font["name"]
    for record in name_table.names:
        if record.nameID == name_id:
            try:
                value = record.toUnicode().strip()
                if value:
                    return value
            except Exception:
                pass
    return fallback


def rename_font(font: TTFont) -> None:
    name = font["name"]
    old_family = get_name(font, 1, "Patched Mono")
    old_subfamily = get_name(font, 2, "Regular")

    family = f"{old_family} OpenDMO"
    full_name = f"{family} {old_subfamily}".strip()
    postscript = re.sub(r"[^A-Za-z0-9-]", "", full_name.replace(" ", "-"))[:63]
    unique_id = f"OpenDMO:{postscript}"

    # Windows English and Macintosh Roman records are sufficient for most systems.
    for platform_id, encoding_id, language_id in (
        (3, 1, 0x0409),
        (1, 0, 0),
    ):
        name.setName(family, 1, platform_id, encoding_id, language_id)
        name.setName(old_subfamily, 2, platform_id, encoding_id, language_id)
        name.setName(unique_id, 3, platform_id, encoding_id, language_id)
        name.setName(full_name, 4, platform_id, encoding_id, language_id)
        name.setName(postscript, 6, platform_id, encoding_id, language_id)
        name.setName(family, 16, platform_id, encoding_id, language_id)
        name.setName(old_subfamily, 17, platform_id, encoding_id, language_id)


def transform_point(
    point: tuple[float, float],
    advance: int,
    ascent: int,
    descent: int,
) -> tuple[float, float]:
    """
    Map the 1000x1000 design grid into one monospace cell.
    SVG-style Y is downward, font Y is upward.
    """
    x, y = point

    x_padding = advance * 0.035
    usable_width = advance - 2 * x_padding

    cell_height = ascent - descent
    y_padding = cell_height * 0.075
    usable_height = cell_height - 2 * y_padding

    font_x = x_padding + (x / 1000.0) * usable_width
    font_y = descent + y_padding + ((1000.0 - y) / 1000.0) * usable_height
    return font_x, font_y


def build_glyph(advance: int, ascent: int, descent: int):
    pen = TTGlyphPen(None)

    def mapped(points):
        return [transform_point(p, advance, ascent, descent) for p in points]

    # Filled circle.
    add_polygon(pen, mapped(circle_points(205, 635, 170)))

    # Outlined vertical column. Outer contour and reverse inner contour.
    outer = [(365, 190), (530, 190), (530, 805), (365, 805)]
    inner = [(420, 245), (420, 750), (475, 750), (475, 245)]
    add_polygon(pen, mapped(outer))
    add_polygon(pen, mapped(list(reversed(inner))))

    # Falling rays. Thickness decreases to simulate fading in a monochrome glyph.
    rays = [
        ((535, 760), (610, 250), 28),
        ((545, 765), (690, 310), 24),
        ((555, 770), (765, 385), 20),
        ((565, 775), (835, 470), 16),
        ((575, 780), (895, 565), 12),
        ((585, 785), (935, 660), 9),
    ]
    for (x1, y1), (x2, y2), thickness in rays:
        add_polygon(
            pen,
            mapped(thick_line_polygon(x1, y1, x2, y2, thickness)),
        )

    return pen.glyph()


def patch_font(input_path: Path, output_path: Path) -> None:
    font = TTFont(str(input_path))

    if "glyf" not in font:
        raise SystemExit(
            "The input font does not contain a TrueType `glyf` table. "
            "Choose a .ttf TrueType font rather than a CFF/OpenType font."
        )

    glyph_order = font.getGlyphOrder()
    if GLYPH_NAME not in glyph_order:
        glyph_order.append(GLYPH_NAME)
        font.setGlyphOrder(glyph_order)

    # Use the existing monospace advance width.
    metrics = font["hmtx"].metrics
    reference_name = "space" if "space" in metrics else glyph_order[0]
    advance = metrics[reference_name][0]

    ascent = font["hhea"].ascent
    descent = font["hhea"].descent

    font["glyf"][GLYPH_NAME] = build_glyph(advance, ascent, descent)
    metrics[GLYPH_NAME] = (advance, 0)

    unicode_cmaps = [table for table in font["cmap"].tables if table.isUnicode()]
    if not unicode_cmaps:
        raise SystemExit("The font has no Unicode cmap table.")

    for table in unicode_cmaps:
        table.cmap[CODEPOINT] = GLYPH_NAME

    if "OS/2" in font:
        os2 = font["OS/2"]
        os2.usFirstCharIndex = min(os2.usFirstCharIndex, CODEPOINT)
        os2.usLastCharIndex = max(os2.usLastCharIndex, CODEPOINT)

    rename_font(font)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    font.save(str(output_path))
    print(f"Created: {output_path}")
    print("Character: U+E000")
    print(r'Use in code: "\uE000"')


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, type=Path, help="Base .ttf font")
    parser.add_argument("--output", required=True, type=Path, help="Patched .ttf")
    args = parser.parse_args()

    if not args.input.exists():
        raise SystemExit(f"Input font not found: {args.input}")

    patch_font(args.input, args.output)


if __name__ == "__main__":
    main()
