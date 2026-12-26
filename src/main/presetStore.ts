import type { Preset } from '../shared/types/preset'
import { normalizePreset } from '../shared/presetFormat'
import { createNamedJsonStore } from './namedJsonStore'

// Presets are JSON files under userData/presets/. See namedJsonStore.ts for what every
// operation guarantees (safe names, atomic writes, one operation at a time per file).

const store = createNamedJsonStore<Preset>({
  kind: 'preset',
  // A preset is completed in memory on every read (missing pads and mixer fields get their
  // defaults), but the file is left as it was: nothing needs the gaps filled on disk.
  normalize: (raw) => ({ value: normalizePreset(raw), migrated: false })
})

export const writePreset = store.write
/** Always a complete preset: see normalizePreset for how gaps in an old file are filled. */
export const readPreset = store.read
export const deletePreset = store.remove
export const listPresets = store.list
export const renamePreset = store.rename
