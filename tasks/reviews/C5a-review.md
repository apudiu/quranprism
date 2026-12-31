# C5a: review

Slice `git diff work/v1...2d4c186`. Under way; findings are added as they are seen.

## Serious

1. **`same_words` passes over a version of the text that was refused** (`internal/db/queries/recitation.sql`, `ListTextsForRecording`, `v.state <> 'refused'`; `evidence.go`, `sameSince`). Versions 1, 2 (other words in 112:1) and 3 are there; staff refuse 2 because something is wrong with our import. Then a recording
   from 2021, and even one from the time when 2 was in force, is taken as read from 1, although whoever uploads names only 1 and 3 and the server has the row of 2. Before the refusal it answers `text_version_not_named`.
2. **Two versions released on the same day**: which one was in force is decided by the order of import (`ORDER BY released_at, created_at`). The one imported last wins, the other is not looked at: with 1.0.1 imported before 1.0.0, a recording is taken as read from 1.0.0, and the right answer is refused with "a version is missing: 1.0.1", which is there.
3. **A zip that names its files in two ways is taken** (`zip.go`, `plainEntry`): local names 002/001 where the directory says 001/002; a unicode path field (0x7075), which unzip shows instead of the name; two entries with one and the same local header. What staff see when they open the zip is another Ayah than the one the file goes to.
