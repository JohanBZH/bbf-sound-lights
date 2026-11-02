---
epic_num: 5
story_num: 2
story_key: 5-2-votes-takes-persistence
---

# Story 5.2: Votes, Takes and Persistence

Status: review

## Story

As the host,
I want to run a vote of N takes and keep its result,
so that the loudest reaction wins and the result survives a crash. (FR21, FR22, FR23, FR24)

## Acceptance Criteria

See [epics.md#Story 5.2](../planning-artifacts/epics.md).

## Scope Note (read first)

- Vote state lives in the renderer store (AD-3); main only persists files (AD-6 pattern, new
  `voteStore.ts`, directory-parameterized like `presetStore.ts`).
- Take start/stop go to the native meter through IPC; the result (`maxDbfs | null`) comes back
  from Rust. `null` means no complete 2 s window, i.e. "too short".
- Files: `userData/votes/<id>.json`, id = ISO timestamp made filename-safe. Written after every
  take (crash safety), never for an empty vote.
- Pure functions for ranking/score/summary in `src/shared/` so main, renderer and the future
  web page share them.

## Tasks / Subtasks

- [x] Task 1: `src/shared/types/soundcheck.ts` + `src/shared/soundcheck/score.ts` (score mapping,
  ranking, too-close, vote summary) with unit tests.
- [x] Task 2: `src/main/voteStore.ts` (write/list) + IPC + tests.
- [x] Task 3: Store actions: `newVote`, `selectTake`, `takeStarted`, `takeFinished`, resume on
  startup, scale snapshot rule; `soundcheck/voteController.ts` orchestrating IPC + persistence.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- `src/shared/soundcheck/results.ts`: score mapping, ranking, too-close, next empty take, summary; shared so
  the future host web page computes results identically.
- Store slice `soundcheckSlice.ts` composed into the single store. A take lost to a device change/meter
  restart is discarded with a notice (its windows would mix two devices).
- `voteStore.ts` refuses ids that are not `[\w-]+` (the id becomes a file name).
- Too-short takes write nothing; an empty vote is never written, and disappears on New vote.

### File List

src/shared/soundcheck/results.ts(+test), src/main/voteStore.ts(+test), src/renderer/src/store/{soundcheckSlice.ts(+test),appStore.ts},
src/renderer/src/soundcheck/soundcheckController.ts(+test)
