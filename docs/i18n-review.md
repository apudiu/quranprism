# Review of the texts in each language

Whoever builds a page writes its texts in all five languages. English is the source. The others are drafts until a person who speaks the language has read them
(`LOC-8`, `S4`). Mark a line as read with the date and the name of the reader, and change the text itself in the file.
When an English text changes, the line goes back to "draft".

The files are `messages.<language>.ts` in the folder of the line, under `apps/web/src/`.

| Folder | What it is | fr | zh-Hans | fa | bn |
|---|---|---|---|---|---|
| `lib/i18n` | The frame, the menus, errors, forms, "not found" | draft | draft | draft | draft |
| `server` | The page without a connection, the name of the app in a store | draft | draft | draft | draft |
| `modules/listening/home` | The first page | draft | draft | draft | draft |
| `modules/listening/search` | The search | draft | draft | draft | draft |
| `server/stand-in/surahs.json` | The meanings of the names of the Surahs (`S49`), until the catalog has them | draft | draft | draft | draft |

## Words that have to be right

Religious words are written as Muslims write them in that language, and the same everywhere. Please check these first.

| English | fr | zh-Hans | fa | bn | Question for the reader |
|---|---|---|---|---|---|
| Quran | Coran | 古兰经 | قرآن | কুরআন | bn: কুরআন or কোরআন? |
| Surah | sourate | 章 | سوره | সূরা | zh: is 章 enough, or 苏拉? |
| Ayah | verset | 节 | آیه | আয়াত | |
| Reciter | récitateur | 诵读者 | قاری | ক্বারী | bn: ক্বারী or কারী? |
| human voice | voix humaine | 真人诵读 | صدای انسان | মানুষের কণ্ঠ | Does it sound respectful beside the Quran? |

Other questions: fa shows the name of a Surah in Latin letters beside the Arabic one, as `LOC-6` says. Is that of use to somebody who reads Arabic letters?
