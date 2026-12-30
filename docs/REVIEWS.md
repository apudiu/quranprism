# How much process a change gets

Decided by the product owner on 2026-12-31. Size does not decide, risk does: one line in a permission check is not simple.

| | Very simple | Normal | Big |
|---|---|---|---|
| What | A text, a style, something moved, a setting, a document, a small fix whose cause is known. Easy to see and to take back | A feature or a fix in one area | Several phases or modules |
| Task file | none | yes, short, with the plan in it | the log, `docs/BIG-WORK.md` |
| Review of the plan | none | none | yes, until nothing serious is found |
| Review of the code | none: the self-check below | one light or one full review | as `docs/BIG-WORK.md` says |

**Never very simple:** sign-in, permissions, personal data (export, deletion and what somebody listened to included); the Quran
text, translations and audio (import, publish check, matching audio to its text); migrations; donations; and a change in how
something shared works (`internal/platform`, `internal/transport`, `packages/`, the app shells). These get a **full review**,
however small. A text or a colour in a shared file does not count as that.

## The self-check, for every change

Whoever builds does it, in one go, before saying that it is done:

1. Read the own diff once: only what was asked, nothing left over, documents and decisions still true.
2. Run the tests of what was touched, lint and types. A fault that was fixed gets a test that fails without the fix.
3. If it can be seen: open it at phone and computer width, light and dark, and **once with the keyboard alone**: where is the
   focus after opening, what does the first key do, does Escape close it. With Arabic or another right-to-left script in
   it: look at that too.
4. Ask: who else uses this part? Look at those callers, not at the whole module.

Whatever turns out bigger or riskier on the way moves up to the next column.

## Reviews

- **Full** (by somebody who did not build it, who tries to break it): for what "never very simple" names.
- **Light**: for new screens and features without that risk. One review for a group of them: read the code, open each at both
  widths, as a role that may see it and one that may not. Other normal changes need only the self-check.
- One reviewer, one time. Fixes are checked by whoever coordinates; the reviewer comes back only for serious ones.
- The brief is narrow: the files, what can go wrong there, what was tested already and need not be repeated, and at most 20 lines of report.
- **A phone is an iPhone in WebKit**: every browser test and every look at phone width runs in Playwright's WebKit with `devices["iPhone 14"]`, not in Chrome made narrow, since every browser on an iPhone is WebKit. The desktop is Chrome. WebKit on Linux is not Safari itself: a real iPhone is still needed before a release, above all for playback with the screen locked (`PB-27`).
- A review never replaces tests. The whole product is walked through as every role before a release.

## Spending few tokens

- An agent costs 100,000 tokens and more, because it reads everything anew. None for a search, a check or an edit that takes a few tool calls.
- Read the part of a file that is needed, and print only failures and totals of a test run, never the whole output.
- While building, only the tests of what was touched. The full run (all tests, builds, page weights, journeys) once, on the final
  code: for big work before the merge, for normal work before the push if something shared changed. CI repeats it.
- Several small wishes in a row are checked and committed together.

## Not losing time with the last checks

A change can be built in three hours and then take three more, nearly all for full runs that find one fault at a time. So:

1. **The full run comes last, and is meant to be the only one.** It is no way to look for faults. Before it, the journeys that
   touch what was changed run alone, while building, not at the end of everything.
2. **What fails is repeated alone**, not with all the others.
   Before the fix, to see how often it fails; after it, at least three times as many rounds as one failure took. A fault that
   came once in ten rounds and is not seen in five is not proven gone.
3. **All failures of a run are put right together.** A new full run starts when none is left without a known cause.
4. **A cause is seen before it is fixed**: a trace of what happens on the page in the failing round, not a guess that fits.
5. A run is **read when its first failure shows**, not when it ends, and the search for the cause goes on beside it.
6. **Nothing is built or measured beside a full run**: a build replaces the files that it serves.
7. Before something long starts, one short call shows that what it needs answers (server, port, sign-in).
8. A change to a helper of the journeys alone: the journeys that use it, and one full run before the merge.
9. When the last checks take longer than an hour, the product owner is told what is open, what it costs, and the choice to
   merge into `dev` with a known fault written down.
- Do not look up again what this session, `MEMORY.md` or a decision already says.
