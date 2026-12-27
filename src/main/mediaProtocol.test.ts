import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mediaUrlForPath } from '../shared/mediaUrl'
import { handleMediaRequest, parseRange } from './mediaProtocol'

// 1000 bytes whose value says where they are in the file, so a body can be checked against
// the range that was asked for.
const SIZE = 1000
const content = Buffer.from(Array.from({ length: SIZE }, (_, index) => index % 251))

let dir = ''
const at = (name: string): string => join(dir, name)

const ask = (filePath: string, init: RequestInit = {}): Promise<Response> =>
  handleMediaRequest(new Request(mediaUrlForPath(filePath), init))

const askRange = (filePath: string, range: string): Promise<Response> =>
  ask(filePath, { headers: { Range: range } })

const bodyOf = async (response: Response): Promise<Buffer> =>
  Buffer.from(await response.arrayBuffer())

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'bbf-media-'))
  await writeFile(at('track.wav'), content)
  await writeFile(at('song.mp3'), content)
  await writeFile(at('empty.flac'), '')
  await writeFile(at('notes.txt'), 'not audio')
  await writeFile(at('odd #1 100% a+b & c?é.ogg'), content)
  await mkdir(at('folder.wav'))
})

afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('parseRange', () => {
  it.each([
    ['bytes=0-', { start: 0, end: 999 }],
    ['bytes=100-199', { start: 100, end: 199 }],
    ['bytes=999-', { start: 999, end: 999 }],
    ['bytes=0-0', { start: 0, end: 0 }],
    // An end past the last byte is cut to the last byte.
    ['bytes=900-5000', { start: 900, end: 999 }],
    // A suffix: the last N bytes.
    ['bytes=-100', { start: 900, end: 999 }],
    ['bytes=-5000', { start: 0, end: 999 }],
    ['  bytes=10-19  ', { start: 10, end: 19 }]
  ])('%s of a 1000-byte file', (header, range) => {
    expect(parseRange(header, SIZE)).toEqual(range)
  })

  it.each(['bytes=1000-', 'bytes=1000-1100', 'bytes=5000-', 'bytes=-0'])(
    '%s cannot be satisfied',
    (header) => {
      expect(parseRange(header, SIZE)).toBe('unsatisfiable')
    }
  )

  it.each([
    null,
    '',
    'bytes=-',
    'bytes=abc-',
    'bytes=10',
    'bytes=200-100',
    'bytes=0-10, 20-30',
    'items=0-10',
    'bytes=1.5-3'
  ])('%s is ignored: the whole file is served', (header) => {
    expect(parseRange(header, SIZE)).toBeNull()
  })

  it('no range of an empty file can be satisfied', () => {
    expect(parseRange('bytes=0-', 0)).toBe('unsatisfiable')
    expect(parseRange('bytes=-10', 0)).toBe('unsatisfiable')
  })
})

