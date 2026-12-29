import { describe, expect, it, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  readPlaylist,
  writePlaylist,
  listPlaylists,
  deletePlaylist,
  renamePlaylist,
  setPlaylistTrackNote,
  setPlaylistTrackPlayed,
  clearPlaylistPlayed
} from './playlistStore'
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

const withIds: Playlist = {
  tracks: ['a', 'b', 'c', 'd'].map((id) => ({ id, filePath: `/music/${id}.mp3` }))
}

describe('playlistStore', () => {
  it('round-trips a playlist through writePlaylist then readPlaylist', async () => {
    const dir = await makeTempPlaylistsDir()

    await writePlaylist(dir, 'my-list', samplePlaylist)
    const loaded = await readPlaylist(dir, 'my-list')

    expect(loaded?.tracks).toMatchObject(samplePlaylist.tracks)
  })

  it('gives every track an id on write, and the same ids on every later read', async () => {
    const dir = await makeTempPlaylistsDir()

    await writePlaylist(dir, 'my-list', samplePlaylist)
    const first = await readPlaylist(dir, 'my-list')
    const second = await readPlaylist(dir, 'my-list')

    expect(first!.tracks.every((track) => typeof track.id === 'string')).toBe(true)
    expect(second).toEqual(first)
  })

  // A file saved before ids existed. Two decks loading it must end up with the same ids, so
  // the ids are written back the first time the file is read.
  it('assigns ids to a file saved without them and persists them on first read', async () => {
    const dir = await makeTempPlaylistsDir()
    await fs.writeFile(join(dir, 'legacy.json'), JSON.stringify(samplePlaylist), 'utf-8')

    const deckA = await readPlaylist(dir, 'legacy')
    const deckB = await readPlaylist(dir, 'legacy')
    const onDisk = JSON.parse(await fs.readFile(join(dir, 'legacy.json'), 'utf-8')) as Playlist

    expect(deckB).toEqual(deckA)
    expect(onDisk).toEqual(deckA)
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

  it('listPlaylists reflects what has been written, sorted, without the .json extension', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'beta', samplePlaylist)
    await writePlaylist(dir, 'alpha', samplePlaylist)

    expect(await listPlaylists(dir)).toEqual(['alpha', 'beta'])
  })

  it('writePlaylist overwrites an existing playlist with the same name', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'my-list', samplePlaylist)

    const changed: Playlist = {
      tracks: [{ filePath: '/music/other.mp3' }]
    }
    await writePlaylist(dir, 'my-list', changed)

    const loaded = await readPlaylist(dir, 'my-list')
    expect(loaded?.tracks).toMatchObject([{ filePath: '/music/other.mp3' }])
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

describe('playlistStore names', () => {
  // Regression: "AC/DC night" was joined into a path with a directory that does not exist,
  // and "../escaped" was written next to the playlists directory instead of inside it.
  it('refuses a name with a path separator, with a message for the user, and writes nothing', async () => {
    const root = await makeTempPlaylistsDir()
    const dir = join(root, 'playlists')

    await expect(writePlaylist(dir, 'AC/DC night', samplePlaylist)).rejects.toThrow(
      /cannot contain/i
    )
    await expect(writePlaylist(dir, '../escaped', samplePlaylist)).rejects.toThrow(
      /cannot contain/i
    )

    expect(await fs.readdir(root)).toEqual([])
  })

  it('refuses to read, delete or patch through a name that leaves the directory', async () => {
    const root = await makeTempPlaylistsDir()
    const dir = join(root, 'playlists')
    await fs.writeFile(join(root, 'outside.json'), JSON.stringify(samplePlaylist), 'utf-8')

    await expect(readPlaylist(dir, '../outside')).rejects.toThrow(/invalid/i)
    await expect(deletePlaylist(dir, '../outside')).rejects.toThrow(/invalid/i)
    await expect(setPlaylistTrackNote(dir, '../outside', 'x', 'y')).rejects.toThrow(/invalid/i)

    expect(await fs.readdir(root)).toEqual(['outside.json'])
  })

  it('still reads and deletes a file whose name an older version allowed', async () => {
    const dir = await makeTempPlaylistsDir()
    await fs.writeFile(join(dir, 'Soirée: été.json'), JSON.stringify(samplePlaylist), 'utf-8')

    expect((await readPlaylist(dir, 'Soirée: été'))?.tracks).toHaveLength(2)
    await deletePlaylist(dir, 'Soirée: été')
    expect(await listPlaylists(dir)).toEqual([])
  })
})

describe('playlistStore damaged files', () => {
  it('reports a truncated file by name instead of a JSON syntax error', async () => {
    const dir = await makeTempPlaylistsDir()
    await fs.writeFile(join(dir, 'saturday.json'), '', 'utf-8')

    await expect(readPlaylist(dir, 'saturday')).rejects.toThrow(
      'The playlist "saturday" is damaged and cannot be read.'
    )
  })

  it('reports valid JSON that is not a playlist the same way', async () => {
    const dir = await makeTempPlaylistsDir()
    await fs.writeFile(join(dir, 'odd.json'), 'null', 'utf-8')

    await expect(readPlaylist(dir, 'odd')).rejects.toThrow(/damaged/)
  })

  it('a damaged file does not prevent the others from being listed or read', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'good', samplePlaylist)
    await fs.writeFile(join(dir, 'bad.json'), '{', 'utf-8')

    expect(await listPlaylists(dir)).toEqual(['bad', 'good'])
    expect((await readPlaylist(dir, 'good'))?.tracks).toHaveLength(2)
  })
})

