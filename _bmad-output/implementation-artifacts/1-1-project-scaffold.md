---
epic_num: 1
story_num: 1
story_key: 1-1-project-scaffold
baseline_commit: 290bd51e8f801baef1f7c7d2736b07d5c2280db4
---

# Story 1.1: Project Scaffold

Status: review

<!-- Note: Validation is optional. Run validate-create-story for quality check before dev-story. -->

## Story

As a developer,
I want the project scaffolded with the `electron-vite` react-ts starter, the AD-1 main/preload/renderer process split, and working Vitest/Playwright/CI harnesses,
so that every later story (1.2 onward) has a real, working, tested Electron + TypeScript + React app to build on, with regressions caught automatically.

## Acceptance Criteria

1. **Given** a clean checkout, **when** the scaffold is generated and adapted to the spine's source tree (`src/main/`, `src/preload/`, `src/renderer/`, `src/shared/`), **then** the app builds and launches in dev mode showing a blank renderer window.
2. **And** the main process has `contextIsolation: true` and no `nodeIntegration` in the renderer (AD-1), verified by the renderer having no direct access to Node/`fs` globals.
3. **And** an empty typed `contextBridge` API is exposed from `src/preload/` with at least one round-trip call working end-to-end (an `app:getVersion` call), proving the boundary contract works before any real feature uses it.
4. **Given** the scaffold does not include test tooling by default, **when** Vitest and Playwright are added explicitly and wired into `package.json` scripts (`test`, `test:e2e`), **then** one trivial passing test exists for each — a Vitest unit test and a Playwright test that launches the app and asserts the window opens and the `app:getVersion` round trip returns a string.
5. **Given** the scaffold and test tooling are pushed to the public GitHub repo, **when** a GitHub Actions workflow is added at `.github/workflows/ci.yml`, **then** it runs on every push and pull request: install deps, lint, typecheck, `vitest run`, and `playwright test`, and the workflow fails the check if any step fails.

