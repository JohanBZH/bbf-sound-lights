import { describe, expect, it } from 'vitest'
import type { AppApi } from './ipc'

const api: AppApi = {
  getVersion: () => Promise.resolve('0.1.0'),
  getHomeDirectory: () => Promise.resolve('/home/user'),
  listDirectory: () => Promise.resolve([]),
  readFileBytes: () => Promise.resolve(new ArrayBuffer(0)),
  showOpenAudioFileDialog: () => Promise.resolve([]),
  getImportedFiles: () => Promise.resolve([]),
  addImportedFiles: () => Promise.resolve([]),
  writePreset: () => Promise.resolve(),
  readPreset: () => Promise.resolve(null),
  listPresets: () => Promise.resolve([]),
  deletePreset: () => Promise.resolve()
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
  })

  it('is satisfied by an object exposing the preset read/write/list/delete methods', () => {
    expect(typeof api.writePreset).toBe('function')
    expect(typeof api.readPreset).toBe('function')
    expect(typeof api.listPresets).toBe('function')
    expect(typeof api.deletePreset).toBe('function')
  })
})
