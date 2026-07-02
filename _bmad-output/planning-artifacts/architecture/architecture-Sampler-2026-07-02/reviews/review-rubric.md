---
name: 'Sampler'
type: architecture-spine-review
reviews: '../ARCHITECTURE-SPINE.md'
created: '2026-07-02'
---

# Architecture Spine Review — Sampler

Reviewed: `ARCHITECTURE-SPINE.md` (2026-07-02) against `.memlog.md` (2026-07-02, same folder) using the reviewer-gate checklist for feature-altitude spines feeding `bmad-create-epics-and-stories`.

## Verdict

**Not yet gate-clear.** The spine is well-structured and most ADs are sound and enforceable, but one AD (AD-3) contains a rule that is internally inconsistent with the locked functional requirements it's supposed to constrain, which is exactly the class of gap that lets two epics diverge incompatibly. There is also one drafting defect (missing `[ADOPTED]` tag on AD-7) and a couple of smaller inconsistencies between the spine's diagrams and the memlog's locked requirements. Recommend fixing AD-3 and the AD-4/playback-mode gap before epics/stories are drafted; the rest are minor and can be fixed inline or carried into Deferred explicitly.

---

## 1. Does the spine fix the real divergence points, missing none?

Mostly yes. AD-1 (process split), AD-2 (single MIDI map source), AD-3 (single state authority), AD-4 (fixed audio chain), AD-5 (decode-once cache), AD-6 (preset persistence ownership), AD-7 (MIDI permission bootstrap), AD-8 (packaging/CI target) cover the major seams a builder could diverge on: process boundary, MIDI parsing, state ownership, audio graph shape, caching, persistence I/O, permissions, and release targets.

**Gap found:** the spine has no AD or rule addressing how the three locked playback modes (`one-shot-retrigger`, `toggle-play-stop`, `loop` — memlog line 21) interact with the fixed audio node topology in AD-4, which is phrased strictly as "one-shot per trigger." See Finding F1 below — this is a missing divergence point, not a legitimately out-of-scope one, because it's a locked functional requirement the audio engine epic must implement and AD-4 as written doesn't accommodate two of the three modes.

## 2. Is every AD's Rule enforceable and does it actually prevent its stated divergence?

Walked all 8 ADs individually.

- **AD-1**: Enforceable (contextIsolation/nodeIntegration flags are checkable in code review or CI lint). Prevents its stated divergence cleanly.
- **AD-2**: Enforceable in principle ("every raw MIDI message is parsed by ControllerProfile" is a checkable invariant — grep for raw note/CC literals outside `midi/`). Sound.
- **AD-3**: **Not enforceable as written — see Finding F2.** The rule "the audio engine ... may only read state, never write it" is flatly contradicted by the locked LED state model (`idle/armed/playing`) and by AD-4/AD-5's own design (audio engine owns `AudioBufferSourceNode` lifecycle and is the only code that can observe natural playback end via `onended`). As drafted, this rule cannot be followed for one-shot, toggle, or loop playback-end transitions without either violating AD-3 or leaving pad LEDs permanently stuck in "playing." This is the most severe finding in this review.
- **AD-4**: Enforceable for the one-shot-retrigger case; **silent/inconsistent** for toggle-play-stop and loop (Finding F1).
- **AD-5**: Enforceable and sound — "decode once, cache by file path/asset id" is a clear, checkable rule with no ambiguity.
- **AD-6**: Enforceable — "main-process-only, JSON under a fixed path" is checkable. The exact field shape is correctly left to Deferred since it doesn't create cross-epic divergence risk (round-trip-to-store is the actual constraint, and that's locked).
- **AD-7**: Rule itself (`setPermissionRequestHandler` grants `midi`+`midiSysex` before `requestMIDIAccess` is called) is enforceable and prevents the stated divergence (ad hoc HTTP-server workaround). **Drafting defect**: missing the `[ADOPTED]` status tag every other AD carries (Finding F3).
- **AD-8**: Enforceable ("Windows build never runs via Wine" is checkable in CI config) and sound.

## 3. Could anything under Deferred let two units diverge incompatibly?

Reviewed each Deferred item against "is this a real two-units-could-diverge risk masquerading as a legitimate deferral":

