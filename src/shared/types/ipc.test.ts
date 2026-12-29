import { describe, expect, it } from 'vitest'
import type { AppApi } from './ipc'
import { DEFAULT_WEB_VOTE_SETTINGS, SIGNED_OUT_SNAPSHOT } from './webVote'

const api: AppApi = {
  getVersion: () => Promise.resolve('0.1.0'),
  readFileBytes: () => Promise.resolve(new ArrayBuffer(0)),
  findMissingFiles: () => Promise.resolve([]),
  getTrackDurations: () => Promise.resolve({}),
  showOpenAudioFileDialog: () => Promise.resolve([]),
  showOpenVisualFileDialog: () => Promise.resolve([]),
  writePreset: () => Promise.resolve(),
  readPreset: () => Promise.resolve(null),
  listPresets: () => Promise.resolve([]),
  deletePreset: () => Promise.resolve(),
  renamePreset: () => Promise.resolve(),
  writePlaylist: () => Promise.resolve(),
  readPlaylist: () => Promise.resolve(null),
  listPlaylists: () => Promise.resolve([]),
  deletePlaylist: () => Promise.resolve(),
  renamePlaylist: () => Promise.resolve(),
  setPlaylistTrackNote: () => Promise.resolve(),
  setPlaylistTrackPlayed: () => Promise.resolve(),
  clearPlaylistPlayed: () => Promise.resolve(),
  getPathForFile: () => '',
  listVotes: () => Promise.resolve([]),
  writeVote: () => Promise.resolve(),
  getSoundcheckSettings: () =>
    Promise.resolve({ device: 'usb', scale: { bottomDbfs: -50, topDbfs: -10 } }),
  setSoundcheckSettings: (settings) => Promise.resolve(settings),
  getMeterStatus: () => Promise.resolve(null),
  startTake: () => Promise.resolve(),
  stopTake: () => Promise.resolve({ maxDbfs: null, durationMs: 0, clipped: false, device: null }),
  onSoundcheckLevel: () => () => {},
  onSoundcheckStatus: () => () => {},
  onSoundcheckFastLevel: () => () => {},
  getTargetSettings: () =>
    Promise.resolve({
      centre: 60,
      width: 15,
      practiceSeconds: 15,
      recordingSeconds: 10,
      passPercent: 60
    }),
  setTargetSettings: (settings) => Promise.resolve(settings),
  getAmbientSettings: () => Promise.resolve({ items: [], selectedId: null, fit: 'cover' }),
  setAmbientSettings: (settings) => Promise.resolve(settings),
  openVoteDisplay: () => Promise.resolve(),
  closeVoteDisplay: () => Promise.resolve(),
  isVoteDisplayOpen: () => Promise.resolve(false),
  onVoteDisplayOpen: () => () => {},
  toggleVoteDisplayFrameless: () => Promise.resolve(),
  updateVoteDisplay: () => Promise.resolve(),
  getVoteDisplayState: () => Promise.resolve({ phase: 'ready', labels: [] }),
  onVoteDisplayState: () => () => {},
  getLightsSettings: () => Promise.resolve({ address: '', height: 420 }),
  setLightsSettings: (changes) => Promise.resolve({ address: '', height: 420, ...changes }),
  getLightsStatus: () => Promise.resolve(null),
  getWebVoteSnapshot: () => Promise.resolve(SIGNED_OUT_SNAPSHOT),
  onWebVoteSnapshot: () => () => {},
  getWebVoteKeychain: () => Promise.resolve({ canRemember: false, backend: 'basic_text' }),
  webVoteSignIn: () => Promise.resolve({ ok: true }),
  webVoteSignOut: () => Promise.resolve(),
  webVoteRequest: () => Promise.resolve(null),
  getWebVoteRoomQr: () => Promise.resolve(null),
  refreshWebVote: () => Promise.resolve(),
  setWebVoteHeight: (height) => Promise.resolve({ ...DEFAULT_WEB_VOTE_SETTINGS, height })
}

describe('AppApi', () => {
  it('is satisfied by an object exposing getVersion as an async function', () => {
    expect(typeof api.getVersion).toBe('function')
    return expect(api.getVersion()).resolves.toBe('0.1.0')
  })

  it('is satisfied by an object exposing the file-system methods', () => {
    expect(typeof api.readFileBytes).toBe('function')
    expect(typeof api.findMissingFiles).toBe('function')
    expect(typeof api.showOpenAudioFileDialog).toBe('function')
  })

  it('is satisfied by an object exposing the preset read/write/list/delete/rename methods', () => {
    expect(typeof api.writePreset).toBe('function')
    expect(typeof api.readPreset).toBe('function')
    expect(typeof api.listPresets).toBe('function')
    expect(typeof api.deletePreset).toBe('function')
    expect(typeof api.renamePreset).toBe('function')
  })

  it('is satisfied by an object exposing the playlist methods, including the note patch', () => {
    expect(typeof api.writePlaylist).toBe('function')
    expect(typeof api.readPlaylist).toBe('function')
    expect(typeof api.listPlaylists).toBe('function')
    expect(typeof api.deletePlaylist).toBe('function')
    expect(typeof api.renamePlaylist).toBe('function')
    expect(typeof api.setPlaylistTrackNote).toBe('function')
  })

  it('is satisfied by an object exposing getPathForFile', () => {
    expect(typeof api.getPathForFile).toBe('function')
  })

  it('is satisfied by an object exposing the soundcheck methods and push channels', () => {
    expect(typeof api.listVotes).toBe('function')
    expect(typeof api.writeVote).toBe('function')
    expect(typeof api.startTake).toBe('function')
    expect(typeof api.stopTake).toBe('function')
    expect(typeof api.onSoundcheckLevel(() => {})).toBe('function')
  })
})
