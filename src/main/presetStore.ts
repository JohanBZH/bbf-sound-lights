import { promises as fs } from 'fs'
import { join } from 'path'
import type { Preset } from '../shared/types/preset'

// AD-6: presets are JSON files under app.getPath('userData')/presets/*.json, read/written
// only by the main process. These functions are directory-parameterized (not hardcoded to
// app.getPath) specifically so they're unit-testable against a real temp directory without
// a running Electron app -- the ipcMain.handle registration in index.ts is the only place
// that supplies the real userData-based path.

function presetFilePath(presetsDir: string, name: string): string {
  return join(presetsDir, `${name}.json`)
}

export async function writePreset(presetsDir: string, name: string, preset: Preset): Promise<void> {
  await fs.mkdir(presetsDir, { recursive: true })
  await fs.writeFile(presetFilePath(presetsDir, name), JSON.stringify(preset, null, 2), 'utf-8')
}

export async function readPreset(presetsDir: string, name: string): Promise<Preset | null> {
  try {
    const raw = await fs.readFile(presetFilePath(presetsDir, name), 'utf-8')
    return JSON.parse(raw) as Preset
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null
    }
    throw error
  }
}

export async function deletePreset(presetsDir: string, name: string): Promise<void> {
  try {
    await fs.unlink(presetFilePath(presetsDir, name))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return
    }
    throw error
  }
}

export async function listPresets(presetsDir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(presetsDir, { withFileTypes: true })
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name.slice(0, -'.json'.length))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw error
  }
}
