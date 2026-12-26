// A deck plays a track by giving its <audio> element a URL in the app's own scheme. The
// element then fetches the file itself, a piece at a time, and the main process answers
// (src/main/mediaProtocol.ts). This module is the address format, shared by the side that
// writes the URL and the side that reads it.
//
// The file path travels as a query parameter and not as the URL's own path. A URL path is
// interpreted on the way: "#" starts a fragment, "?" a query, ".." is resolved, and a Windows
// path has a drive letter and backslashes. A query value written with encodeURIComponent is
// opaque: what comes out is exactly what went in, whatever the file is called.
export const MEDIA_SCHEME = 'bbf-media'

// A URL of this shape needs something where a host name goes. It carries no information.
const MEDIA_HOST = 'track'
const PATH_PARAMETER = 'path'

export function mediaUrlForPath(filePath: string): string {
  return `${MEDIA_SCHEME}://${MEDIA_HOST}/?${PATH_PARAMETER}=${encodeURIComponent(filePath)}`
}

/** The file a media URL designates. Null: not a media URL, or one that names no file. */
export function filePathFromMediaUrl(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== `${MEDIA_SCHEME}:`) return null
  return parsed.searchParams.get(PATH_PARAMETER) || null
}
