---
name: tanzil-download
description: Which options the pinned Arabic text needs, and what its checksum may cover (CMP-6)
metadata:
  type: project
---

The text is Tanzil Uthmani 1.1. **Ask for all marks** (pause marks, sajdah signs, rub el hizb signs, tatweel): without them 2,719 of the 6,236 Ayahs differ from the full text.

The file: `https://tanzil.net/pub/download/index.php?marks=true&sajdah=true&rub=true&tatweel=true&quranType=uthmani&outType=txt-2&agree=true`. The data
file (`https://tanzil.net/res/text/metadata/quran-data.xml`) has mixed line ends, so `.gitattributes` beside the two keeps git from touching them.

**The checksum covers the lines of the Ayahs, not the file.** The notice at its end has the current year in it, so the same text gives another file next January. That
notice has to stay with the text wherever it is stored.
