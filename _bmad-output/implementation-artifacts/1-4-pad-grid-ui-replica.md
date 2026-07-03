---
epic_num: 1
story_num: 4
story_key: 1-4-pad-grid-ui-replica
baseline_commit: adea41488394cc664611be01e9cc3448f867b545
---

# Story 1.4: Pad Grid UI Replica

Status: review

## Story

As a user,
I want an on-screen replica of my controller's pad layout, showing each pad's name and live state,
so that I can see the app's status without looking away from the screen. (FR11, FR12)

## Acceptance Criteria

1. **Given** the app is running, **when** the UI's design tokens are established, **then** the app renders in a dark theme using `--color-primary: #fb5607`, `--color-secondary: #3a86ff`, and `--color-tertiary: #8338ec` as shared CSS custom properties, consumed by `PadGrid` and every UI component from this story onward — no component hardcodes its own color.
2. **Given** the app is running with no samples assigned yet, **when** the UI renders, **then** the `PadGrid` component shows all 32 sample-trigger pads (corrected from 20 during this story — see Completion Notes) arranged as two fully-separated, deck-mirrored panels, each showing an "Empty" placeholder in place of a sample name and its LED indicator off (no sample assigned).
3. **Given** the store's pad state changes, **when** a pad's store entry updates, **then** the corresponding on-screen pad re-renders driven only by reading the store (AD-3) — never by the UI polling MIDI or audio state directly.

