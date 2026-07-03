---
epic_num: 1
story_num: 1
story_key: 1-1-project-scaffold
baseline_commit: 290bd51e8f801baef1f7c7d2736b07d5c2280db4
---

# Story 1.1: Project Scaffold

Status: ready-for-dev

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

- [ ] Task 1: Scaffold the Electron + Vite + React + TS project (AC: #1)
  - [ ] Run `npm create @quick-start/electron@latest . -- --template react-ts` at the repo root (or scaffold into a temp dir and merge if the tool refuses a non-empty target — this repo already has `.claude/`, `_bmad/`, `_bmad-output/`, `design-artifacts/`, `docs/`, `.git/`, `.gitignore` at root, all of which are gitignored except `_bmad-output/`; do not let the scaffold overwrite or delete any of them)
  - [ ] Install dependencies (`npm install`) and confirm `npm run dev` launches an Electron window showing the template's default renderer content
  - [ ] Confirm the generated layout already uses (or rename to match) the spine's source tree: `src/main/`, `src/preload/`, `src/renderer/`; create `src/shared/types/` (empty except for what Task 3 adds — do not pre-create `PadId`/`Preset` types here, those belong to Stories 1.3 and 3.1 per the "create entities only when needed" principle)
  - [ ] Update `package.json` `name`/`description`/`author` fields for this project; leave version at the template default
- [ ] Task 2: Verify the AD-1 process isolation boundary (AC: #2)
  - [ ] Confirm the `BrowserWindow` in `src/main/` is created with `webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }` (the template default should already match this — verify, don't assume)
  - [ ] Add a Playwright e2e assertion (see Task 5) that `typeof window.require === 'undefined'` and `typeof window.process === 'undefined'` in the renderer, proving no raw Node leak
- [ ] Task 3: Add a typed contextBridge round-trip API (AC: #3)
  - [ ] Define the shared IPC contract in `src/shared/types/ipc.ts` (e.g. `interface AppApi { getVersion(): Promise<string> }`) — this file is the seed of the `src/shared/types/` directory later stories (`PadId` in 1.3, `Preset` in 3.1) will add to
  - [ ] In `src/preload/index.ts`, use `contextBridge.exposeInMainWorld('api', { getVersion: () => ipcRenderer.invoke('app:getVersion') })`, typed against `AppApi`
  - [ ] In `src/main/index.ts`, add `ipcMain.handle('app:getVersion', () => app.getVersion())`
  - [ ] In the renderer, call `window.api.getVersion()` on mount and render the result (e.g. in a footer/status line) — this is the visible proof the round trip works
  - [ ] Declare the `window.api: AppApi` global type augmentation (e.g. `src/renderer/env.d.ts` or `src/preload/index.d.ts`) so renderer code gets type-checked access, not `any`
- [ ] Task 4: Add Vitest unit testing (AC: #4)
  - [ ] `npm install -D vitest` (add `@vitest/ui` too if convenient, not required)
  - [ ] Add a `vitest.config.ts` (or a `test` block in the existing Vite config) scoped to `src/`
  - [ ] Add `"test": "vitest run"` to `package.json` scripts
  - [ ] Write one trivial passing unit test (e.g. `src/shared/types/ipc.test.ts` asserting the `AppApi` shape via a type-only check, or a simple pure-function test if one exists by this point) — this only needs to prove the harness runs, not cover real logic yet
- [ ] Task 5: Add Playwright e2e testing for the Electron app (AC: #4)
  - [ ] `npm install -D @playwright/test playwright` (do not use `npm init playwright@latest`'s default browser-testing config — Electron apps are launched via Playwright's dedicated `_electron` API, not a browser context)
  - [ ] Add `playwright.config.ts` configured for a single Electron project (no `browserName`/`use.baseURL` browser setup needed)
  - [ ] Write `e2e/app.spec.ts` using `import { _electron as electron } from 'playwright'`: `electron.launch({ args: ['.'] })` (or the built main entry path), assert exactly one window opens, assert `window.require`/`window.process` are undefined (Task 2's isolation check), and assert `await page.evaluate(() => window.api.getVersion())` resolves to a non-empty string
  - [ ] Add `"test:e2e": "playwright test"` to `package.json` scripts
  - [ ] Run it locally and confirm it passes before moving to Task 6
- [ ] Task 6: Add the GitHub Actions CI workflow (AC: #5)
  - [ ] Create `.github/workflows/ci.yml` triggered on `push` and `pull_request`
  - [ ] Job steps: checkout, `actions/setup-node` (Node version matching the scaffold's `engines` field or LTS), `npm ci`, `npm run lint` (add an `eslint`/lint script if the template didn't already wire one — verify first), `npm run typecheck` (`tsc --noEmit`; add this script if missing), `npm test` (Vitest), `npm run test:e2e` (Playwright)
  - [ ] The e2e step must launch Electron under a virtual display on the `ubuntu-latest` runner — wrap it with `xvfb-run` (GitHub's `ubuntu-latest` runners have Xvfb preinstalled): `xvfb-run --auto-servernum npm run test:e2e`. If Electron still fails to launch under Playwright on this Electron/Playwright version pairing (a known, version-sensitive compatibility issue as of mid-2026 — check the actual error before assuming it's an xvfb problem), note the exact error in Dev Agent Record and try pinning to the latest patch of both `@playwright/test` and Electron before escalating
  - [ ] Verify the workflow fails when a step fails (e.g. temporarily break a test locally in a throwaway branch, or reason through the `run:` step semantics — GitHub Actions steps fail the job by default on non-zero exit) and passes when everything is green
  - [ ] Push the branch and confirm the workflow actually runs on GitHub (public repo: `https://github.com/JohanBZH/Sampler`) — do not just trust the YAML syntax
- [ ] Task 7: Final acceptance pass
  - [ ] Re-run `npm run dev`, `npm test`, `npm run test:e2e`, `npm run lint`, `npm run typecheck` locally end-to-end with zero failures
  - [ ] Confirm every AC (1-5) has a corresponding passing check (manual for #1/#2, automated test for #3/#4, live CI run for #5)
  - [ ] Update File List and Change Log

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

{{agent_model_name_version}}

### Debug Log References

### Completion Notes List

### File List
