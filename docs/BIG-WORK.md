# How we do big work

For anything with several phases, more than a few slices, or more than one module. What smaller work
needs stands in `docs/REVIEWS.md`.

## The idea

One **coordinator** plans the order, hands out work, checks what comes back, and is the only one who merges. **Builders**
each have one lane and one worktree. **Reviewers** try to break what a builder made, and never review their own work.
Everything that somebody would need to go on after a power cut is in git, at once and not at the end of the day.

**At most 3 agents run at the same time**, builders and reviewers together (W7). So there are at most three lanes with work in
them; a finished slice waits for a free place before its review, and reviews go before new slices.

## Before the first line of code

1. **Settle the product questions.** Look at the market and the PRD first, ask the product owner only what needs them, all in
   one go, each with a recommended answer and its reason. Answers go to `docs/prd/DECISIONS.md`. What comes up later is settled from the PRD, then from common practice,
   recorded with its reason, and listed for the owner at the end. Nobody guesses silently, and nobody waits.
2. **Write the plan of each task** in `tasks/plans/T-NNN-plan.md`: slices, tables, routes, rules, tests, order.
3. **Write the contracts** between the tasks in one file (`tasks/plans/<NAME>-CONTRACTS.md`): events, shared types, who fills
   which field. It wins over every plan.
4. **Have the plan attacked** by somebody who did not write it, until nothing serious is found. A fault in the plan costs an
   hour here and days later.
5. **Open the log**: `tasks/T-NNN-<name>.md`, one file for the whole piece of work (below).

## Slices and lanes

- A slice is what one builder makes in a few hours and one reviewer can hold in their head. It has its own tests and can be
  merged on its own.
- What other slices stand on comes first: shared services, the kit for the screens, the foundation of the module.
- A **lane** is a row of slices that touch the same files. Different lanes work side by side, slices of one lane do not.
- Screens start when the API they need is merged, or at least reviewed. Then they merge after it.
- One worktree and one branch (`work/t-NNN-…`) for each lane, outside `/tmp`. The main checkout belongs to the coordinator.
- A finished slice gets a branch name of its own (`…-1`, `…-2`), so the builder goes on while it is reviewed.
- Migration timestamps in a branch are provisional. Whoever merges second gives theirs a later one.
- `openapi.json` is regenerated after a merge, never merged by hand.

## The life of a slice

1. **Build** it by the plan, with a test for every rule. The builder breaks rules on purpose and looks whether a test notices.
2. **Test** what was touched, and report: head, what differs from the plan, decisions taken, what was not checked.
3. **Review**, as deep as `docs/REVIEWS.md` says. A full review runs the code: another person's data, the wrong role, the same
   call twice and at once, a worker killed in the middle, large data, odd input, then 20 to 40 faults put in on purpose.
4. **Fix.** Serious findings at once, small ones in one commit. Serious fixes are looked at again, by the same reviewer.
5. **Try the merge** in a clean checkout, and make the **full run once, there**: Go build, vet, lint,
   `sqlc diff`, OpenAPI comparison, unit and all integration tests; for screens lint, types, tests, both builds, and,
   once they exist, page weights and all journeys.
6. **Merge** only if every result is green **and** was made on exactly the code that is merged. A script checks both, not
   the eye (`trymerge.sh`, `rerun.sh`, `webfull.sh`, `mergegreen.sh`). Then push and log.
7. **Clean up at once** (W11), before the next slice starts: `tools/big-work/cleanup.sh BRANCH... COMPOSE_PROJECT...` removes the worktrees and
   branches of builder and reviewer, their stacks with volumes and images, old backups, and build cache nobody uses. It refuses what is not merged.

A test that fails once is not run again until it is green: first find out why. A check that did not run at all is repeated,
and the log says so.

## The log

`tasks/T-NNN-<name>.md` is read first in every session. It holds:

- the standing instructions of the product owner, in full
- a table of what is open: branch, worktree, state, who, what comes next
- the log: one entry for each start, report, decision, merge and mishap, with commit ids
- facts that a later slice needs ("the export job has to skip what is only planned")
- what a person still has to do before the launch

It is written the moment something happens and pushed at once. Unlike a normal task file it may grow long; what is durable
moves to an ADR, to `memory/` or to `DECISIONS.md`, and the file goes when the work is shipped.

## Nothing gets lost, on any machine