describe('playlistStore rename', () => {
  it('moves the playlist to the new name', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'old', withIds)

    await renamePlaylist(dir, 'old', 'new')

    expect(await listPlaylists(dir)).toEqual(['new'])
    expect(await readPlaylist(dir, 'new')).toEqual(withIds)
  })

  // Regression: rename used to be "write the new name, delete the old one" with no check, so
  // renaming onto an existing playlist silently replaced it.
  it('refuses to replace an existing playlist unless told to', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'mine', withIds)
    await writePlaylist(dir, 'precious', samplePlaylist)

    await expect(renamePlaylist(dir, 'mine', 'precious')).rejects.toThrow(
      'A playlist named "precious" already exists.'
    )
    expect((await readPlaylist(dir, 'precious'))?.tracks).toHaveLength(2)
    expect(await listPlaylists(dir)).toEqual(['mine', 'precious'])

    await renamePlaylist(dir, 'mine', 'precious', true)
    expect(await listPlaylists(dir)).toEqual(['precious'])
    expect(await readPlaylist(dir, 'precious')).toEqual(withIds)
  })

  it('refuses an invalid new name and a source that no longer exists', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'old', withIds)

    await expect(renamePlaylist(dir, 'old', 'a/b')).rejects.toThrow(/cannot contain/i)
    await expect(renamePlaylist(dir, 'gone', 'new')).rejects.toThrow(/no longer exists/)
    expect(await listPlaylists(dir)).toEqual(['old'])
  })
})

