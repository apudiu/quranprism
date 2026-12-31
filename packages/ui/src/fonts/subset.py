"""Makes the font files of this folder from the packages of Fontsource.

    python -m venv venv && venv/bin/pip install fonttools==4.69.1 brotli==1.2.1
    curl -O https://registry.npmjs.org/@fontsource-variable/anek-latin/-/anek-latin-5.3.1.tgz
      and in the same way anek-bangla 5.3.1, vazirmatn 6.0.2 and @fontsource/amiri-quran 6.0.1,
      each unpacked into a folder with its name
    venv/bin/python subset.py <the folder that holds them>

Weights outside 400 to 700 are cut off. Amiri Quran has one weight and stays as it is.
"""

import os
import sys

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = os.path.dirname(os.path.abspath(__file__))

# Every character of the text we show: Tanzil Uthmani v1.1 with its marks (CMP-6).
QURAN = [0x20, 0x621, *range(0x623, 0x63B), *range(0x640, 0x655), *range(0x670, 0x672)]
QURAN += [*range(0x6D6, 0x6DD), *range(0x6DE, 0x6E1), 0x6E2, 0x6E3, *range(0x6E5, 0x6EE)]


def make(source: str, name: str, needs: list[int] | None = None) -> None:
    font = TTFont(source)
    missing = set(needs or []) - set(font.getBestCmap())
    if missing:
        sys.exit(f"{name} lacks {sorted(map(hex, missing))}")
    if "fvar" in font:
        font = instancer.instantiateVariableFont(font, {"wght": (400, 700)})
    font.flavor = "woff2"
    path = os.path.join(HERE, name)
    font.save(path)
    print(name, os.path.getsize(path))


root = sys.argv[1]
make(f"{root}/anek-latin/files/anek-latin-latin-wght-normal.woff2", "anek-latin.woff2")
make(f"{root}/anek-latin/files/anek-latin-latin-ext-wght-normal.woff2", "anek-latin-ext.woff2")
make(f"{root}/anek-bangla/files/anek-bangla-bengali-wght-normal.woff2", "anek-bangla.woff2")
make(f"{root}/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2", "vazirmatn.woff2")
make(f"{root}/amiri-quran/files/amiri-quran-arabic-400-normal.woff2", "amiri-quran.woff2", QURAN)
