#!/usr/bin/env python3
"""Generate the Linux icon size ladder from build/icon.png.

electron-builder only installs a hicolor icon for each PNG it is given. When the
only source is a single build/icon.png, it installs that one file at its native
size (1024x1024) -- a directory the freedesktop hicolor theme does not declare,
so desktop environments cannot resolve it and fall back to a generic icon.

Providing build/icons/<N>x<N>.png makes electron-builder install one icon per
declared size. Run this whenever build/icon.png changes:

    python3 scripts/generate-icons.py

Requires Pillow (pip install --user pillow).
"""

from pathlib import Path

from PIL import Image

# 1024 is kept as the source of truth for the macOS .icns and Windows .ico,
# which electron-builder derives from the largest PNG in this directory.
SIZES = (16, 24, 32, 48, 64, 128, 256, 512, 1024)

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "build" / "icon.png"
OUT_DIR = ROOT / "build" / "icons"


def main() -> None:
    source = Image.open(SOURCE).convert("RGBA")
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    for size in SIZES:
        resized = source.resize((size, size), Image.LANCZOS)
        target = OUT_DIR / f"{size}x{size}.png"
        resized.save(target, "PNG", optimize=True)
        print(f"wrote {target.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