describe('playlistStore note patch', () => {
  it('setPlaylistTrackNote changes one note and nothing else', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'set', withIds)

    await setPlaylistTrackNote(dir, 'set', 'b', 'after the speech')

    expect((await readPlaylist(dir, 'set'))!.tracks).toEqual([
      { id: 'a', filePath: '/music/a.mp3' },
      { id: 'b', filePath: '/music/b.mp3', note: 'after the speech' },
      { id: 'c', filePath: '/music/c.mp3' },
      { id: 'd', filePath: '/music/d.mp3' }
    ])
  })

  // Regression: a playlist deleted (or renamed) while still loaded in a deck was re-created
  // by that deck's next save of its notes.
  it('a patch never creates a playlist that is not saved', async () => {
    const dir = await makeTempPlaylistsDir()

    await setPlaylistTrackNote(dir, 'deleted', 'a', 'note')

    expect(await listPlaylists(dir)).toEqual([])
  })

  it('a note for a track that is not in the saved playlist is ignored', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'set', withIds)

    await setPlaylistTrackNote(dir, 'set', 'added-not-saved', 'note')

    expect(await readPlaylist(dir, 'set')).toEqual(withIds)
  })

  // Regression: with the same playlist on both decks, each deck wrote its whole copy of the
  // list. Typing a note on one deck and closing the app corrupted the file in 44 runs of 50,
  // and where it did not, the other deck's stale copy could erase the note.
  it('patches from two decks issued at the same moment all land, in a valid file', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'duo', withIds)

    for (let round = 0; round < 20; round++) {
      await Promise.all([
        setPlaylistTrackNote(dir, 'duo', 'a', `deck A note ${round}`),
        setPlaylistTrackNote(dir, 'duo', 'c', `deck B note with a much longer text ${round}`)
      ])

      const tracks = (await readPlaylist(dir, 'duo'))!.tracks
      expect(tracks.find((track) => track.id === 'a')?.note).toBe(`deck A note ${round}`)
      expect(tracks.find((track) => track.id === 'c')?.note).toBe(
        `deck B note with a much longer text ${round}`
      )
      // Nothing but the two notes changed: same tracks, same order.
      expect(tracks.map((track) => track.id).join('')).toBe('abcd')
    }
  })
})

describe('playlistStore played marks', () => {
  it('setPlaylistTrackPlayed ticks one entry and nothing else, then unticks it', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'set', withIds)

    await setPlaylistTrackPlayed(dir, 'set', 'b', true)
    expect((await readPlaylist(dir, 'set'))!.tracks).toEqual([
      { id: 'a', filePath: '/music/a.mp3' },
      { id: 'b', filePath: '/music/b.mp3', played: true },
      { id: 'c', filePath: '/music/c.mp3' },
      { id: 'd', filePath: '/music/d.mp3' }
    ])

    await setPlaylistTrackPlayed(dir, 'set', 'b', false)
    expect(await readPlaylist(dir, 'set')).toEqual(withIds)
  })

  it('a tick and a note sent together both land, whatever the order', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'set', withIds)

    await Promise.all([
      setPlaylistTrackPlayed(dir, 'set', 'a', true),
      setPlaylistTrackNote(dir, 'set', 'a', 'opener'),
      setPlaylistTrackPlayed(dir, 'set', 'c', true)
    ])

    expect((await readPlaylist(dir, 'set'))!.tracks).toEqual([
      { id: 'a', filePath: '/music/a.mp3', note: 'opener', played: true },
      { id: 'b', filePath: '/music/b.mp3' },
      { id: 'c', filePath: '/music/c.mp3', played: true },
      { id: 'd', filePath: '/music/d.mp3' }
    ])
  })

  it('clearPlaylistPlayed unticks everything and keeps the notes', async () => {
    const dir = await makeTempPlaylistsDir()
    await writePlaylist(dir, 'set', withIds)
    await setPlaylistTrackNote(dir, 'set', 'a', 'opener')
    await setPlaylistTrackPlayed(dir, 'set', 'a', true)
    await setPlaylistTrackPlayed(dir, 'set', 'd', true)

    await clearPlaylistPlayed(dir, 'set')

    expect((await readPlaylist(dir, 'set'))!.tracks).toEqual([
      { id: 'a', filePath: '/music/a.mp3', note: 'opener' },
      { id: 'b', filePath: '/music/b.mp3' },
      { id: 'c', filePath: '/music/c.mp3' },
      { id: 'd', filePath: '/music/d.mp3' }
    ])
  })

  it('never creates a playlist that is not saved, and ignores an entry that is not in it', async () => {
    const dir = await makeTempPlaylistsDir()
    await setPlaylistTrackPlayed(dir, 'deleted', 'a', true)
    await clearPlaylistPlayed(dir, 'deleted')
    expect(await listPlaylists(dir)).toEqual([])

    await writePlaylist(dir, 'set', withIds)
    await setPlaylistTrackPlayed(dir, 'set', 'added-not-saved', true)
    expect(await readPlaylist(dir, 'set')).toEqual(withIds)
  })
})