[Source: _bmad-output/planning-artifacts/epics.md#Story 1.4: Pad Grid UI Replica]

## Scope Note (read first — narrows what this story actually builds)

No sample-assignment data exists yet (`pads[padId]` in the store, per Story 1.3, has only `{ pressed: boolean }` — no sample name, no playback state). Story 1.5 owns sample assignment; Story 1.7 owns playback/LED-driving logic. This story does **not** invent those fields early (matches the "create entities only when needed" pattern already used in Stories 1.1/1.3 — `PadId` and `Preset` types were each added exactly when their owning story needed them, not before).

Practical consequence for AC #2/#3: every pad's sample-name display is the literal string `"Empty"` (not store-bound — there is nothing to bind to yet), and every pad's LED is **always** `off` (per AD-10, off = no sample assigned, which is true for every pad right now). AC #3's "re-renders when the store's pad entry updates" is about the *architecture* — `PadGrid` must subscribe to `useAppStore` reactively, not poll — which is fully buildable and testable now using the one field that *does* already vary, `pads[padId].pressed` (even though this story doesn't render anything different based on it yet; Story 1.7 will). Write the component so Story 1.5 can swap the hardcoded `"Empty"` for `pad.sampleName ?? 'Empty'` with a one-line change once that field exists, and Story 1.7 can swap the hardcoded `off` for a real LED computation once playback state exists.

**Physical layout accuracy**: no hardware photo or pixel layout reference is available in this workflow — "mirror the physical layout" is implemented as a reasonable grouped approximation (Sampler pads as their own row, each deck's 8 pads grouped together, left/right mirroring the two decks), not a pixel-precise recreation. Flag this to the user once running for a quick visual sanity check against their actual controller; it's a design judgment call they can adjust, not a technical correctness bug.

## Tasks / Subtasks

- [x] Task 1: Establish the design-token stylesheet (AC: #1)
  - [x] `src/renderer/src/assets/tokens.css` with the 3 brand colors, kept separate from the scaffold's `--ev-*` tokens.
  - [x] Imported from `main.tsx` alongside `main.css`.
  - [x] No dark-mode toggle added — dark is the only theme, per the locked decision.
- [x] Task 2: Build the `PadGrid` component (AC: #2, #3)
  - [x] `src/renderer/src/ui/PadGrid.tsx` iterates `ALL_PAD_IDS`, no hand-written pad list.
  - [x] Subscribes to `useAppStore((state) => state.pads)`.
  - [x] **Layout redesigned twice during this story based on real user feedback against an actual hardware photo** (see Completion Notes) — final structure: two fully-separated deck panels (no shared/central section), each containing 4 pad-groups (Sampler/Loop/Hotcue/Effect) arranged in a 2×2 quadrant, the two deck panels together spanning 80% of viewport width.
  - [x] Each pad cell renders its formatted label, "Empty" placeholder, and an always-`off` LED (per the Scope Note).
  - [x] All colors driven by Task 1's CSS custom properties — no hardcoded colors in `PadGrid.css`.
- [x] Task 3: Wire `PadGrid` into the app (AC: #2)
  - [x] Rendered in `App.tsx`. **Deviation, user-directed**: the story said not to remove Story 1.1/1.2's scaffold demo content and version/MIDI-status lines; the user later explicitly asked to remove the electron-vite scaffold demo (logo, description text, tip, Documentation/Send IPC links, `Versions` component) and the `Sampler v{appVersion}` line, keeping only `midi-status` and `PadGrid`. Applied — `App.tsx` is now minimal.
- [x] Task 4: Tests (AC: all — AD-11/NFR6)
  - [x] `@testing-library/react`, `@testing-library/jest-dom`, `jsdom` added as dev dependencies (versions matching current npm registry as of 2026-07-03).
  - [x] `PadGrid.test.tsx` uses a per-file `// @vitest-environment jsdom` directive (global `vitest.config.ts` stays `'node'` for the non-UI tests, confirmed no regression). **Real bug found and fixed**: RTL doesn't auto-cleanup between tests without `vitest.config.ts`'s `test.globals: true`, which this project doesn't set — renders accumulated across tests in the same file (a later test saw 80 pad elements instead of 20) until an explicit `afterEach(cleanup)` was added.
  - [x] `e2e/app.spec.ts` extended with a pad-count assertion, now importing `ALL_PAD_IDS` directly instead of a hardcoded number, so it can't silently drift out of sync with the real pad count again.
- [x] Task 5: Final acceptance pass
  - [x] `npm run lint`/`typecheck`/`test` clean throughout (agent-run, repeatedly, after every change). `npm run dev` and `npm run test:e2e` run by the user across several rounds — see Completion Notes for the full sequence of real findings.
  - [x] File List and Change Log updated below.

## Dev Notes

- **Read before starting**: all three prior stories' Dev Agent Records, especially Story 1.3's (established `ALL_PAD_IDS`, the store shape, and the `src/renderer/src/{store,midi}/` path convention this story extends into a new `src/renderer/src/ui/` sibling directory).
- **Path convention** (Stories 1.1-1.3): all renderer TypeScript/TSX source lives under `src/renderer/src/`. UI components go in `src/renderer/src/ui/`, per the Structural Seed.
- AD-3 (spine): `PadGrid` reads the store, never polls or duplicates state locally.
- AD-10 (spine): LED has exactly 3 conditions (off/on/blinking) — this story only ever renders `off`, since no sample/playback state exists yet. Do not invent a 4th state or try to anticipate `on`/`blinking` styling beyond making sure the LED element's structure can hold a state value later (e.g. a `ledState: 'off' | 'on' | 'blinking'` prop/type, hardcoded to `'off'` for now, not a boolean that would need reshaping later).
- Consistency Convention (spine, "Visual design tokens" row): dark theme only, the three named hex colors as CSS custom properties, established once and consumed everywhere — this story is where "once" happens.
- **Do not** modify `src/renderer/src/App.tsx`'s existing scaffold demo content (logo, "Send IPC" links, `Versions` component) beyond adding `<PadGrid />` — that content isn't yet scheduled for removal by any story, and removing it isn't in this story's scope.
- **Agent sandbox constraint** (Stories 1.1-1.3): `npm run dev` and `npm run test:e2e` must be run by the user. Component tests (Vitest + Testing Library) are fully agent-runnable, unlike the Electron-launching e2e tests.

### Project Structure Notes

- New: `src/renderer/src/assets/tokens.css`, `src/renderer/src/ui/PadGrid.tsx` (+ test).
- Modified: `src/renderer/src/main.tsx` (import tokens.css), `src/renderer/src/App.tsx` (render `PadGrid`), `vitest.config.ts` (jsdom environment, scoped or global per Task 4's investigation), `e2e/app.spec.ts`.
- `src/renderer/src/ui/` was an empty placeholder through Stories 1.1-1.3 — this is the story that starts populating it.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.4: Pad Grid UI Replica]
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#AD-3] — single store, reactive-read rule
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#AD-10] — 3-condition LED model
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#Consistency Conventions] — visual design tokens row
- [Source: _bmad-output/implementation-artifacts/1-3-controllerprofile-midi-map.md#Dev Agent Record] — `ALL_PAD_IDS`, store shape, path convention

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

- Full trail in `_bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/.memlog.md`, entries 58-60.
- Temporary diagnostics used and removed during this story: `console.log` of every dispatched logical event (`connection.ts`), and separately a raw-MIDI-byte logger (`Array.from(event.data).map(...)`) — the latter was the one that actually found the missing deck2-sample and both decks' effect-mode notes, since the parsed-event logger only shows recognized events and silently omits anything not yet in `NOTE_TO_PAD_ID`.

### Completion Notes List

- **This story's actual scope grew far beyond its original plan**, driven entirely by the user testing against real hardware and eventually providing a photo of the physical controller. Summary of the escalation, in order:
  1. Built the originally-planned layout: 3 sections (a shared "Sampler" row + Deck 1 + Deck 2), flat 4-column grids, "Loop"/"Hotcue" labels invented from the Mixxx XML's Mixxx-internal terminology.
  2. User feedback: "far from what's needed" — provided a photo of the real device. This revealed there is no separate physical Sampler bank; each deck has one 2×2 grid of 4 numbered pads that is mode-switched (Off=Hotcue / Loop / Effect / Sample) via a separate physical toggle.
  3. Redesigned to deck-mirrored panels with Loop/Hotcue sub-groups. User then said "everything should be duplicated between the decks, samplers included" and didn't recognize "Loop"/"Hotcue" as hardware labels — prompted an explanation referencing their own photo, plus a request to add scroll support (`overflow: hidden` from the Story 1.1 scaffold was still in effect, appropriate for a fixed splash screen, wrong for real growing content).
  4. **Empirical test 1** (temporary parsed-event logger): confirmed left deck's Sample-mode pad 1 fires `sampler-1` (validating the *existing* architecture's "4 global, not deck-owned" model) and that the right deck's Sample mode produced *no recognized event*.
  5. User pushed back that "no recognized event" isn't the same as "unwired" — correct. **Empirical test 2** (raw-byte logger, since the parsed-event logger silently drops anything not in `NOTE_TO_PAD_ID`): found the right deck's Sample-mode pads send real, previously-uncaptured notes `0x1f-0x22` (`0x1f` partially documented in the Mixxx XML as an alias to the existing global `Sampler2`; `0x20-0x22` not in the XML at all).
  6. User decision point (asked directly rather than guessed): should deck 2's sample notes alias the existing 4 global slots, or become 4 new independent ones? User chose **new independent slots** — a real FR1/FR3 scope change (20 pads → 24), also invalidating the "not tied to either deck" claim for the original 4 sampler pads, which were renamed `sampler-1..4` → `deck1-sampler-1..4` for consistency with the new `deck2-sampler-1..4`.
  7. User then reported the *same* physical pads in **Effect mode** (`0x1b-0x1e` right, `0x1-0x4` left) and asked to wire those too, "similarly if not already done." Verified in the XML (`EffectRack1_EffectUnit1-4` enable toggles, structurally identical single-note momentary buttons) and added as 8 more pads (24 → 32).
  8. Final layout fine-tuning (user-directed): 2×2 quadrant of the 4 pad-groups per deck, decks spanning 80% of viewport width, and removal of the Story 1.1 scaffold demo content down through the `Sampler v{appVersion}` line.
- **Net result**: FR1 corrected from 20 to 32 sample-trigger pads; FR3 corrected (no pad has a user-configurable channel anymore — all are deck-fixed). Both `epics.md` and `ARCHITECTURE-SPINE.md` (AD-2, AD-9, Structural Seed diagram) updated to match, with the full reasoning trail in the memlog rather than repeated inline everywhere.
- **Process lesson, explicit for future stories**: even a careful, programmatic XML extraction (Story 1.3's, which caught and fixed a real inconsistency on its first pass) still missed two entire pad categories, because the community-authored Mixxx preset itself only partially documented one deck's Sample mode and didn't distinguish "wired but unmapped" from "not present" — those look identical in a static file read. Only pressing real buttons and logging raw bytes (not parsed/filtered events) surfaced the gap. Given this pattern held twice in one story, any future "does this hardware do X" question should default to a raw-byte diagnostic check with the user rather than a document-only answer.
- Real bug fixed independent of the hardware discovery: RTL test pollution across `PadGrid.test.tsx`'s 4 tests (no `afterEach(cleanup)`, since this project doesn't set `vitest.config.ts`'s `globals: true`) — caught before it could mask a real failure.
- `npm audit`: 0 vulnerabilities after adding `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`.

### File List

**New:**
- `src/renderer/src/assets/tokens.css`
- `src/renderer/src/ui/PadGrid.tsx`, `src/renderer/src/ui/PadGrid.css`, `src/renderer/src/ui/PadGrid.test.tsx`

**Modified:**
- `src/renderer/src/main.tsx` — import `tokens.css`.
- `src/renderer/src/App.tsx` — removed the Story 1.1 scaffold demo content and version-display line (user-directed); renders `midi-status` + `PadGrid` only.
- `src/renderer/src/assets/main.css` — `overflow: hidden` → `overflow-y: auto`/`overflow-x: hidden` + `align-items: safe center` (scroll support without the flex-centering-clips-overflow bug).
- `src/shared/types/padId.ts` — `PadId` grew from 20 to 32 entries; `sampler-1..4` renamed `deck1-sampler-1..4`; added `deck1-effect-1..4`, `deck2-sampler-1..4`, `deck2-effect-1..4`.
- `src/renderer/src/midi/controllerProfile.ts` (+ test) — `NOTE_TO_PAD_ID` extended with notes `0x1-0x4`, `0x1b-0x1e`, `0x1f-0x22`.
- `src/renderer/src/store/appStore.test.ts` — updated pad-id references for the rename.
- `e2e/app.spec.ts` — pad-count assertion now imports `ALL_PAD_IDS` instead of a hardcoded number.
- `package.json`, `package-lock.json` — added `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`.

**Modified (planning artifacts, same story):**
- `_bmad-output/planning-artifacts/epics.md` — FR1 (pad count), FR3 (no configurable-channel pads), FR coverage map.
- `_bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md` — AD-2, AD-9, Structural Seed MIDI-map diagram.
- `_bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/.memlog.md` — entries 58-60.

## Change Log

- 2026-07-03: Story 1.4 implemented — design tokens, `PadGrid` component, 32 sample-trigger pads (corrected from 20 via extensive real-hardware verification with the user, including two rounds of raw-MIDI-byte diagnostics that found previously-unmapped deck 2 Sample-mode and both decks' Effect-mode pads). Layout iterated three times based on direct user feedback against an actual hardware photo, landing on two fully-separated, deck-mirrored panels with a 2×2 pad-group quadrant each, 80% viewport width. Removed the Story 1.1 scaffold demo content per user request. FR1/FR3 and the architecture spine corrected to match. Fixed an RTL test-cleanup bug and a flexbox overflow/scroll bug found along the way.
