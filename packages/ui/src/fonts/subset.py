"""Makes the font files of this folder from the Anek packages of Fontsource.

    python -m venv venv && venv/bin/pip install fonttools==4.69.1 brotli==1.2.1
    npm pack @fontsource-variable/anek-latin@5.3.1 @fontsource-variable/anek-bangla@5.3.1
    venv/bin/python subset.py <unpacked latin package> <unpacked bangla package>

Weights outside 400 to 700 are cut off. The taka sign gets a file of its own: it
is a Bangla character, and an amount would otherwise load all of Bangla.
"""

import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = os.path.dirname(os.path.abspath(__file__))
TAKA = 0x09F3


def make(source: str, name: str, only: list[int] | None = None) -> None:
    font = TTFont(source)
    if only:
        options = subset.Options()
        options.layout_features = ["*"]
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=only)
        subsetter.subset(font)
    font = instancer.instantiateVariableFont(font, {"wght": (400, 700)})
    font.flavor = "woff2"
    path = os.path.join(HERE, name)
    font.save(path)
    print(name, os.path.getsize(path))


latin, bangla = sys.argv[1:]
make(f"{latin}/files/anek-latin-latin-wght-normal.woff2", "anek-latin.woff2")
bengali = f"{bangla}/files/anek-bangla-bengali-wght-normal.woff2"
make(bengali, "anek-bangla.woff2")
make(bengali, "anek-taka.woff2", [TAKA])