[Source: _bmad-output/planning-artifacts/epics.md#Story 1.1: Project Scaffold]

## Tasks / Subtasks

- [x] Task 1: Scaffold the Electron + Vite + React + TS project (AC: #1)
  - [x] Scaffolded via `npm create @quick-start/electron@latest sampler-scaffold-tmp -- --template react-ts` into a temp dir (user ran interactively per CLI-friction handoff), verified standalone, then merged into repo root (only `.gitignore` collided; merged by hand). No pre-existing dirs touched.
  - [x] `npm install` clean (0 vulnerabilities); `npm run dev` confirmed by user to launch an Electron window showing the template's default renderer content.
  - [x] Generated layout already matched `src/main/`, `src/preload/`, `src/renderer/`; created `src/shared/types/` with only `ipc.ts` (+ its test) — no `PadId`/`Preset` pre-created.
  - [x] `package.json` `name`/`description`/`author`/`homepage` updated for this project.
- [x] Task 2: Verify the AD-1 process isolation boundary (AC: #2)
  - [x] `BrowserWindow` webPreferences set to `{ contextIsolation: true, nodeIntegration: false, sandbox: false }` — **deviation from the story's literal wording**: `sandbox: true` was tried first (per this task's original text) but caused a real, reproduced bug (see Completion Notes) and was corrected to explicit `sandbox: false`, which is what the template shipped and what AD-1 actually requires (AD-1 never mandated `sandbox: true`).
  - [x] Playwright e2e assertion added (`e2e/app.spec.ts`) confirming `typeof window.require === 'undefined'` and `typeof window.process === 'undefined'`.
- [x] Task 3: Add a typed contextBridge round-trip API (AC: #3)
  - [x] `src/shared/types/ipc.ts` exports `AppApi { getVersion(): Promise<string> }`.
  - [x] `src/preload/index.ts` exposes `api: AppApi` via `contextBridge.exposeInMainWorld('api', { getVersion: () => ipcRenderer.invoke('app:getVersion') })`.
  - [x] `src/main/index.ts` adds `ipcMain.handle('app:getVersion', () => app.getVersion())`.
  - [x] `App.tsx` calls `window.api.getVersion()` on mount and renders `Sampler v{appVersion}`.
  - [x] `window.api: AppApi` declared in `src/preload/index.d.ts`.
- [x] Task 4: Add Vitest unit testing (AC: #4)
  - [x] `vitest` installed; `vitest.config.ts` scoped to `src/**/*.test.{ts,tsx}`.
  - [x] `"test": "vitest run"` added.
  - [x] `src/shared/types/ipc.test.ts` passes (1/1). Also fixed a real gap: neither `tsconfig.node.json` nor `tsconfig.web.json` originally covered `src/shared/**` or test files at all, so a type error there would never have been caught by `npm run typecheck` — added `src/shared/**/*` to `tsconfig.node.json`'s include.
- [x] Task 5: Add Playwright e2e testing for the Electron app (AC: #4)
  - [x] `@playwright/test` + `playwright` installed; `playwright.config.ts` added (single Electron project, no browser config).
  - [x] `e2e/app.spec.ts` written using `_electron.launch({ args: ['.'] })`; asserts one window, no Node leak, `#root` actually renders content, both `window.electron`/`window.api` are exposed, and `app:getVersion` round-trips to a non-empty string. Also added a dedicated `tsconfig.e2e.json` (mirroring `tsconfig.web.json`'s pattern of including only `src/preload/*.d.ts`, not the `.ts` implementation, since a `.d.ts`/`.ts` pair in the same tsc program silently drops the `.d.ts` from compilation) so `e2e/**` is actually typechecked.
  - [x] Ran via the user (Electron GUI apps cannot launch from the agent's own sandboxed shell — it forces `ELECTRON_RUN_AS_NODE=1`); root-caused and fixed two real bugs surfaced only by running this test (see Completion Notes) before all 5 tests passed clean.
- [x] Task 6: Add the GitHub Actions CI workflow (AC: #5)
  - [x] `.github/workflows/ci.yml` on `push`/`pull_request`: checkout, setup-node, `npm ci`, lint, typecheck, `npm test`, `npm run test:e2e` under `xvfb-run --auto-servernum` (Ubuntu runners ship Xvfb preinstalled).
  - [x] Runner pinned to `ubuntu-24.04` (user-directed, not `ubuntu-latest`, for reproducibility) instead of the story's suggested `ubuntu-latest`.
  - [x] Node version bumped from the story's suggested LTS-at-authoring-time to **24** mid-implementation: GitHub Actions started force-running `actions/checkout@v4`/`actions/setup-node@v4` on Node 24 regardless of the `node-version` input, surfacing a deprecation warning; user chose to align both CI and local dev on Node 24 (confirmed Active LTS, supported through April 2028) rather than leave a mismatch. Added `"engines": { "node": ">=24" }` to `package.json` and bumped `@types/node` to `^24.x` to match; user upgraded local Node via nvm and re-verified the full suite green before this was applied.
  - [x] Confirmed live on GitHub (`https://github.com/JohanBZH/Sampler/actions`) by the user: first CI run passed after the scaffold push; a follow-up push for the Node 24 change was also verified.
- [x] Task 7: Final acceptance pass
  - [x] `npm run dev`, `npm test`, `npm run test:e2e`, `npm run lint`, `npm run typecheck` all re-run clean by the user after the Node 24 upgrade, and again locally by the dev agent (on its own Node 22 sandbox, engine-mismatch warning only, no failures) after every source change.
  - [x] All 5 ACs verified: #1 (dev launch, confirmed by user), #2 (e2e test + explicit webPreferences), #3 (e2e test + visible `Sampler v0.1.0` in dev mode), #4 (`npm test` 1/1, `npm run test:e2e` 5/5), #5 (live CI run green on GitHub, confirmed by user).
  - [x] File List and Change Log updated below.

## Dev Notes

- This is the first story in the project — there is no existing code to preserve or avoid breaking. Everything under `src/` is new.
- **Do not** scaffold a second, throwaway project directory and copy files in — run the scaffold command so it targets the repo root directly, and be careful it doesn't touch `.claude/`, `_bmad/`, `_bmad-output/`, `design-artifacts/`, `docs/`, or `.git/` (all pre-existing, `.gitignore`d except `_bmad-output/`, which IS committed and must not be deleted).
- AD-1 (spine): main process is OS-only; all native/OS access goes through `contextBridge` with `contextIsolation: true`, no `nodeIntegration`. This story's `app:getVersion` call is the first (trivial) instance of that pattern — every later story's `contextBridge` function (file dialogs in 1.5, preset read/write in 3.x) follows the same shape.
- AD-9 (spine): pads get a stable `PadId` type in `src/shared/types/` — not created in this story, but this story establishes the `src/shared/types/` directory and its first file (`ipc.ts`) as the pattern to follow.
- AD-11 / NFR6 (spine, amended): every story ships with automated test coverage, CI-enforced. This story is where that enforcement mechanism itself gets built — every subsequent story's Dev Notes should assume `npm test` / `npm run test:e2e` / CI already exist and simply add to them.
- Electron/Playwright version-compatibility note: the spine pins Electron 42.x. Electron+Playwright `_electron.launch()` has had version-sensitive breakage in the past (see Task 6) — if the exact pinned Electron version has issues, check for a newer patch release before working around it architecturally.

### Project Structure Notes

- Target source tree (from `ARCHITECTURE-SPINE.md` Structural Seed):
  ```text
  sampler/
    src/
      main/          # OS adapter (this story: app:getVersion handler)
      preload/       # contextBridge boundary contract (this story: AppApi)
      renderer/
        midi/          # (empty until Story 1.3)
        store/         # (empty until Story 1.3/1.4)
        audio/         # (empty until Story 1.7)
        ui/            # (empty until Story 1.4)
      shared/
        types/         # this story: ipc.ts. Later: PadId (1.3), Preset (3.1), ControllerProfile map, logical event types
  ```
- The `create-electron` react-ts template's default generated layout may use slightly different folder names (e.g. flat `src/main`, `src/preload`, `src/renderer` without deeper subfolders yet) — that's expected and correct at this story's scope; the `midi/`, `store/`, `audio/`, `ui/` subfolders under `src/renderer/` don't need to exist until the stories that populate them.
- No conflicts detected — this is a greenfield scaffold with no prior code to reconcile against.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.1: Project Scaffold]
- [Source: _bmad-output/planning-artifacts/epics.md#Additional Requirements] — starter template decision, corrected Vitest/Playwright note
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#AD-1] — process split, contextBridge, contextIsolation rule
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#AD-11] — testing/CI invariant
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#Stack] — Electron 42.x, TypeScript 5.x, React 19.x, Vitest 4.x, Playwright 1.6x, GitHub Actions
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#Structural Seed] — source tree
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/.memlog.md] — entry 47 (Vitest/Playwright not bundled by the official template; exact scaffold command)
- Web-verified 2026-07-02: scaffold command `npm create @quick-start/electron@latest <name> -- --template react-ts` (npm 7+ syntax); GitHub Actions `ubuntu-latest` runners have Xvfb preinstalled for headed/Electron testing.

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

- `e2e/app.spec.ts` diagnostic iterations (since removed from the shipped test, but the finding is load-bearing): a `page.on('console'/'pageerror'/'requestfailed')` capture, printed unconditionally in `afterAll`, was the tool that actually surfaced both root causes below — main-process `console.log`/event listeners (`preload-error`, `did-finish-load`, `did-fail-load`) never reached the user's terminal at all when launched via `_electron.launch()` in this Playwright/Electron version pairing, so that avenue was a dead end and is not present in the final code.
- Full debugging trail recorded in `_bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/.memlog.md` (entries 47-51).

### Completion Notes List

- **Real bug 1 — root-relative asset paths under `file://`:** Vite's default build emits `<script src="/assets/...">` (root-absolute). Over HTTP that's fine; loaded via `file://` (how every packaged Electron app loads its renderer), `/assets/...` resolves to the OS filesystem root, 404s, and React never mounts. Fixed with `base: './'` in `electron.vite.config.ts`'s `renderer` config. This would have broken the real packaged app for every user, not just the e2e test — caught only because Task 5 exercises the actual production build (`electron-vite build` + `_electron.launch()`), which `npm run dev`'s dev-server path never does.
- **Real bug 2 — sandboxed preload can't require npm packages:** Task 2's original wording asked for `sandbox: true`. Under `sandbox: true`, Electron's sandboxed preload `require()` can only resolve Electron/Node builtins, not arbitrary npm packages — and the template's preload does `require('@electron-toolkit/preload')`, a real npm dependency. This threw `module not found: @electron-toolkit/preload` inside the preload script (silently, from the agent's/main process's point of view — no error reached the terminal via any channel tried), which left `window.electron` unset, which crashed `Versions.tsx` reading `.process` on `undefined`, which is *also* why `#root` stayed empty — the same visible symptom as bug 1, which is why fixing only the asset-path bug didn't resolve the failure and cost an extra debugging round. Root-caused only once `page.on('console'/'pageerror')` output was captured and printed directly by the Playwright test process (the one channel that reliably reached the user's terminal). Fixed by setting `sandbox: false` explicitly, matching the template's original default and what AD-1 actually requires (AD-1 mandates `contextIsolation` + no `nodeIntegration`; it never mandated `sandbox: true`).
- **Environment constraint discovered:** the agent's own sandboxed shell forces `ELECTRON_RUN_AS_NODE=1`, so it cannot launch real Electron GUI processes (`npm run dev`, `npm run test:e2e`) at all — confirmed by `electron --version` printing the bundled Node version instead of the Electron version, and reverting to the correct Electron version only when that env var was unset. All GUI-launching verification in this story was run by the user on request; this is now a standing pattern (see [[feedback_cli_friction]] memory) rather than something to keep re-discovering.
- **Mid-story scope addition (user-directed, not a deviation from spec so much as a live correction):** GitHub Actions started force-running `actions/checkout@v4`/`actions/setup-node@v4` on Node 24 regardless of the workflow's own `node-version` input, emitting a deprecation warning on the very first real CI run. User chose to bump CI to Node 24 and then align local dev to match (installed via nvm) rather than leave version drift between CI and local — added as a same-story follow-up rather than deferred, since it was a direct, immediate consequence of the CI this story built.
- `npm audit`: 0 vulnerabilities throughout (checked after every dependency install).

### File List

**New:**
- `.editorconfig`, `.prettierignore`, `.prettierrc.yaml`, `.vscode/extensions.json`, `.vscode/launch.json`, `.vscode/settings.json`, `README.md` (scaffold defaults, unmodified)
- `.github/workflows/ci.yml`
- `build/entitlements.mac.plist`, `build/icon.icns`, `build/icon.ico`, `build/icon.png`, `resources/icon.png` (scaffold defaults, unmodified)
- `e2e/app.spec.ts`
- `electron-builder.yml` (scaffold default, unmodified)
- `electron.vite.config.ts` (modified: added `base: './'`)
- `eslint.config.mjs` (modified: added `.claude`/`_bmad`/`_bmad-output`/`design-artifacts`/`docs` to `ignores`)
- `package.json`, `package-lock.json`
- `playwright.config.ts`
- `src/main/index.ts` (modified: `app:getVersion` handler, explicit `sandbox: false`/`contextIsolation: true`/`nodeIntegration: false`)
- `src/preload/index.ts` (modified: `api.getVersion`), `src/preload/index.d.ts` (modified: `window.api: AppApi`)
- `src/renderer/index.html`, `src/renderer/src/main.tsx`, `src/renderer/src/env.d.ts`, `src/renderer/src/assets/*` (scaffold defaults, unmodified)
- `src/renderer/src/App.tsx` (modified: renders `Sampler v{appVersion}` via `window.api.getVersion()`), `src/renderer/src/components/Versions.tsx` (scaffold default, unmodified)
- `src/shared/types/ipc.ts`, `src/shared/types/ipc.test.ts`
- `tsconfig.json` (modified: added `tsconfig.e2e.json` reference), `tsconfig.node.json` (modified: added `src/shared/**/*` to include), `tsconfig.web.json` (scaffold default, unmodified), `tsconfig.e2e.json` (new)
- `vitest.config.ts`
- `.gitignore` (modified: merged scaffold's node/dist/out ignores with the pre-existing bmad-tooling ignores)

**Modified (planning artifacts, same story):**
- `_bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md` (Stack table corrected to actual scaffold-pinned versions; `ubuntu-24.04` noted)
- `_bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/.memlog.md` (entries 47-51)
- `_bmad-output/planning-artifacts/epics.md` (Story 1.1's Vitest/Playwright-bundling claim corrected)

## Change Log

- 2026-07-02/03: Story 1.1 implemented — Electron+Vite+React+TS scaffold, AD-1 process isolation, typed `contextBridge` round trip, Vitest + Playwright harnesses, GitHub Actions CI (`ubuntu-24.04`, Node 24). Two real bugs found and fixed via e2e testing (root-relative asset paths under `file://`; sandboxed preload can't require npm packages). CI bumped to Node 24 mid-story after GitHub Actions' runner deprecation warning; local dev aligned to match via `engines` + user's nvm upgrade. All 5 ACs verified; CI green on GitHub.
