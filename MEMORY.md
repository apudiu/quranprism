# Memory map

What was learned about this repository, one fact per file in `memory/`. **This is only the map: open a file when your work touches it, never all of them**, and check it against the code before you rely on it. A line here says when to open the file, not what is in it.

Add a fact when it is not obvious, lasts, and is worth knowing on another machine: `memory/<slug>.md` with `name`, `description` and `metadata.type` (`project` or `reference`), related ones as `[[slug]]`, and one line of at most 110 characters here. Put a fact right when it has changed, and delete it when it is no longer true. Why something was decided belongs in an ADR, a rule in the `AGENTS.md` of its part.

## Index

**Database**
- [sqlc-conventions](memory/sqlc-conventions.md): writing queries or `sqlc.yaml`
- [migrations-after-a-merge](memory/migrations-after-a-merge.md): merging a branch with migrations
- [order-of-locks-on-a-user](memory/order-of-locks-on-a-user.md): changing, erasing or writing to a user, or a deadlock
- [postgres-18-volume](memory/postgres-18-volume.md): PostgreSQL in a container

**API**
- [huma-schemas](memory/huma-schemas.md): naming bodies, or a parameter that stays empty
- [request-context-ends-on-half-close](memory/request-context-ends-on-half-close.md): work that must survive the request
- [ids-compared-as-text](memory/ids-compared-as-text.md): "is this my own?"
- [jobs-and-messages](memory/jobs-and-messages.md): a job, a timer, or something sent through NATS
- [catalog-rules](memory/catalog-rules.md): showing, storing or playing something that has a Source
- [recitation-rules](memory/recitation-rules.md): Reciters, their files, uploads, or what of them is complete
- [what-is-offered](memory/what-is-offered.md): what listeners may hear, permissions, or a change to that rule
- [sending-mail](memory/sending-mail.md): a new email, or a change to how they are sent
- [personal-data](memory/personal-data.md): keeping anything about people, showing people to others, or erasing
- [files-and-audio](memory/files-and-audio.md): taking, measuring, showing or playing a file
- [bcrypt-under-the-race-detector](memory/bcrypt-under-the-race-detector.md): Go tests that are very slow

**Web**
- [solid-2-pitfalls](memory/solid-2-pitfalls.md): any change in web or admin
- [kobalte-2-pitfalls](memory/kobalte-2-pitfalls.md): dialogs, menus, tabs, choosing from a list
- [sound-in-browsers](memory/sound-in-browsers.md): the audio element, or a test that hears or hides a page
- [two-copies-of-solid](memory/two-copies-of-solid.md): nothing reacts, no effect runs
- [admin-app-in-a-browser](memory/admin-app-in-a-browser.md): a white page in Chrome, or a test that sends a file

**Tools and data**
- [bun-traps](memory/bun-traps.md): scripts, images, or a check that passes too easily
- [node-modules-in-containers](memory/node-modules-in-containers.md): a new package or workspace
- [docs-site-image](memory/docs-site-image.md): `make docs`
- [measuring-audio](memory/measuring-audio.md): loudness, levels or test tones
- [tanzil-download](memory/tanzil-download.md): importing the Arabic text