describe('handleMediaRequest', () => {
  it('without a Range, answers 200 with the whole file and says ranges are accepted', async () => {
    const response = await ask(at('track.wav'))

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('audio/wav')
    expect(response.headers.get('content-length')).toBe('1000')
    expect(response.headers.get('accept-ranges')).toBe('bytes')
    expect(response.headers.get('content-range')).toBeNull()
    expect((await bodyOf(response)).equals(content)).toBe(true)
  })

  it('with a Range, answers 206 with exactly those bytes and says which they are', async () => {
    const response = await askRange(at('track.wav'), 'bytes=100-199')

    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 100-199/1000')
    expect(response.headers.get('content-length')).toBe('100')
    expect((await bodyOf(response)).equals(content.subarray(100, 200))).toBe(true)
  })

  // What the element sends first, and after every seek: "from here to the end".
  it('an open-ended Range runs to the end of the file', async () => {
    const response = await askRange(at('track.wav'), 'bytes=900-')

    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 900-999/1000')
    expect((await bodyOf(response)).equals(content.subarray(900))).toBe(true)
  })

  it('a Range from the first byte is still a partial answer', async () => {
    const response = await askRange(at('track.wav'), 'bytes=0-')

    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 0-999/1000')
    expect((await bodyOf(response)).equals(content)).toBe(true)
  })

  it('a Range past the end is answered 416 with the size of the file', async () => {
    const response = await askRange(at('track.wav'), 'bytes=1000-')

    expect(response.status).toBe(416)
    expect(response.headers.get('content-range')).toBe('bytes */1000')
    expect((await bodyOf(response)).length).toBe(0)
  })

  it('HEAD answers like GET, without the content', async () => {
    const response = await ask(at('track.wav'), { method: 'HEAD' })

    expect(response.status).toBe(200)
    expect(response.headers.get('content-length')).toBe('1000')
    expect(response.headers.get('content-type')).toBe('audio/wav')
    expect((await bodyOf(response)).length).toBe(0)
  })

  it('the type follows the extension', async () => {
    expect((await ask(at('song.mp3'), { method: 'HEAD' })).headers.get('content-type')).toBe(
      'audio/mpeg'
    )
  })

  it('a file name full of characters that mean something in a URL is served', async () => {
    const response = await askRange(at('odd #1 100% a+b & c?é.ogg'), 'bytes=10-19')

    expect(response.status).toBe(206)
    expect((await bodyOf(response)).equals(content.subarray(10, 20))).toBe(true)
  })

  it('an empty file is answered, with nothing', async () => {
    const response = await ask(at('empty.flac'))

    expect(response.status).toBe(200)
    expect(response.headers.get('content-length')).toBe('0')
    expect((await bodyOf(response)).length).toBe(0)
  })

  describe('a file it cannot serve gets a status that says why', () => {
    it('404 for a file that does not exist', async () => {
      expect((await ask(at('gone.mp3'))).status).toBe(404)
      expect((await ask(at('gone.mp3'), { method: 'HEAD' })).status).toBe(404)
    })

    it('404 when a folder of the path does not exist, or is a file', async () => {
      expect((await ask(at('no-such-folder/song.mp3'))).status).toBe(404)
      expect((await ask(at('track.wav/song.mp3'))).status).toBe(404)
    })

    it('404 for a folder, even one named like an audio file', async () => {
      expect((await ask(at('folder.wav'))).status).toBe(404)
    })

    it('serves the pictures and videos of the audience screen, with their own type', async () => {
      await writeFile(at('taverne.png'), content)
      await writeFile(at('feu.webm'), content)
      const picture = await ask(at('taverne.png'))
      expect(picture.status).toBe(200)
      expect(picture.headers.get('content-type')).toBe('image/png')
      expect(await bodyOf(picture)).toEqual(content)
      // A video is read like a track: a piece at a time.
      const video = await askRange(at('feu.webm'), 'bytes=10-19')
      expect(video.status).toBe(206)
      expect(video.headers.get('content-type')).toBe('video/webm')
      expect(await bodyOf(video)).toEqual(content.subarray(10, 20))
    })

    it('415 for anything the app neither plays nor shows, whether it exists or not', async () => {
      expect((await ask(at('notes.txt'))).status).toBe(415)
      expect((await ask('/etc/passwd')).status).toBe(415)
      expect((await ask(at('gone.txt'))).status).toBe(415)
    })

    // root reads files whatever their permissions, so the case cannot be set up as root.
    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
      '403 for a file the app is not allowed to read',
      async () => {
        await writeFile(at('locked.mp3'), content)
        await chmod(at('locked.mp3'), 0o000)

        expect((await ask(at('locked.mp3'))).status).toBe(403)
        expect((await ask(at('locked.mp3'), { method: 'HEAD' })).status).toBe(403)
      }
    )

    it('400 for a URL that names no file', async () => {
      expect((await handleMediaRequest(new Request('bbf-media://track/'))).status).toBe(400)
    })

    it('405 for anything but reading', async () => {
      const response = await ask(at('track.wav'), { method: 'DELETE' })

      expect(response.status).toBe(405)
      expect(response.headers.get('allow')).toBe('GET, HEAD')
    })
  })

  // Without this header on an answer, the page cannot use it: a deck would play silence, and
  // a failure would have no readable status.
  it('every answer allows the page to read it, errors included', async () => {
    const answers = await Promise.all([
      ask(at('track.wav'), { method: 'HEAD' }),
      askRange(at('track.wav'), 'bytes=0-9'),
      askRange(at('track.wav'), 'bytes=5000-'),
      ask(at('gone.mp3')),
      ask(at('notes.txt')),
      ask(at('folder.wav')),
      ask(at('track.wav'), { method: 'POST' }),
      handleMediaRequest(new Request('bbf-media://track/'))
    ])

    for (const response of answers) {
      expect(response.headers.get('access-control-allow-origin')).toBe('*')
      await response.body?.cancel()
    }
    expect(answers.map((response) => response.status)).toEqual([
      200, 206, 416, 404, 415, 404, 405, 400
    ])
  })

  // Every request opens the file. One that is left open is a file descriptor lost until the
  // app quits, and a long evening of seeking would run out of them.
  it.skipIf(process.platform !== 'linux')(
    'leaves no file open, whichever way a request ends',
    async () => {
      const openFiles = async (): Promise<number> => (await readdir('/proc/self/fd')).length
      const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50))
      const before = await openFiles()

      for (let round = 0; round < 30; round++) {
        await ask(at('track.wav'), { method: 'HEAD' })
        await askRange(at('track.wav'), 'bytes=5000-')
        await ask(at('folder.wav'))
        await ask(at('empty.flac'))
        // Read to the end.
        await bodyOf(await askRange(at('track.wav'), 'bytes=0-'))
        // Abandoned before anything was read, as the element does when the operator seeks.
        await (await askRange(at('track.wav'), 'bytes=500-')).body?.cancel()
        // Abandoned half-way.
        const reader = (await ask(at('track.wav'))).body!.getReader()
        await reader.read()
        await reader.cancel()
      }
      await settle()

      expect(await openFiles()).toBe(before)
    }
  )
})
