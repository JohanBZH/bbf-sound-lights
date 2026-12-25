import { describe, expect, it } from 'vitest'
import type { AppApi } from './ipc'

const api: AppApi = {
  getVersion: () => Promise.resolve('0.1.0'),
  getHomeDirectory: () => Promise.resolve('/home/user'),
  listDirectory: () => Promise.resolve([]),
  readFileBytes: () => Promise.resolve(new ArrayBuffer(0)),
  getTrackDurations: () => Promise.resolve({}),
  showOpenAudioFileDialog: () => Promise.resolve([]),
  getImportedFiles: () => Promise.resolve([]),
  addImportedFiles: () => Promise.resolve([]),
  removeImportedFiles: () => Promise.resolve([]),
  clearImportedFiles: () => Promise.resolve(),
  writePreset: () => Promise.resolve(),
  readPreset: () => Promise.resolve(null),
  listPresets: () => Promise.resolve([]),
  deletePreset: () => Promise.resolve(),
  writePlaylist: () => Promise.resolve(),
  readPlaylist: () => Promise.resolve(null),
  listPlaylists: () => Promise.resolve([]),
  deletePlaylist: () => Promise.resolve(),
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
  openVoteDisplay: () => Promise.resolve(),
  closeVoteDisplay: () => Promise.resolve(),
  toggleVoteDisplayFrameless: () => Promise.resolve(),
  updateVoteDisplay: () => Promise.resolve(),
  getVoteDisplayState: () => Promise.resolve({ phase: 'ready', labels: [] }),
  onVoteDisplayState: () => () => {}
}

describe('AppApi', () => {
  it('is satisfied by an object exposing getVersion as an async function', () => {
    expect(typeof api.getVersion).toBe('function')
    return expect(api.getVersion()).resolves.toBe('0.1.0')
  })

  it('is satisfied by an object exposing the new file-system methods', () => {
    expect(typeof api.getHomeDirectory).toBe('function')
    expect(typeof api.listDirectory).toBe('function')
    expect(typeof api.readFileBytes).toBe('function')
  })

  it('is satisfied by an object exposing the sample-import library methods', () => {
    expect(typeof api.showOpenAudioFileDialog).toBe('function')
    expect(typeof api.getImportedFiles).toBe('function')
    expect(typeof api.addImportedFiles).toBe('function')
    expect(typeof api.removeImportedFiles).toBe('function')
    expect(typeof api.clearImportedFiles).toBe('function')
  })

  it('is satisfied by an object exposing the preset read/write/list/delete methods', () => {
    expect(typeof api.writePreset).toBe('function')
    expect(typeof api.readPreset).toBe('function')
    expect(typeof api.listPresets).toBe('function')
    expect(typeof api.deletePreset).toBe('function')
  })

  it('is satisfied by an object exposing the playlist read/write/list/delete methods', () => {
    expect(typeof api.writePlaylist).toBe('function')
    expect(typeof api.readPlaylist).toBe('function')
    expect(typeof api.listPlaylists).toBe('function')
    expect(typeof api.deletePlaylist).toBe('function')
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
