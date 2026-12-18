# Open-DMO terminal glyph kit

This kit creates a **single-cell monochrome approximation** of the Open-DMO mark
at Unicode Private Use Area code point `U+E000`.

The original logo is wider than a normal terminal cell, so the compact glyph
compresses the circle, outlined column, and six rays into one cell. Ray widths
decrease to approximate the fade because a normal terminal glyph cannot contain
independent gray levels.

The circle and outlined column share the same bottom baseline, so the circle sits
on the terminal glyph base instead of floating above it.

## Files

- `open-dmo-glyph.svg` — editable vector source.
- `patch_open_dmo_font.py` — patches an existing TrueType monospace font.
- `OpenDmoGlyph.tsx` — reusable OpenTUI React component.
- `test_glyph.py` — quick terminal test.

## 1. Install the dependency

```bash
python -m pip install fonttools
```

## 2. Patch your terminal font

Use a `.ttf` font containing a TrueType `glyf` table.

```bash
python patch_open_dmo_font.py \
  --input "/path/to/YourMonoFont.ttf" \
  --output "$HOME/.local/share/fonts/YourMonoFont-OpenDMO.ttf"
```

Example on Linux with DejaVu Sans Mono:

```bash
python patch_open_dmo_font.py \
  --input "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf" \
  --output "$HOME/.local/share/fonts/DejaVuSansMono-OpenDMO.ttf"

fc-cache -f
```

Then select the new **OpenDMO** font family in your terminal settings and restart
the terminal.

## 3. Test it

```bash
python test_glyph.py
```

Or directly:

```bash
printf '\uE000  open-dmo\n'
```

## 4. Use it in TypeScript/OpenTUI

```tsx
const glyph = "\uE000"

<text>{glyph}</text>
```

The included `OpenDmoGlyph.tsx` wraps this in a reusable component.

## Important limitation

Anyone running the TUI must have the patched font installed. Without it, `U+E000`
will appear as a missing-glyph box. Keep a Unicode fallback such as `⬤` for
machines without the custom font.

## Status in opendmo

Not wired into the product. The terminal surfaces are word-only by decision
(the masthead is the wordmark, no logo art of any kind); this kit is kept as
brand material for anyone who wants the mark in their own patched font.
