# Review of the texts in each language

Whoever builds a page writes its texts in all five languages. English is the source. The others are drafts until a person who speaks the language has read them
(`LOC-8`, `S4`). Mark a line as read with the date and the name of the reader, and change the text itself in the file.
When an English text changes, the line goes back to "draft".

The files are `messages.<language>.ts` in the folder of the line, under `apps/web/src/`.

| Folder | What it is | fr | zh-Hans | fa | bn |
|---|---|---|---|---|---|
| `lib/i18n` | The frame, the menus, errors, forms, "not found" | draft | draft | draft | draft |
| `server` | The page without a connection, a link of an email without a script, the name of the app in a store | draft | draft | draft | draft |
| `modules/listening/home` | The first page | draft | draft | draft | draft |
| `modules/listening/search` | The search | draft | draft | draft | draft |
| `components/account` | What the pages of an account share: fields, passwords, sending an email again, a change of address | draft | draft | draft | draft |
| `modules/account/entry` | Signing up with its consent, signing in, a forgotten password | draft | draft | draft | draft |
| `modules/account/links` | The pages behind the links in emails | draft | draft | draft | draft |
| `modules/account/settings` | The settings | draft | draft | draft | draft |
| `server/stand-in/surahs.json` | The meanings of the names of the Surahs (`S49`), until the catalog has them | draft | draft | draft | draft |

Emails, and the page behind "stop these emails". They are in Go, under `apps/api/internal/`.

| File | What it is | fr | zh-Hans | fa | bn |
|---|---|---|---|---|---|
| `modules/auth/words.go` | Confirming an address, a new password, a change of address | draft | draft | draft | draft |
| `modules/notify/words.go` | The emails of notifications, and stopping them | draft | draft | draft | draft |
| `modules/privacy/words.go` | The emails about a copy of one's data and about leaving, and the README in that copy | draft | draft | draft | draft |
| `platform/mailer/date.go` | The names of the months | draft | draft | draft | draft |
| `platform/mailer/letter.go` | The greeting at the top of every email | draft | draft | draft | draft |

## Words that have to be right

Religious words are written as Muslims write them in that language, and the same everywhere. Please check these first.

| English | fr | zh-Hans | fa | bn | Question for the reader |
|---|---|---|---|---|---|
| Quran | Coran | 古兰经 | قرآن | কুরআন | bn: কুরআন or কোরআন? |
| Surah | sourate | 章 | سوره | সূরা | zh: is 章 enough, or 苏拉? |
| Ayah | verset | 节 | آیه | আয়াত | |
| Reciter | récitateur | 诵读者 | قاری | ক্বারী | bn: ক্বারী or কারী? |
| Assalamu alaikum, | Assalamou alaykoum, | 愿您平安： | سلام علیکم، | আসসালামু আলাইকুম, | zh: is this what Muslims write, or 安赛俩目? |
| human voice | voix humaine | 真人诵读 | صدای انسان | মানুষের কণ্ঠ | Does it sound respectful beside the Quran? |