- **Crossfader curve (linear vs constant-power)** — legitimate deferral. Confined to one function inside the audio engine (crossfader gain stage); no other epic reads or depends on its shape. Low risk.
- **Exact preset JSON schema** — legitimate deferral *given* AD-6 already locks the required contents and round-trip constraint. The schema's field names/types are an implementation-epic-internal decision as long as only the persistence epic and the store's serialization boundary touch it. Low risk, correctly scoped.
- **Missing/moved sample file handling** — legitimate deferral. Affects only the preset-load path; doesn't fan out to other epics' data shapes.
- **Armed-pad LED behavior (static vs blink)** — **borderline.** This deferral is fine on its own (it's a UX/hardware-feel call), but it's downstream of the bigger, un-deferred gap in Finding F2: the spine hasn't decided *which component may write the "armed"/"playing" transitions at all*. Deferring the blink-vs-static question is safe; the ownership question underneath it is not deferred anywhere and is the real risk (folded into F2, not counted separately).
- **Testing strategy** — legitimate deferral at this altitude; doesn't create cross-epic incompatibility since it constrains verification, not production code shape.
- **Auto-update and code signing** — legitimate deferral; explicitly named rather than silently dropped, which is the correct handling. Minor note: unsigned builds will trigger OS-level security warnings (Windows SmartScreen / equivalent) that affect first-run UX for a casual-use packaged app — worth a one-line mention when this is revisited, not a spine defect now.

No new items need to move out of Deferred except the ownership question folded into F2.

## 4. Is named tech verified-current?

The memlog (lines 30-31) documents an explicit web-verification pass dated 2026-07-02 (same day) for Electron (v42.x latest stable, three-latest-majors-supported), electron-builder (v26.15.3), and Zustand (v5.0.14). The spine's Stack table correctly reflects majors-only pins consistent with this verification and carries a comment noting the verification date. This satisfies the checklist requirement.

**Minor gap (Finding F4):** the memlog explicitly flags TypeScript's version as *not* separately web-verified ("assumed current per training/general knowledge, not separately re-verified" — memlog line 30), yet the spine's Stack table lists "TypeScript | 5.x" with no annotation distinguishing it from the verified entries. Low stakes (TS 5.x has been current for a long time and is very unlikely to be wrong), but the spine silently launders an assumption into the same-looking table row as verified facts.

## 5. Spec/PRD-driven?

N/A per task framing — this was an ad hoc locked-decisions brief, not a spec/PRD-driven build.

## 6. Does the spine decide, defer, or open-question every dimension the feature altitude owns — especially the operational/environmental envelope?

- **Deployment/environments**: N/A is legitimate here — Sampler is a single local desktop artifact with no server-side deploy and no staging/prod environment split. AD-8 covers the one real "deployment" dimension this app has (packaging + CI target platforms). Not a silent gap.
- **Infra/provider strategy**: N/A, correctly — no backend, no cloud provider, nothing to decide.
- **Operations (crash reporting, logging, update mechanism)**: Auto-update is explicitly Deferred (fine). **Gap:** there is no mention anywhere — decided, deferred, or open-question — of basic operational concerns like crash/error logging or telemetry (even to say "explicitly none, out of scope for a local hobby app"). This is a small thing for a casual-use desktop app but the checklist calls for the dimension to be *addressed*, even if the answer is "not needed." Low severity given the app's scale, but technically a silent dimension (Finding F5).
- **Every other feature-owned dimension** (process architecture, MIDI mapping, audio graph, state management, persistence, packaging) is explicitly decided via AD-1 through AD-8. This is a strong showing overall.

## 7. Structural seed / diagrams vs. memlog's locked MIDI map and functional requirements

Checked note ranges and totals arithmetically:
- Sampler pads: `0x5-0x8` = 4 notes. Matches memlog ("4 dedicated Sampler pads notes 0x5-0x8").
- Deck1 hotcue+loop: `0x9-0x10` = 8 notes. Matches memlog ("8-per-channel... notes 0x9-0x10").
- Deck2 hotcue+loop: `0x23-0x2a` = 8 notes. Matches memlog ("deck2 equivalent at notes 0x23-0x2a").
- Total: 4+8+8 = 20, matches both documents' "20 sample-trigger pads" claim. **Consistent.**
- CC assignments (volume 0x36/0x3b, EQ 0x37-39/0x3c-3e, crossfader 0x3a) transcribed identically between spine and memlog. **Consistent.**

**Found inconsistency (Finding F6, minor):** the memlog's stated rationale for AD-7 (main-process sysex permission bootstrap) is that "the LED-output feature depends on sysex-capable MIDI access" (memlog line 32). But the spine's own structural-seed diagram describes LED output as plain "note-on/off per pad (on/off only, no color)" — standard MIDI note messages, which do not require the sysex permission grant. This is either (a) a latent inaccuracy carried from the prior design session into the memlog and now the spine, or (b) an underspecified fact about this specific controller (some controllers do use sysex for LED control even for on/off). Either way, the spine states a rule (AD-7) whose justification doesn't match its own MIDI-map diagram, and this should be verified against the actual Hercules DJControl Instinct / Mixxx mapping XML before epics assume sysex is required for LED control. The AD-7 rule itself is harmless to keep even if sysex turns out unnecessary (requesting it is not costly), so this doesn't block the gate, but the inconsistency should be corrected or footnoted.

**Everything else** — per-pad data model, mixer model, persistence model, platform/perf envelope — maps cleanly from memlog to spine with no numeric or structural inconsistency found.

---

## Findings Summary (severity-ordered)

| # | Severity | Finding |
|---|----------|---------|
| F2 | **High** | AD-3's rule ("audio engine may only read state, never write it") is unenforceable given the locked `idle/armed/playing` LED model — nothing can flip a pad back to "idle" when a one-shot/toggle/loop sample finishes playing, because only the audio engine observes that event and AD-3 forbids it from writing to the store. This is a real epic-vs-epic divergence risk (audio engine epic vs. state/store epic will each invent an incompatible workaround) and must be fixed before epics are cut — e.g. by carving out an explicit exception ("audio engine may dispatch a narrow `playbackEnded(padId)` action") or by moving end-of-playback detection into a different owner. |
| F1 | **High** | AD-4's audio chain rule is phrased only for "one-shot per trigger" playback; it doesn't address how `toggle-play-stop` and `loop` playback modes (both locked functional requirements) fit the fixed node topology — e.g., whether a toggle/loop pad reuses one long-lived source node vs. AD-4's implied create-fresh-per-trigger model, and how a second trigger stops/replaces a currently playing loop node. Silent on a locked requirement that the audio-engine epic must implement; should be resolved or explicitly folded into Deferred with a named risk. |
| F3 | **Low** | AD-7 is missing the `[ADOPTED]` status tag every other AD (AD-1–AD-6, AD-8) carries — a drafting/formatting defect that creates ambiguity about whether AD-7 has the same binding status as the others. |
| F6 | **Low** | The memlog's justification for AD-7 (LED output "depends on sysex") is inconsistent with the spine's own structural-seed diagram, which describes LED output as plain on/off note messages (no sysex needed for that). Doesn't block the gate — the AD-7 rule is harmless either way — but the underlying fact should be verified against the actual Hercules DJControl Instinct MIDI map before being treated as settled. |
| F4 | **Low** | The Stack table presents TypeScript 5.x with the same visual authority as the web-verified entries (Electron/electron-builder/Zustand), but the memlog explicitly says TS's version was assumed, not separately verified. Should be annotated or verified, not silently blended in. |
| F5 | **Low** | The operational dimension (crash/error logging, telemetry) is never mentioned — not decided, not deferred, not an open question. For a casual-use local desktop app the answer may simply be "out of scope," but the checklist requires the dimension to be explicitly addressed rather than left silent. |

## Recommendation

Fix F1 and F2 before running `bmad-create-epics-and-stories` — both are exactly the "two epics diverge incompatibly" failure mode the gate exists to catch (audio-engine epic and state/store epic have no way to agree on playback-end/LED-state ownership as currently written). F3–F6 are cheap to fix inline (tag, one footnote, one Deferred line) and don't block proceeding if time-boxed, but should not be left to accumulate across future spines.
