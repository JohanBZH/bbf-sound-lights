import { describe, expect, it, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { readPlaylist, writePlaylist, listPlaylists, deletePlaylist } from './playlistStore'
import type { Playlist } from '../shared/types/playlist'

const tempDirs: string[] = []

async function makeTempPlaylistsDir(): Promise<string> {
  const dir = await fs.mkdtemp(join(tmpdir(), 'sampler-playlists-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

const samplePlaylist: Playlist = {
  tracks: [{ filePath: '/music/track1.mp3' }, { filePath: '/music/track2.mp3' }]
}

describe('playlistStore', () => {
  it('round-trips a playlist through writePlaylist then readPlaylist', async () => {
    const dir = await makeTempPlaylistsDir()

    await writePlaylist(dir, 'my-list', samplePlaylist)
    const loaded = await readPlaylist(dir, 'my-list')

    expect(loaded).toEqual(samplePlaylist)
  })

  it('readPlaylist returns null for a name that was never written', async () => {
    const dir = await makeTempPlaylistsDir()

    const loaded = await readPlaylist(dir, 'does-not-exist')

    expect(loaded).toBeNull()
  })

  it('readPlaylist returns null when the playlists directory does not exist yet', async () => {
    const loaded = await readPlaylist(join(tmpdir(), 'sampler-playlists-never-created'), 'anything')

    expect(loaded).toBeNull()
  })

  it('listPlaylists returns an empty array when the directory does not exist yet', async () => {
    const names = await listPlaylists(join(tmpdir(), 'sampler-playlists-never-created'))

    expect(names).toEqual([])
  })

  it('listPlaylists reflects what has been written, as names without the .json extension', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'alpha', samplePlaylist)
    await writePlaylist(dir, 'beta', samplePlaylist)

    const names = await listPlaylists(dir)

    expect(names.sort()).toEqual(['alpha', 'beta'])
  })

  it('writePlaylist overwrites an existing playlist with the same name', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'my-list', samplePlaylist)

    const changed: Playlist = {
      tracks: [{ filePath: '/music/other.mp3' }]
    }
    await writePlaylist(dir, 'my-list', changed)

    const loaded = await readPlaylist(dir, 'my-list')
    expect(loaded?.tracks).toEqual([{ filePath: '/music/other.mp3' }])
  })

  it('deletePlaylist removes an existing playlist so it no longer appears in listPlaylists', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'alpha', samplePlaylist)
    await writePlaylist(dir, 'beta', samplePlaylist)

    await deletePlaylist(dir, 'alpha')

    expect(await listPlaylists(dir)).toEqual(['beta'])
    expect(await readPlaylist(dir, 'alpha')).toBeNull()
  })

  it('deletePlaylist does not throw for a name that was never written', async () => {
    const dir = await makeTempPlaylistsDir()

    await expect(deletePlaylist(dir, 'does-not-exist')).resolves.toBeUndefined()
  })

  it('deletePlaylist does not throw when the playlists directory does not exist yet', async () => {
    await expect(
      deletePlaylist(join(tmpdir(), 'sampler-playlists-never-created'), 'anything')
    ).resolves.toBeUndefined()
  })
})
