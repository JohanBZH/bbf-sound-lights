---
name: 'Sampler'
type: architecture-review
review-kind: adversarial
target: architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md
purpose: 'Find pairs of one-level-down units (epics/stories) that each obey every AD to the letter yet build incompatibly'
created: '2026-07-02'
---

# Adversarial Review — Sampler Architecture Spine

## Method

For each AD, construct two plausible epics/stories that a planner would split this spine into, have each built by a different implementer reading only the spine (not each other's code), and check whether the spine pins enough detail that they *must* converge on the same shapes/contracts/timing. Where they can diverge while each remains individually spine-compliant, that's a real hole. Nitpicks (stylistic ambiguity that wouldn't actually break integration) are noted separately and not counted as findings.

---

## Finding 1 — SEVERE: No canonical pad/channel identifier scheme, so AD-3's action contract is name-only, not shape-only

**AD cited:** AD-3, Consistency Conventions ("Naming" row)

**The two units:** "MIDI input layer" epic (implements `ControllerProfile` → dispatches `assignSample`/pad actions from `padPressed`) vs. "UI/pad grid" epic (dispatches the same actions from click/drag-drop handlers in `PadGrid`).

**The clash:** AD-3 and the conventions table lock the *action names* (`assignSample`, `setChannelVolume`) and the rule that mutation only happens through named actions. Nothing in the spine — not AD-2, AD-3, nor the structural seed — pins the **identifier shape** those actions take a payload of. The MIDI map itself (Structural Seed mermaid) has three physically different pad groups with different addressing semantics:
- 4 Sampler pads: "channel: per-pad configurable"
- Deck1/Deck2 hotcue+loop pads: "channel: fixed = 1 / fixed = 2"

A MIDI-layer implementer reading only this diagram has a natural reason to model `padId` as a compound `{bank: 'sampler' | 'deck1' | 'deck2', index: number}` (mirrors the hardware grouping and the fixed-vs-configurable channel distinction). A UI implementer building `PadGrid` from the ER diagram (`PRESET ||--o{ PAD_ASSIGNMENT`, flat collection, no bank field mentioned) has equally good reason to model pads as a flat `padId: number` (0–19) indexed array, because nothing in the entities diagram implies a bank subdivision. Both are fully AD-3-compliant: both go through a named action, neither keeps a shadow copy of state, neither is called cross-consumer. They will not link — `assignSample(padId, ...)` means two different argument types to the two teams, discovered only at integration.

**Fix:** Add an AD (or extend AD-3) that names the canonical entity-identifier scheme — e.g. "pads are addressed by a single flat `padId` string/number defined in `src/shared/types.ts`; `ControllerProfile` and UI both translate their own addressing (bank/note, grid row/col) into this canonical id before calling a store action." This is exactly what `src/shared/` is for per the Structural Seed, but the spine never says the ID scheme is a *shared type owned by neither adapter*, so as written each adapter is free to invent its own.

---

## Finding 2 — SEVERE: `src/shared/` type ownership is asserted, not assigned — two boundary-contract authors can race

**AD cited:** AD-1, AD-6, Consistency Conventions ("Boundary contract" row)

**The two units:** "Preset save" story (main-process OS adapter: `writePreset`) vs. "Preset load" story (main-process OS adapter: `readPreset`, or plausibly split further into a renderer-side "load preset into store" story).

**The clash:** The Consistency Conventions table requires every `contextBridge` function be "typed on both sides (shared `src/shared/` types)" — but the spine never says who writes the shared type first, and AD-6 explicitly defers the exact preset JSON schema ("exact field shape: see Deferred"). If "save" and "load" are built as two separate stories in the same sprint (plausible, since the epic breakdown prompt explicitly suggests "Preset persistence" as one epic that could fork into save/load stories), and the schema is genuinely not locked yet, each story's implementer has a spine-sanctioned reason to write their own working draft of the `Preset`/`PadAssignment`/`ChannelSettings` interface into `src/shared/` to unblock themselves. `writePreset` serializes store state its author's way; `readPreset` deserializes into store state its author's way. Both round-trip fine standalone (self-consistent), but the two shapes need not agree — e.g. one encodes channel volume as `0..1 float`, the other as `0..127 MIDI-scaled int`; one nests EQ under `channelSettings.eq.{low,mid,high}`, the other flattens to `eqLow/eqMid/eqHigh`. Both are AD-6-compliant ("contains the subset of store state needed to reconstruct...") because AD-6 doesn't pin field shape — that's the explicit point of the deferral.

**Fix:** This is the deferral itself creating cross-story risk, which the prompt asked to check for — confirmed real. Recommend: either (a) sequence the epic breakdown so "define preset schema" is its own prerequisite story that both save and load block on (schema lands in `src/shared/` before either persistence story starts), or (b) if save/load must proceed in parallel, promote "exact preset JSON schema" from Deferred to an ADOPTED AD before those stories are cut, even if the crossfader-curve and missing-file-handling deferrals remain open (they don't block the schema's field shape the way this does).

---

## Finding 3 — MODERATE: MIDI map hex ranges are ambiguous in cardinality and index order

**AD cited:** AD-2

**The two units:** Two implementers both building `ControllerProfile` (e.g. if "MIDI input" is split into "pad mapping" vs "mixer/LED mapping" stories, or simply two people building the same story from the diagram alone without the raw Mixxx hex table).

**The clash:** AD-2 says `ControllerProfile` "encodes the full Hercules DJControl Instinct map (see Structural Seed) as data" — but the Structural Seed only gives a mermaid diagram, not the raw table, and the prompt correctly flags this as the risk to check. Concretely:
- "Deck1 hotcue1/2 + loop, note 0x9-0x10" is a range of 8 notes (0x9,0xa,0xb,0xc,0xd,0xe,0xf,0x10) for what's named as 2 hotcues + "loop" (ambiguous: loop-in/out? loop on/off? one control or several?) — the count of logical controls implied (2) doesn't match the note range size (8), with no stated mapping of which note is which control.
- No stated ordering convention (ascending note = left-to-right pad, or top-to-bottom, or hardware-panel order) for any of the three pad groups.
- 4 Sampler pads at "note 0x5-0x8" (4 notes for 4 pads, consistent) sets a *different* implicit pattern (1 note per pad) than the Deck groups (8 notes for what reads as 2+ controls), inviting an implementer to guess the Deck ranges are "2 hotcue notes + 6 loop-related notes" one way, another implementer to guess "4 hotcues (2 per deck-page) + 4 loop points" another way.

Two builders each producing a `ControllerProfile` module that type-checks and satisfies "encodes the map as data, not magic numbers" (AD-2's literal text) can produce genuinely different note→logical-event tables. This wouldn't surface as an obvious diff-level clash the way Findings 1–2 would (it's one module, less likely to be split across two independently-built units) — but if "pad mapping" and "mixer mapping" are cut as separate stories against the same `ControllerProfile` file, or if the story is re-estimated/rebuilt by a different dev without access to the original Mixxx source, the ambiguity is real and silent (wrong pad lights up / wrong sample triggers, no compile-time signal).

**Fix:** This is a documentation/spec-completeness gap rather than a spine-invariant gap: attach the actual raw hex table (or a link/citation to the Mixxx shipped preset file) as a companion artifact referenced by AD-2, not just the mermaid summary. Mermaid diagrams are lossy for this kind of enumeration; AD-2's rule is fine, its *evidence* isn't self-sufficient for an implementer to act on without the source table.

---

## Finding 4 — MODERATE: Audio node lifecycle (create/reuse/teardown) is unconstrained beyond signal order and buffer caching

**AD cited:** AD-4, AD-5

**The two units:** "Audio engine" epic building the Web Audio graph vs. "UI/pad grid" epic whose channel-settings controls (volume fader, EQ knobs) are expected to affect that graph live per AD-3 ("audio engine... builds/updates the Web Audio graph from store state").

**The clash:** AD-4 fixes node *order* per pad/channel and AD-5 fixes buffer *decode* caching, but neither AD says anything about the lifecycle of the non-source nodes (pad gain, channel volume gain, the 3 BiquadFilterNodes, crossfader gain). Two readings are both individually AD-4/AD-5-compliant:
- **Reading A (long-lived channel graph):** channel gain/EQ/crossfader nodes are created once at app init (or once per channel, at first pad assignment) and live for the app's lifetime; only the `AudioBufferSourceNode` (explicitly "one-shot per trigger" per AD-4's own wording) is created/destroyed per hit. Store subscriptions call `.gain.value =` / `.frequency.value =` on long-lived nodes when `channelVolumeChanged`/`eqChanged` fire.
- **Reading B (rebuild-on-change):** the whole per-pad chain including channel gain/EQ nodes is torn down and rebuilt from AD-4's fixed order every time relevant store state changes (simpler mental model: "audio engine builds... the graph from store state" in AD-1's own wording could be read as "on every relevant state change, (re)build the graph").

These produce very different code: Reading A needs the audio engine to hold a `Map<channelId, {volumeNode, eqNodes, crossfaderNode}>` and mutate node params; Reading B needs it to be a pure `(state) => graph` builder invoked on each store change with cleanup of prior nodes (disconnect/GC). If the audio-engine story and the mixer-UI story are built by different people, the UI side's assumption about *how fast/whether* a volume-knob drag results in an audible, click-free change depends entirely on which lifecycle the audio engine chose — and Web Audio has well-known audible-click risk if Reading B is naively implemented (disconnecting/reconnecting gain nodes mid-signal instead of ramping `.value`). This is a real latency/quality-affecting divergence, not just a style choice, and both readings satisfy AD-4 and AD-5's literal text.

**Fix:** Extend AD-4 (or add AD-4a) to state node lifecycle explicitly: e.g. "Channel-level nodes (gain, EQ, crossfader) are created once per channel at store-subscription setup and live for the app's session; only `AudioBufferSourceNode` + its per-trigger pad-gain node are created per trigger and disconnected on `ended`. Parameter changes (volume/EQ/crossfader) mutate existing node `.value` via `setTargetAtTime`/linear ramp, never node teardown/rebuild." This closes both the architectural ambiguity and a latent audio-glitch risk.

---

## Nitpicks (not counted as findings — unlikely to cause real incompatibility)

- **AD-7 permission bootstrap ordering vs. AD-2 device adapter startup**: AD-7 is clear enough ("before the renderer calls `requestMIDIAccess`") that this is a sequencing rule any implementer can follow without ambiguity; flagged only because it's a cross-process ordering dependency, but the spine already states the ordering directly.
- **AD-8 CI runner split**: unambiguous, no two-unit divergence risk — it's a single build-config concern, not something two independently-built units could disagree on.
- **Crossfader curve deferral**: correctly scoped as Deferred and doesn't create a two-builder clash the way the preset-schema deferral does, because there's no natural "two stories" split around a single gain-curve formula the way there is for save/load — whichever story implements AD-4's crossfader stage picks one curve, and nothing else depends on the choice being made twice.

---

## Summary Table

| # | Severity | AD(s) | One-line |
| --- | --- | --- | --- |
| 1 | Severe | AD-3, Conventions | No canonical pad/channel ID shape — MIDI-layer and UI stories can each invent incompatible `padId` payloads for the same action names. |
| 2 | Severe | AD-6, Conventions | Preset schema deferral + unassigned `src/shared/` ownership lets parallel save/load stories draft incompatible `Preset` shapes. |
| 3 | Moderate | AD-2 | Mermaid-only MIDI map is ambiguous in note-range cardinality/order without the raw hex table; two `ControllerProfile` builds could diverge silently. |
| 4 | Moderate | AD-4, AD-5 | Node lifecycle (long-lived vs. rebuild-per-change) is unconstrained — affects both architecture and audible-click risk, and both readings are AD-compliant. |
