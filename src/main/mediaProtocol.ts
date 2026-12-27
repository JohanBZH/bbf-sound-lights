import { promises as fs } from 'fs'
import type { FileHandle } from 'fs/promises'
import { Readable } from 'stream'
import { audioMimeType } from '../shared/audioFormats'
import { visualMimeType } from '../shared/visualFormats'
import { filePathFromMediaUrl } from '../shared/mediaUrl'

// How a deck's <audio> element gets a track's bytes, and the audience screen its ambient
// background (a picture, or a video that loops). The explanation below speaks of a track; a
// video is fetched the same way, a picture in one go.
//
// The element is given a URL in the app's own scheme (src/shared/mediaUrl.ts) and fetches it
// the way a browser fetches any media file: not the whole thing, but the bytes it needs next,
// with an HTTP Range request ("Range: bytes=1000000-"). This module is the server side of
// that exchange. It is what makes memory and start-up time independent of a track's length:
// the element reads a few megabytes ahead of the playhead and no more, and a seek is one more
// request starting at another offset. Measured on Electron 39 with a 3-hour, 412 MB file:
// ready to play in 0.09 s with about 35 MB of memory added, against 2.8 s and 2.9 GB when
// the whole file was read and handed over as a Blob.
//
// The answers use HTTP's own vocabulary, because that is what the element speaks:
//
//   206 Partial Content, Content-Range: bytes 1000-1999/52920044    the bytes asked for
//   200 OK                                                          the whole file
//   416 Range Not Satisfiable                                       the range starts past the end
//   404, 403, 415                                                   no such file, not readable,
//                                                                   not a format the app opens
//
// The element tells the page nothing about why a file failed. The page asks again with a HEAD
// request ("answer as you would, without the content") and reads the status: see
// trackPlayer.ts.
//
// Why not net.fetch('file://...'), which Electron's documentation suggests for serving local
// files: on Electron 39.8.10 it returns the bytes of the range asked for but answers 200 with
// no Content-Range, so an element cannot tell which part of the file it received.

/** First and last byte of a range, both included, as HTTP counts them. */
export interface ByteRange {
  start: number
  end: number
}

/**
 * Reads a Range header against a file of `size` bytes.
 *
 * - a range: serve those bytes (206)
 * - null: no usable range, serve the whole file (200). A server is allowed to ignore a Range
 *   header it does not handle: another unit, several ranges at once, or a malformed one.
 * - 'unsatisfiable': it starts at or past the end of the file (416)
 */
export function parseRange(
  header: string | null,
  size: number
): ByteRange | null | 'unsatisfiable' {
  if (header === null) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return null
  const [, first, last] = match
  if (first === '' && last === '') return null

  if (first === '') {
    // "bytes=-500": the last 500 bytes.
    const length = Number(last)
    if (length === 0 || size === 0) return 'unsatisfiable'
    return { start: Math.max(0, size - length), end: size - 1 }
  }

  const start = Number(first)
  if (start >= size) return 'unsatisfiable'
  // "bytes=1000-": from there to the end. An end past the last byte means the last byte.
  const end = last === '' ? size - 1 : Math.min(Number(last), size - 1)
  if (end < start) return null
  return { start, end }
}

function respond(
  status: number,
  headers: Record<string, string> = {},
  body: BodyInit | null = null
): Response {
  return new Response(body, {
    status,
    headers: {
      // On every answer, errors included. A deck's element feeds the Web Audio mixer, and
      // Chromium only lets a media element's sound into Web Audio when the file was fetched
      // with CORS and the answer allows the page's origin. Without this header nothing
      // fails: the track "plays" and the deck is silent. On an error answer it is what lets
      // the page read the status at all.
      'Access-Control-Allow-Origin': '*',
      ...headers
    }
  })
}

function statusForOpenError(error: unknown): number {
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR') return 404
  if (code === 'EACCES' || code === 'EPERM') return 403
  return 500
}

export async function handleMediaRequest(request: Request): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return respond(405, { Allow: 'GET, HEAD' })
  }
  const filePath = filePathFromMediaUrl(request.url)
  if (filePath === null) return respond(400)
  // Only what the app plays and shows, by its extension: this is not a way to read any file
  // on the machine.
  const contentType = audioMimeType(filePath) ?? visualMimeType(filePath)
  if (contentType === null) return respond(415)

  // Open first, then ask the open file for its size. The size and the bytes are then those of
  // one and the same file, and a file that cannot be read is found out here, while it can
  // still be answered with a status, and not in the middle of the body.
  let file: FileHandle
  try {
    file = await fs.open(filePath, 'r')
  } catch (error) {
    return respond(statusForOpenError(error))
  }

  let handedToStream = false
  try {
    const stats = await file.stat()
    if (!stats.isFile()) return respond(404)

    const range = parseRange(request.headers.get('range'), stats.size)
    if (range === 'unsatisfiable') {
      return respond(416, { 'Content-Range': `bytes */${stats.size}` })
    }
    const { start, end } = range ?? { start: 0, end: stats.size - 1 }
    const length = end - start + 1
    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'Content-Length': String(length),
      // Tells the element it may ask for ranges, which is what lets it seek.
      'Accept-Ranges': 'bytes'
    }
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${stats.size}`
    const status = range ? 206 : 200
    if (request.method === 'HEAD' || length === 0) return respond(status, headers)

    // The stream reads the file as the element consumes it, not ahead of it. From here on it
    // owns the open file and closes it when it ends, fails, or is abandoned: the element
    // drops the request in progress at every seek.
    const stream = file.createReadStream({ start, end })
    handedToStream = true
    return respond(status, headers, Readable.toWeb(stream) as BodyInit)
  } catch {
    return respond(500)
  } finally {
    if (!handedToStream) await file.close()
  }
}
