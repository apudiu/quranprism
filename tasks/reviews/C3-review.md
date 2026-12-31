# C3: review

Of `d3a1ca7`, by somebody who did not build it. In progress: what stands here was tried out.

- **The rule**: my own version, written from contracts 1 and `sources.md`, against the database: 48,000 random questions, no difference (several records, scopes, following and withdrawn records, the days around the edges, unknown countries, no records). `catalog_today()` is the day of UTC in five time zones of the session.
- **Speed**: 200 Sources, 5,000 records, 2,000 Reciters: a view with three uses answers for all in 63 ms and for one in 0.6 ms, with indexes in each part; `use_covered` for all 2,000 takes 128 ms.
