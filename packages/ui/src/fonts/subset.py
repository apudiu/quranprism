"""Makes the font files of this folder from the Anek packages of Fontsource.

    python -m venv venv && venv/bin/pip install fonttools==4.69.1 brotli==1.2.1
    npm pack @fontsource-variable/anek-latin@5.3.1 @fontsource-variable/anek-bangla@5.3.1
    venv/bin/python subset.py <unpacked latin package> <unpacked bangla package>

Weights outside 400 to 700 are cut off.
"""

import os
import sys

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = os.path.dirname(os.path.abspath(__file__))


def make(source: str, name: str) -> None:
    font = TTFont(source)
    font = instancer.instantiateVariableFont(font, {"wght": (400, 700)})
    font.flavor = "woff2"
    path = os.path.join(HERE, name)
    font.save(path)
    print(name, os.path.getsize(path))


latin, bangla = sys.argv[1:]
make(f"{latin}/files/anek-latin-latin-wght-normal.woff2", "anek-latin.woff2")
bengali = f"{bangla}/files/anek-bangla-bengali-wght-normal.woff2"
make(bengali, "anek-bangla.woff2")
