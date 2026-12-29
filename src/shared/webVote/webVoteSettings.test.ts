import { describe, expect, it } from 'vitest'
import { DEFAULT_WEB_VOTE_SETTINGS, WEB_VOTE_HEIGHT_LIMITS } from '../types/webVote'
import {
  hostOfServer,
  isAdminPath,
  isWebVoteMethod,
  normalizeWebVoteSettings,
  parseServerAddress
} from './webVoteSettings'

describe('parseServerAddress', () => {
  it('gives the plain form of an https address, with or without the scheme typed', () => {
    expect(parseServerAddress('https://vote.example')).toBe('https://vote.example')
    expect(parseServerAddress('  vote.example  ')).toBe('https://vote.example')
    expect(parseServerAddress('https://vote.example/admin?tab=live#top')).toBe(
      'https://vote.example'
    )
    expect(parseServerAddress('HTTPS://Vote.Example:8443/')).toBe('https://vote.example:8443')
  })

  it('refuses plain http, where the password would be readable on the way', () => {
    expect(parseServerAddress('http://vote.example')).toBeNull()
    expect(parseServerAddress('http://192.168.1.23:8080')).toBeNull()
  })

  it('accepts plain http for this machine only', () => {
    expect(parseServerAddress('http://localhost:8080')).toBe('http://localhost:8080')
    expect(parseServerAddress('http://127.0.0.1:8080/')).toBe('http://127.0.0.1:8080')
    expect(parseServerAddress('http://[::1]:8080')).toBe('http://[::1]:8080')
    expect(parseServerAddress('http://localhost.evil.example')).toBeNull()
  })

  it('refuses what is not a web address, and an address carrying a password', () => {
    for (const text of ['', '   ', 'ftp://vote.example', 'file:///etc/passwd', 'https://', '::']) {
      expect(parseServerAddress(text), text).toBeNull()
    }
    expect(parseServerAddress('https://admin:secret@vote.example')).toBeNull()
  })
})

describe('hostOfServer', () => {
  it('is what the public types', () => {
    expect(hostOfServer('https://vote.example')).toBe('vote.example')
    expect(hostOfServer('http://localhost:8080')).toBe('localhost:8080')
    expect(hostOfServer('')).toBe('')
  })
})

describe('normalizeWebVoteSettings', () => {
  it('keeps valid settings as they are', () => {
    const settings = { server: 'https://vote.example', name: 'regie', height: 400 }
    expect(normalizeWebVoteSettings(settings)).toEqual(settings)
  })

  it('starts from the address of the show’s own service', () => {
    expect(DEFAULT_WEB_VOTE_SETTINGS.server).toBe('https://missgameever.fun')
    // An address the app itself would accept: the default goes through the same rule.
    expect(parseServerAddress(DEFAULT_WEB_VOTE_SETTINGS.server)).toBe(
      DEFAULT_WEB_VOTE_SETTINGS.server
    )
  })

  it('gives the defaults for anything that is not settings', () => {
    for (const raw of [null, undefined, 3, 'x', []]) {
      expect(normalizeWebVoteSettings(raw)).toEqual(DEFAULT_WEB_VOTE_SETTINGS)
    }
  })

  it('drops an address it would not use, tidies the name, bounds the height', () => {
    expect(
      normalizeWebVoteSettings({ server: 'http://vote.example', name: '  regie  ', height: 12 })
    ).toEqual({
      server: DEFAULT_WEB_VOTE_SETTINGS.server,
      name: 'regie',
      height: WEB_VOTE_HEIGHT_LIMITS.min
    })
    expect(normalizeWebVoteSettings({ height: 1e9 }).height).toBe(WEB_VOTE_HEIGHT_LIMITS.max)
    expect(normalizeWebVoteSettings({ height: NaN }).height).toBe(DEFAULT_WEB_VOTE_SETTINGS.height)
    expect(normalizeWebVoteSettings({ name: 'x'.repeat(100) }).name).toHaveLength(40)
  })

  it('never keeps a password or a session, whatever the file holds', () => {
    const settings = normalizeWebVoteSettings({
      server: 'https://vote.example',
      password: 'secret',
      token: 'session'
    })
    expect(Object.keys(settings).sort()).toEqual(['height', 'name', 'server'])
  })
})

describe('isAdminPath', () => {
  it('accepts the admin routes', () => {
    for (const path of [
      '/api/admin/state',
      '/api/admin/questions/12/push',
      '/api/admin/room/qr.png',
      '/api/admin/room/qr.png?room=3',
      '/api/admin/programmes/4'
    ]) {
      expect(isAdminPath(path), path).toBe(true)
    }
  })

  it('refuses everything that is not one, or could become another address', () => {
    for (const path of [
      '/api/me',
      '/api/session',
      '/api/mc/state',
      'api/admin/state',
      '/api/admin/../session',
      '/api/admin/%2e%2e/session',
      '/api/admin//evil.example',
      '//evil.example/api/admin/state',
      'https://evil.example/api/admin/state',
      '/api/admin/state#x',
      '/api/admin/a\\b',
      '/api/admin/a b',
      '@evil.example/api/admin/state',
      42,
      null
    ]) {
      expect(isAdminPath(path), String(path)).toBe(false)
    }
  })
})

describe('isWebVoteMethod', () => {
  it('knows the five methods the service uses', () => {
    expect(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].every(isWebVoteMethod)).toBe(true)
    expect(isWebVoteMethod('get')).toBe(false)
    expect(isWebVoteMethod('TRACE')).toBe(false)
    expect(isWebVoteMethod(undefined)).toBe(false)
  })
})
