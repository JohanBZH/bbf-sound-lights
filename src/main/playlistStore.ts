import { promises as fs } from 'fs'
import { join } from 'path'
import type { Playlist } from '../shared/types/playlist'

// AD-6: playlists are JSON files under app.getPath('userData')/playlists/*.json, read/written
// only by the main process. These functions are directory-parameterized (not hardcoded to
// app.getPath) specifically so they're unit-testable against a real temp directory without
// a running Electron app -- the ipcMain.handle registration in index.ts is the only place
// that supplies the real userData-based path.

function playlistFilePath(playlistsDir: string, name: string): string {
  return join(playlistsDir, `${name}.json`)
}

export async function writePlaylist(
  playlistsDir: string,
  name: string,
  playlist: Playlist
): Promise<void> {
  await fs.mkdir(playlistsDir, { recursive: true })
  await fs.writeFile(
    playlistFilePath(playlistsDir, name),
    JSON.stringify(playlist, null, 2),
    'utf-8'
  )
}

export async function readPlaylist(playlistsDir: string, name: string): Promise<Playlist | null> {
  try {
    const raw = await fs.readFile(playlistFilePath(playlistsDir, name), 'utf-8')
    return JSON.parse(raw) as Playlist
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null
    }
    throw error
  }
}

export async function deletePlaylist(playlistsDir: string, name: string): Promise<void> {
  try {
    await fs.unlink(playlistFilePath(playlistsDir, name))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return
    }
    throw error
  }
}

export async function listPlaylists(playlistsDir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(playlistsDir, { withFileTypes: true })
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
