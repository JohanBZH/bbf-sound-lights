---
epic_num: 5
story_num: 3
story_key: 5-3-vote-tab-ui
---

# Story 5.3: Vote Tab UI

Status: review

## Story

As the host,
I want the vote controls and results in a tab next to my notes,
so that I can run a vote without leaving the main screen. (FR21, FR22, FR24-history, FR27-tabs)

## Acceptance Criteria

See [epics.md#Story 5.3](../planning-artifacts/epics.md).

## Tasks / Subtasks

- [x] Task 1: `NotesVotePanel` with `Notes | Vote` tabs (same tab pattern as `DeckModeTabs`).
- [x] Task 2: `VotePanel`: setup (N, New vote with confirm when incomplete), take rows (rank,
  score, dBFS gap, clip flag, select), Start/Stop, too-short / too-close notices, compact history.
- [x] Task 3: Component tests.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- `Notes.tsx` untouched: `NotesVotePanel` adds the tab strip above it.
- Take rows show score, gap to the leader in dB (or dBFS for the leader), clip flag, rank, trophy once
  complete. Clipped takes produce a "re-record every take" warning, per the operating rule.
- Component tests in `soundcheckUi.test.tsx` (VotePanel, NotesVotePanel, LiveLevel, MicToggleButton).

### File List

src/renderer/src/ui/{NotesVotePanel.tsx,VotePanel.tsx,soundcheckUi.test.tsx}, src/renderer/src/App.tsx