- One machine's work is taken up on another. What the work produces and the next one needs is in the repository, not beside it:
  plans, decisions, reports (`tasks/reviews/`), briefs (`tasks/briefs/`), helper scripts (`tools/big-work/`), the log.
  How to go on elsewhere: `tasks/README.md`.
- Small commits, pushed often. Commits that change only documents carry `[skip ci]`.
- A loop (`tools/big-work/snapshot.sh loop`) saves all uncommitted work of every worktree to `wip/*` branches every five minutes. They hold unreviewed work and
  are never merged. They are deleted at the end.
- After a power cut, before anything goes on: `git fsck`, compare each worktree with its backup, read the last steps of
  everybody who was cut off (`tools/big-work/aftercut.sh` reports, it changes nothing), start the helpers again, and only then the work.

## After a usage limit

The work goes on by itself after every reset, without the product owner having to say so (W9).

- **When the work starts**, and again in every new session, the coordinator sets a recurring wake-up (every 30 minutes). Its text: if the work is unfinished
  and nothing is running, read the log and go on with its next step; if something is running and healthy, do nothing. It ends when the work is finished.
- **When the limit is near or reached**: stop the agents, commit and push the log with the exact next step and who was at what, leave the wake-up on.
- **After the reset**: compare the worktrees with the log, wake the same agents again with one message (new ones only if they no longer answer), look whether the
  backup loop and the guards still run, go on. No question to the owner, and no repeated work.
- The wake-up lives in the session: it needs the session open and the computer awake. If the session was closed, "go on with `tasks/T-NNN-….md`" in a
  new one is enough, and the first thing done there is to set the wake-up again.

## The machine is shared

- Heavy runs (all integration tests, all journeys, load tests) wait in a queue with a few places (`heavy.sh`); one place is the
  coordinator's.
- Guards watch memory and disk (`memguard.py`, `diskguard.sh`). A cache is never deleted while a build runs.
- **Whoever made it removes it, as soon as it is no longer needed** (W11): a stack when its tests are done, images after the look at them, scratch files
  with the report. A report names what was left and why. What belongs to other projects is never removed without the owner's word.
- Everybody stops only what they started, by its id, and takes another port when one is in use.

## The computer is shared (W12)

- **Always**: tests, builds, servers and scripts have the lowest priority for processor and disk. The scripts in `tools/big-work/` do it by themselves; whoever starts something by hand
  begins the command with `. tools/big-work/env.sh`. `python3 tools/big-work/lower.py` runs in the background as long as the work goes on, for what was started otherwise and for the containers.
- **While the owner uses the computer**, to play or for anything that must not stutter: `date -d '+6 hours' +%s > ../.qp-work/.shared`. The graphics card may be used, unless the owner says no: `touch ../.qp-work/.no-gpu`. Everything then keeps to the slow cores
  (where all are alike it leaves eight threads alone), or to those that the owner leaves to it: `echo 8-19 > ../.qp-work/.shared-cores`. When the owner is done: remove these files, and it takes all cores again within seconds.
- **Normal priority** only when the owner asks for it, and for that session alone: stop `lower.py` and `date -d '+6 hours' +%s > ../.qp-work/.normal`. The next session removes the file and starts `lower.py`.
- **Slowed down, not stopped.** Only when the owner says "pause" or "stop" do tests, builds and containers rest until their word. Agents get to know both.
- Priority alone is not enough. Programs of another session or in containers are weighed against the owner's as a group, whatever their own priority says: only keeping to other cores holds them back.
- A test that only ran out of time meanwhile is repeated later and is no finding. Measurements of speed wait.

## What a brief says

**To a builder:** goal and slices, worktree and branch, what may not be touched, the plan and the decisions that count, what
earlier slices promised, when it is done, what to report. And: when the same thing fails three times, stop and report.

**To a reviewer:** the commit, what the slice can go wrong with, worst first, what is decided and not open, what need not be
repeated, and that the builder's report is no proof. The report says first whether it may be merged, then the findings with
how to see them, then what was not checked, and keeps what was seen apart from what was only read.

## The end

1. Walk through the whole product in the browser as a guest, a listener and every staff role, with fresh data.
2. Review the whole branch once more.
3. Clean up what is left: the last worktrees, all backups, the work area with its cache, plans.
4. Tell the product owner: what works, how to try it, every decision taken for them, and what still needs a person.
